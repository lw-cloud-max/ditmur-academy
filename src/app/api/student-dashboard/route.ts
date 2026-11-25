import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { auth } from '@/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get('studentId');

    if (!studentId) return NextResponse.json({ success: false, error: 'Student ID required' }, { status: 400 });

    const normalizedId = studentId.toUpperCase().trim();
    const session = await auth();
    if (!session?.user || session.user.role !== 'STUDENT' || session.user.id !== normalizedId) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const student = await prisma.student.findUnique({
      where: { id: normalizedId },
      select: {
        id: true, firstName: true, lastName: true, imageUrl: true, classId: true,
        class: { select: { id: true, name: true } },
        grades: { include: { subject: true } },
        cbtResults: { include: { exam: true } },
        internalResults: { include: { exam: { include: { subject: true } } } }
      }
    });
    if (!student) return NextResponse.json({ success: false, error: 'Student not found' }, { status: 404 });
    // Do not reveal draft grades through dashboard averages or subject counts.
    const published = student.classId ? await prisma.reportRelease.findMany({
      where: { classId: student.classId, approvedAt: { not: null } },
      select: { term: true }
    }) : [];
    const approvedTerms = new Set(published.map(release => release.term));
    const safeStudent = { ...student, grades: student.grades.filter(grade => approvedTerms.has(grade.term)) };

    let totalScore = 0;
    let totalSubjects = 0;
    safeStudent.grades.forEach(g => {
      totalScore += (g.total || 0);
      totalSubjects++;
    });
    const average = totalSubjects > 0 ? (totalScore / totalSubjects).toFixed(1) : "0.0";

    // New internal exams use a separate attempt model from the legacy CBT
    // and InternalResult models. Count submitted attempts only; never return
    // their scores or answer keys from the dashboard.
    const [newAttempts, newExams, legacyExams] = await Promise.all([
      prisma.internalExamAttempt.findMany({
        where: { studentId: normalizedId }, select: { examId: true, submittedAt: true }
      }),
      prisma.internalExamNew.findMany({
        where: { isActive: true, OR: student.classId ? [{ classId: null }, { classId: student.classId }] : [{ classId: null }] },
        select: { id: true, title: true, startTime: true, endTime: true,
          subject: { select: { name: true } }, _count: { select: { questions: true } } },
        orderBy: { createdAt: 'desc' }
      }),
      student.classId ? prisma.internalExam.findMany({
        where: { classId: student.classId, isActive: true },
        select: { id: true, title: true, subject: { select: { name: true } } }
      }) : Promise.resolve([])
    ]);
    const attemptByExam = new Map(newAttempts.map(attempt => [attempt.examId, attempt]));
    const now = new Date();
    const upcomingExams = [
      ...newExams.map(exam => {
        const attempt = attemptByExam.get(exam.id);
        const status = attempt?.submittedAt ? 'completed'
          : !exam._count.questions ? 'no_questions'
          : exam.startTime && exam.startTime > now ? 'scheduled'
          : exam.endTime && exam.endTime < now ? 'ended'
          : attempt ? 'in_progress' : 'available';
        return { id: exam.id, title: exam.title, subject: exam.subject,
          startTime: exam.startTime, kind: 'new' as const, status };
      }),
      ...legacyExams.map(exam => ({ id: exam.id, title: exam.title, subject: exam.subject,
        kind: 'legacy' as const,
        status: student.internalResults.some(result => result.examId === exam.id) ? 'completed' : 'available' }))
    ];
    const cbtExamsTaken = student.internalResults.length + student.cbtResults.length +
      newAttempts.filter(attempt => attempt.submittedAt !== null).length;

    return NextResponse.json({ 
      success: true, 
      data: {
        student: safeStudent,
        average,
        publishedResultCount: safeStudent.grades.length,
        cbtExamsTaken,
        upcomingExams
      }
    }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
  } catch (error) {
    console.error("Student Dashboard Fetch Error:", error);
    return NextResponse.json({ success: false, error: "Failed to load dashboard data" }, { status: 500 });
  }
}
