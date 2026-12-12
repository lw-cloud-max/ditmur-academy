import { prisma } from '@/lib/prisma';
import { computeAttendanceSummary, dateKeyFromDate, dateKeyInNigeria, dateKeyToUtcDate, nextDateKeyUtcStart } from '@/lib/attendance-calendar';
import { finalGrade, reportComments, reportResumptionDate, attendanceSessions } from '@/lib/report-display';
import { isValidEmailAddress } from '@/lib/resend-mail';

type Actor = { id: string; role: string };
type Params = { studentId: string; classId: string; term: string };
export class ReportDeliveryError extends Error { constructor(public status: number, message: string) { super(message); } }
export function validateReportParams(params: Params) {
  if (![params.studentId, params.classId].every(v => typeof v === 'string' && v.length > 0 && v.length <= 150 && v === v.trim()) ||
      typeof params.term !== 'string' || params.term.length < 3 || params.term.length > 120 || params.term !== params.term.trim()) {
    throw new ReportDeliveryError(400, 'Choose a valid student, class and term.');
  }
}

/** All data is loaded by the server; neither recipient nor PDF is client-supplied. */
export async function loadDeliveryReport(actor: Actor, params: Params, email: boolean) {
  validateReportParams(params);
  return prisma.$transaction(async tx => {
    const { studentId, classId, term } = params;
    const [student, schoolClass, release] = await Promise.all([
      tx.student.findUnique({ where: { id: studentId }, select: { id: true, firstName: true, lastName: true, status: true,
        classId: true, parentId: true, imageUrl: true, parent: { select: { email: true } },
        skillRatings: { where: { term }, select: { name: true, category: true, rating: true } },
        reportComments: { where: { term }, select: { teacherComment: true, headComment: true } } } }),
      tx.class.findUnique({ where: { id: classId }, select: { id: true, name: true } }),
      tx.reportRelease.findUnique({ where: { classId_term: { classId, term } }, select: { approvedAt: true } })
    ]);
    if (!student || student.status !== 'ACTIVE' || student.classId !== classId || !schoolClass) throw new ReportDeliveryError(404, 'Report is not available for this student and class.');
    const staff = actor.role === 'ADMIN' || actor.role === 'STAFF';
    const isFamily = (actor.role === 'STUDENT' && actor.id === student.id) || (actor.role === 'PARENT' && !!student.parentId && actor.id === student.parentId);
    if (!staff && !isFamily) throw new ReportDeliveryError(403, 'Report access denied.');
    if ((email || !staff) && !release?.approvedAt) throw new ReportDeliveryError(403, 'This class and term must be approved before sending or family access.');
    if (email && actor.role === 'STAFF') {
      const assignment = await tx.classTeacher.findUnique({ where: { classId_staffId: { classId, staffId: actor.id } }, select: { classId: true } });
      if (!assignment) throw new ReportDeliveryError(403, 'Only assigned class teachers and admins can email reports.');
    }
    if (email && !staff) throw new ReportDeliveryError(403, 'Only assigned class teachers and admins can email reports.');
    const recipient = student.parent?.email?.trim() || '';
    if (email && (!student.parentId || !isValidEmailAddress(recipient))) throw new ReportDeliveryError(409, 'The linked parent has no valid registered email address.');

    // Ownership and approval are checked above. Class records stay on the
    // server; only this student's report and class aggregates leave it.
    // Computing from the whole class makes family PDFs agree with staff PDFs.
    const studentFilter = { classId, status: 'ACTIVE' };
    const [rows, offerings, academicTerms] = await Promise.all([
      tx.student.findMany({ where: studentFilter, orderBy: { firstName: 'asc' }, select: {
        id: true, grades: { where: { term }, include: { subject: { select: { id: true, name: true } } } }
      } }),
      tx.studentSubjectOffering.findMany({ where: { term, student: studentFilter }, select: { studentId: true, subjectId: true } }),
      tx.academicTerm.findMany({ select: { name: true, session: true, startDate: true, endDate: true } })
    ]);
    const offered = new Map<string, Set<string>>();
    for (const row of offerings) { if (!offered.has(row.studentId)) offered.set(row.studentId, new Set()); offered.get(row.studentId)!.add(row.subjectId); }
    const stats = rows.map(row => {
      const allowed = offered.get(row.id);
      const grades = allowed?.size ? row.grades.filter(g => allowed.has(g.subjectId)) : row.grades;
      return { ...row, grades, average: grades.length ? grades.reduce((sum, g) => sum + (g.total || 0), 0) / grades.length : 0 };
    });
    // The existing report sorts students by overall average before assigning
    // subject positions; retain the same tie order as the report page.
    stats.sort((a, b) => b.average - a.average);
    const target = stats.find(row => row.id === studentId);
    if (!target) throw new ReportDeliveryError(404, 'Student report is unavailable.');
    const gradeRows = target.grades.slice().sort((a,b) => a.subject.name.localeCompare(b.subject.name)).map(g => {
      const scores = stats.flatMap(row => row.grades.filter(grade => grade.subjectId === g.subjectId).map(grade => ({ id: row.id, total: grade.total || 0 })));
      scores.sort((a,b) => b.total - a.total);
      return { subject: g.subject.name, ca1: g.ca1, ca2: g.ca2, exam: g.exam, total: g.total, letter: g.letter,
        classAverage: scores.length ? scores.reduce((sum, score) => sum + score.total, 0) / scores.length : 0,
        position: scores.findIndex(score => score.id === studentId) + 1 };
    });
    const defaults = reportComments(target.average, target.grades.length);
    const saved = student.reportComments[0];
    const configuredTerm = academicTerms.find(t => `${t.name} ${t.session}`.trim() === term);
    const start = configuredTerm?.startDate ? dateKeyFromDate(configuredTerm.startDate) : null;
    const end = configuredTerm?.endDate ? dateKeyFromDate(configuredTerm.endDate) : null;
    const now = dateKeyInNigeria();
    let attendance: { opened: number; present: number; absent: number; throughDate: string | null } | null = null;
    if (start && end && end >= start) {
      const through = now < end ? now : end;
      const [events, records] = through >= start ? await Promise.all([
        tx.calendarEvent.findMany({ where: { type: { equals: 'holiday', mode: 'insensitive' }, date: { gte: dateKeyToUtcDate(start)!, lt: nextDateKeyUtcStart(through)! } }, select: { date: true } }),
        tx.attendance.findMany({ where: { studentId, date: { gte: dateKeyToUtcDate(start)!, lt: nextDateKeyUtcStart(through)! } }, select: { date: true, status: true } })
      ]) : [[], []];
      const summary = computeAttendanceSummary({ termStart: start, termEnd: end, asOf: now, holidays: events.map(e => dateKeyFromDate(e.date)).filter((d): d is string => !!d), records });
      if (summary.available) attendance = { opened: attendanceSessions(summary.schoolDaysOpened), present: attendanceSessions(summary.presentDays), absent: attendanceSessions(summary.absentDays), throughDate: summary.throughDate };
    }
    return { studentId, classId, term, name: `${student.firstName} ${student.lastName}`, className: schoolClass.name,
      photoUrl: student.imageUrl, parentId: student.parentId, recipient, approvedAt: release?.approvedAt || null,
      classSize: stats.length, average: target.average, overallGrade: target.grades.length ? finalGrade(target.average) : 'N/A',
      gradeRows, skills: student.skillRatings, teacherComment: saved?.teacherComment ?? defaults.teacher,
      headComment: saved?.headComment ?? defaults.head, attendance, resumption: reportResumptionDate(term) };
  }, { isolationLevel: 'RepeatableRead' });
}
export type DeliveryReport = Awaited<ReturnType<typeof loadDeliveryReport>>;

/** Recheck immediately before the external send: approval, recipient and assignment may have changed during rendering. */
export async function stillSendable(actor: Actor, report: DeliveryReport) {
  const [release, student, assignment] = await Promise.all([
    prisma.reportRelease.findUnique({ where: { classId_term: { classId: report.classId, term: report.term } }, select: { approvedAt: true } }),
    prisma.student.findUnique({ where: { id: report.studentId }, select: { status: true, classId: true, parentId: true, parent: { select: { email: true } } } }),
    actor.role === 'STAFF' ? prisma.classTeacher.findUnique({ where: { classId_staffId: { classId: report.classId, staffId: actor.id } }, select: { classId: true } }) : Promise.resolve(null)
  ]);
  return !!release?.approvedAt && !!report.approvedAt && release.approvedAt.getTime() === report.approvedAt.getTime() &&
    !!student && student.status === 'ACTIVE' && student.classId === report.classId && student.parentId === report.parentId &&
    (student.parent?.email?.trim() || '') === report.recipient && (actor.role === 'ADMIN' || (actor.role === 'STAFF' && !!assignment));
}

/** Confirm family access has not been withdrawn while rendering a PDF. */
export async function stillFamilyViewable(actor: Actor, report: DeliveryReport) {
  if (actor.role === 'ADMIN' || actor.role === 'STAFF') return true;
  const [release, student] = await Promise.all([
    prisma.reportRelease.findUnique({ where: { classId_term: { classId: report.classId, term: report.term } }, select: { approvedAt: true } }),
    prisma.student.findUnique({ where: { id: report.studentId }, select: { status: true, classId: true, parentId: true } })
  ]);
  return !!release?.approvedAt && !!report.approvedAt && release.approvedAt.getTime() === report.approvedAt.getTime() &&
    !!student && student.status === 'ACTIVE' && student.classId === report.classId &&
    ((actor.role === 'STUDENT' && actor.id === report.studentId) || (actor.role === 'PARENT' && !!student.parentId && actor.id === student.parentId));
}
