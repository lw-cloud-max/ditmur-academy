import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { auth } from '@/auth';

export const dynamic = 'force-dynamic';
const LEGACY_TERM = 'Term 1 - 2024';

export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const { searchParams } = new URL(req.url);
    let classId = searchParams.get('classId');
    const studentIdParam = searchParams.get('studentId');
    // Report-sheet links may carry only the student: resolve their class here so
    // a missing/stale classId never blocks a family from opening the sheet.
    if (!classId && studentIdParam) {
      const role0 = session.user.role;
      if (!['STUDENT', 'PARENT', 'STAFF', 'ADMIN'].includes(role0)) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }
      const target = await prisma.student.findUnique({ where: { id: studentIdParam }, select: { classId: true, parentId: true } });
      if (!target) return NextResponse.json({ success: false, error: 'Student not found' }, { status: 404 });
      if (role0 === 'STUDENT' && session.user.id !== studentIdParam) {
        return NextResponse.json({ success: false, error: 'Report not available for this account' }, { status: 403 });
      }
      if (role0 === 'PARENT' && target.parentId !== session.user.id) {
        return NextResponse.json({ success: false, error: 'Report not available for this family' }, { status: 403 });
      }
      if (!target.classId) {
        return NextResponse.json({ success: false, error: 'This student has not been assigned to a class yet, so no report sheet exists.' }, { status: 400 });
      }
      classId = target.classId;
    }
    let term = (searchParams.get('term') || LEGACY_TERM).trim();
    if (!classId || term.length < 3 || term.length > 120) {
      return NextResponse.json({ success: false, error: 'Class and term required' }, { status: 400 });
    }
    // Family report-sheet links use this sentinel so they always open the most
    // recently approved term without the parent choosing (or seeing) a list.
    if (term === 'latest-approved') {
      const released = await prisma.reportRelease.findFirst({
        where: { classId, approvedAt: { not: null } }, orderBy: { approvedAt: 'desc' }, select: { term: true }
      });
      if (!released) return NextResponse.json({ success: false, error: 'Results for this class are awaiting approval' }, { status: 403 });
      term = released.term;
    }
    const role = session.user.role;
    const isStaff = role === 'STAFF' || role === 'ADMIN';
    if (!isStaff && role !== 'STUDENT' && role !== 'PARENT') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    if (role === 'STUDENT') {
      const assigned = await prisma.student.findUnique({ where: { id: session.user.id }, select: { classId: true } });
      if (!assigned || assigned.classId !== classId) return NextResponse.json({ success: false, error: 'Report not available for this class' }, { status: 403 });
    }
    if (role === 'PARENT') {
      const child = await prisma.student.findFirst({ where: { classId, parentId: session.user.id, status: 'ACTIVE' }, select: { id: true } });
      if (!child) return NextResponse.json({ success: false, error: 'Report not available for this family' }, { status: 403 });
    }
    // Read release status and report contents from one snapshot: a comment
    // edit withdrawing approval must never leak draft comments to families.
    return await prisma.$transaction(async tx => {
    const release = await tx.reportRelease.findUnique({ where: { classId_term: { classId, term } }, select: { approvedAt: true } });
    if (!isStaff && !release?.approvedAt) {
      return NextResponse.json({ success: false, error: 'Results for this class and term are awaiting approval' }, { status: 403 });
    }
    const canEditComments = role === 'ADMIN' || (role === 'STAFF' && !!await tx.classTeacher.findUnique({
      where: { classId_staffId: { classId, staffId: session.user.id } }, select: { classId: true }
    }));
    const studentFilter = { classId, status: 'ACTIVE', ...(role === 'STUDENT' ? { id: session.user.id } : {}),
      ...(role === 'PARENT' ? { parentId: session.user.id } : {}) };
    // Family responses contain only linked students. Compute class aggregates
    // privately inside the same approved snapshot so their report matches the
    // staff report, without returning classmates or their individual scores.
    const [classScores, classOfferings] = isStaff ? [[], []] : await Promise.all([
      tx.student.findMany({ where: { classId, status: 'ACTIVE' }, orderBy: { firstName: 'asc' },
        select: { id: true, grades: { where: { term }, select: { subjectId: true, total: true } } } }),
      tx.studentSubjectOffering.findMany({ where: { term, student: { classId, status: 'ACTIVE' } },
        select: { studentId: true, subjectId: true } })
    ]);
    const [classInfo, allSubjects, students, offeringRows] = await Promise.all([
      tx.class.findUnique({ where: { id: classId }, select: { id: true, name: true, level: true, teacherId: true } }),
      tx.subject.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      tx.student.findMany({
        where: studentFilter,
        select: {
          id: true, firstName: true, lastName: true, otherNames: true, dob: true,
          gender: true, imageUrl: true, classId: true, parentId: true, status: true,
          grades: { where: { term }, include: { subject: true } },
          skillRatings: { where: { term } },
          reportComments: { where: { term }, select: { teacherComment: true, headComment: true } },
          parent: { select: { id: true, fullName: true, email: true, phone: true } }
        },
        orderBy: { firstName: 'asc' }
      }),
      tx.studentSubjectOffering.findMany({
        where: { term, student: studentFilter }, select: { studentId: true, subjectId: true }
      })
    ]);
    if (!classInfo) return NextResponse.json({ success: false, error: 'Class not found' }, { status: 404 });
    if (!isStaff && students.length === 0) return NextResponse.json({ success: false, error: 'Report not available for this account and class' }, { status: 403 });

    const explicitByStudent = new Map<string, Set<string>>();
    for (const row of offeringRows) {
      if (!explicitByStudent.has(row.studentId)) explicitByStudent.set(row.studentId, new Set());
      explicitByStudent.get(row.studentId)!.add(row.subjectId);
    }
    const studentsWithOfferings = students.map(student => {
      const explicit = explicitByStudent.get(student.id);
      // Legacy terms without configured offers continue to use subjects with
      // existing grades; new terms use explicit subject-offering assignments.
      const offeredSubjectIds = explicit?.size ? Array.from(explicit) : Array.from(new Set(student.grades.map(grade => grade.subjectId)));
      const offered = new Set(offeredSubjectIds);
      return {
        ...student,
        offeredSubjectIds,
        hasExplicitSubjectOfferings: !!explicit?.size,
        grades: student.grades.filter(grade => offered.has(grade.subjectId))
      };
    });
    const visibleSubjectIds = new Set(studentsWithOfferings.flatMap(student => student.offeredSubjectIds));
    const subjects = allSubjects.filter(subject => visibleSubjectIds.has(subject.id));
    const complete = studentsWithOfferings.length > 0 && studentsWithOfferings.every(student => student.hasExplicitSubjectOfferings);
    let reportStatistics: { totalStudents: number; subjectStats: Record<string, { average: number; positions: Record<string, number> }> } | undefined;
    if (!isStaff) {
      const allowedByStudent = new Map<string, Set<string>>();
      for (const row of classOfferings) {
        if (!allowedByStudent.has(row.studentId)) allowedByStudent.set(row.studentId, new Set());
        allowedByStudent.get(row.studentId)!.add(row.subjectId);
      }
      const ranked = classScores.map(row => {
        const allowed = allowedByStudent.get(row.id);
        const grades = allowed?.size ? row.grades.filter(grade => allowed.has(grade.subjectId)) : row.grades;
        return { id: row.id, grades, average: grades.length ? grades.reduce((sum, g) => sum + (g.total || 0), 0) / grades.length : 0 };
      }).sort((a, b) => b.average - a.average);
      const visibleStudentIds = new Set(studentsWithOfferings.map(row => row.id));
      const subjectStats: Record<string, { average: number; positions: Record<string, number> }> = Object.create(null);
      for (const subjectId of visibleSubjectIds) {
        const scores = ranked.flatMap(row => row.grades.filter(g => g.subjectId === subjectId).map(g => ({ id: row.id, total: g.total || 0 })));
        scores.sort((a, b) => b.total - a.total);
        const positions: Record<string, number> = Object.create(null);
        scores.forEach((score, i) => { if (visibleStudentIds.has(score.id)) positions[score.id] = i + 1; });
        subjectStats[subjectId] = { average: scores.length ? scores.reduce((sum, score) => sum + score.total, 0) / scores.length : 0, positions };
      }
      reportStatistics = { totalStudents: ranked.length, subjectStats };
    }

    return NextResponse.json({ success: true, data: {
      classInfo, subjects, students: studentsWithOfferings, term, approved: !!release?.approvedAt, canEditComments,
      ...(reportStatistics ? { reportStatistics } : {}),
      subjectsConfigured: offeringRows.length > 0, subjectOfferingsComplete: complete,
      studentsWithoutConfiguredOfferings: studentsWithOfferings.filter(student => !student.hasExplicitSubjectOfferings).length
    } }, { headers: { 'Cache-Control': 'private, no-store' } });
    }, { isolationLevel: 'RepeatableRead' });
  } catch (error) {
    console.error('Fetch class report error:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Could not load class report' }, { status: 500 });
  }
}
