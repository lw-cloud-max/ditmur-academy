"use client";

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { Loader2, Printer, ArrowLeft, Sparkles } from 'lucide-react';
import Link from 'next/link';
import ReportActions from '@/components/ReportActions';
import { attendanceSessions, reportResumptionDate, finalGrade, reportComments } from '@/lib/report-display';

const getOrdinalSuffix = (i: number) => {
  const j = i % 10, k = i % 100;
  if (j == 1 && k != 11) return i + "st";
  if (j == 2 && k != 12) return i + "nd";
  if (j == 3 && k != 13) return i + "rd";
  return i + "th";
};

const getRemark = (total: number) => {
  if (total >= 75) return "Excellent";
  if (total >= 65) return "Very Good";
  if (total >= 55) return "Good";
  if (total >= 45) return "Fair";
  if (total >= 40) return "Pass";
  return "Poor";
};

type Grade = { subjectId: string; total: number | null; ca1: number | null; ca2: number | null; exam: number | null; letter: string | null };
type Subject = { id: string; name: string };
type Student = { id: string; firstName: string; lastName: string; imageUrl: string | null;
  grades: Grade[]; skillRatings: { name: string; rating: number }[];
  reportComments: { teacherComment: string | null; headComment: string | null }[] };
export type ClassReport = { students: Student[]; subjects: Subject[]; classInfo: { name: string } | null;
  approved: boolean; canEditComments: boolean; term?: string;
  reportStatistics?: { totalStudents: number; subjectStats: Record<string, { average: number; positions: Record<string, number> }> } };
type StudentStats = Student & { totalScore: number; average: number; subjectsTaken: number; subjectScores: Record<string, Grade>; position?: number };
type ReportData = { student: StudentStats | undefined; classInfo: ClassReport['classInfo']; subjects: Subject[];
  subjectStats: Record<string, { average: number; positions: Record<string, number> }>; totalStudents: number;
  approved: boolean; canEditComments: boolean };

export type AttendanceSummary = { available: boolean; message: string | null; throughDate: string | null;
  schoolDaysOpened: number; presentDays: number; absentDays: number; unmarkedDays: number };

export default function ReportSheet({ studentId, classId, term, bulk = false, classReport, bulkAttendance }: {
  studentId: string; classId: string | null; term: string; bulk?: boolean;
  classReport?: ClassReport; bulkAttendance?: AttendanceSummary;
}) {
  const { data: session } = useSession();
  const userRole = session?.user?.role;
  const isReadOnly = userRole !== 'STAFF' && userRole !== 'ADMIN';

  const [data, setData] = useState<ReportData | null>(null);
  // 'latest-approved' is a server-side sentinel, never a display value: once the
  // class report resolves, everything (header, attendance, resumption date,
  // comment saves) uses the real term name returned by the API.
  const [resolvedTerm, setResolvedTerm] = useState<string | null>(term === 'latest-approved' ? null : term);
  const [loading, setLoading] = useState(true);
  const [reportError, setReportError] = useState('');
  const [attendanceSummaryState, setAttendanceSummaryState] = useState<{
    key: string;
    data: AttendanceSummary;
  } | null>(null);
  const attendanceSummaryKey = `${studentId}:${resolvedTerm ?? ''}`;
  const attendanceSummary = bulk ? bulkAttendance : attendanceSummaryState?.key === attendanceSummaryKey ? attendanceSummaryState.data : null;
  const attendanceSummaryLoading = !attendanceSummary;

  // AI Comment States
  const [draftComments, setDraftComments] = useState<{ teacher: string | null; head: string | null } | null>(null);
  const [savingComments, setSavingComments] = useState(false);
  const [commentMessage, setCommentMessage] = useState('');
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);

  const PHYSICAL_SKILLS = ['Soccer', 'Basketball', 'Table Tennis', 'Volleyball', 'Athletics', 'Swimming'];
  const AFFECTIVE_SKILLS = ['Punctuality', 'Neatness', 'Etiquette', 'Leadership', 'Team Communication', 'Emotional Stability'];

  useEffect(() => {
    const fetchReportData = async () => {
      try {
        // classId may be absent (family link for a ward, deep link): the API
        // resolves the student's class server-side from studentId.
        const query = new URLSearchParams({ term });
        if (classId) query.set('classId', classId); else query.set('studentId', studentId);
        const res = classReport ? null : await fetch(`/api/broadsheet/class?${query.toString()}`, { cache: 'no-store' });
        const result = classReport ? { success: true, data: classReport } : await res!.json();

        if ((res && !res.ok) || !result.success) { setReportError(result.error || 'Report unavailable'); return; }
        if (result.success) {
          const reportedTerm = (result.data as ClassReport).term;
          if (reportedTerm) setResolvedTerm(reportedTerm);
          const { students, subjects, classInfo, approved, canEditComments, reportStatistics } = result.data as ClassReport;

          const studentStats = students.map((stu: Student) => {
            let totalScore = 0;
            let subjectsTaken = 0;
            const subjectScores: Record<string, Grade> = {};

            stu.grades.forEach((g: Grade) => {
              totalScore += (g.total || 0);
              subjectsTaken += 1;
              subjectScores[g.subjectId] = g;
            });

            const average = subjectsTaken > 0 ? (totalScore / subjectsTaken) : 0;

            return { ...stu, totalScore, average, subjectsTaken, subjectScores };
          });

          studentStats.sort((a: StudentStats, b: StudentStats) => b.average - a.average);
          studentStats.forEach((stu: StudentStats, index: number) => { stu.position = index + 1; });

          const subjectStats: ReportData['subjectStats'] = {};
          subjects.forEach((sub: Subject) => {
            let sum = 0;
            let count = 0;
            const scores: { studentId: string; total: number }[] = [];

            studentStats.forEach((stu: StudentStats) => {
              const g = stu.subjectScores[sub.id];
              if (g) {
                sum += (g.total || 0);
                count += 1;
                scores.push({ studentId: stu.id, total: g.total || 0 });
              }
            });

            scores.sort((a, b) => b.total - a.total);
            const positions: Record<string, number> = {};
            scores.forEach((s, i) => { positions[s.studentId] = i + 1; });

            subjectStats[sub.id] = { average: count > 0 ? (sum / count) : 0, positions };
          });

          const targetStudent = studentStats.find((s: StudentStats) => s.id === studentId);

          setData({ student: targetStudent, classInfo, subjects, subjectStats: reportStatistics?.subjectStats ?? subjectStats,
            totalStudents: reportStatistics?.totalStudents ?? students.length, approved, canEditComments });
        }
      } catch { setReportError('Could not load report. Please retry.'); } finally { setLoading(false); }
    };
    fetchReportData();
  }, [studentId, classId, term, classReport]);

  useEffect(() => {
    // Wait for the real term name: asking for 'latest-approved' attendance would
    // never match a Configuration term and would show a misleading dates error.
    if (bulk || !resolvedTerm) return;
    let active = true;
    const refreshAttendanceSummary = async () => {
      try {
        const response = await fetch(`/api/attendance/summary?studentId=${encodeURIComponent(studentId)}&term=${encodeURIComponent(resolvedTerm)}`, { cache: 'no-store' });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Attendance summary unavailable');
        if (active) setAttendanceSummaryState({ key: attendanceSummaryKey, data: result.data });
      } catch {
        if (active) setAttendanceSummaryState({ key: attendanceSummaryKey, data: {
          available: false, message: 'Attendance totals are currently unavailable.', throughDate: null,
          schoolDaysOpened: 0, presentDays: 0, absentDays: 0, unmarkedDays: 0
        } });
      }
    };
    refreshAttendanceSummary();
    window.addEventListener('focus', refreshAttendanceSummary);
    return () => { active = false; window.removeEventListener('focus', refreshAttendanceSummary); };
  }, [attendanceSummaryKey, session?.user?.id, studentId, resolvedTerm, bulk]);

  const handleGenerateComment = async () => {
    setIsGeneratingAI(true);
    try {
      if (!data?.student) return;
      const grade = finalGrade(data.student.average);
      const res = await fetch('/api/ai/broadsheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentName: data.student.firstName, totalScore: data.student.totalScore, finalGrade: grade })
      });
      const aiData = await res.json();
      if (aiData.success) {
        const saved = data.student.reportComments?.[0];
        setDraftComments(current => ({ teacher: aiData.data, head: current ? current.head : saved?.headComment ?? null }));
        setCommentMessage('AI comment is not saved yet.');
      }
    } catch {} finally { setIsGeneratingAI(false); }
  };

  async function saveComments() {
    if (!data?.student || !data.canEditComments || !classId || !draftComments || savingComments) return;
    if (!window.confirm('Saving makes this class and term’s reports private until a super admin approves them. Continue?')) return;
    setSavingComments(true); setCommentMessage('');
    try {
      const response = await fetch('/api/report-comments', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId, studentId, term: resolvedTerm ?? term, teacherComment: draftComments.teacher, headComment: draftComments.head,
          expectedTeacherComment: data.student.reportComments?.[0]?.teacherComment ?? null,
          expectedHeadComment: data.student.reportComments?.[0]?.headComment ?? null }) });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not save comments.');
      setData(current => current?.student ? { ...current, approved: false,
        student: { ...current.student, reportComments: [{ teacherComment: draftComments.teacher, headComment: draftComments.head }] } } : current);
      setDraftComments(null);
      setCommentMessage('Saved. Super-admin approval is required before families can see this class’s reports.');
    } catch (e) { setCommentMessage(e instanceof Error ? e.message : 'Could not save comments.'); }
    finally { setSavingComments(false); }
  }

  if (loading) return <div className={bulk ? "bg-white p-8 flex justify-center" : "fixed inset-0 bg-white z-[100] flex flex-col items-center justify-center"}><Loader2 className="w-12 h-12 text-blue-600 animate-spin mb-4" /><p className="text-slate-500 font-medium">Generating Official Report Sheet...</p></div>;
  if (!data || !data.student) return <div role="status" className="p-10 text-center text-amber-900 bg-amber-50 rounded-xl">{reportError || 'Report not available for this account and term.'}</div>;

  const { student, classInfo, subjects, subjectStats, totalStudents } = data;
  const takenSubjects = subjects.filter((sub: Subject) => student.subjectScores[sub.id]);
  const comments = reportComments(student.average, student.subjectsTaken);
  const savedComments = student.reportComments?.[0];
  const currentComments = draftComments ?? { teacher: savedComments?.teacherComment ?? null, head: savedComments?.headComment ?? null };
  const shownTeacherComment = currentComments.teacher ?? comments.teacher;
  const shownHeadComment = currentComments.head ?? comments.head;
  const canEditComments = !!data.canEditComments;

  const getSkillRating = (skillName: string) => {
    if (!student.skillRatings) return 'N/A';
    const record = student.skillRatings.find((s: { name: string; rating: number }) => s.name === skillName);
    return record ? record.rating : 'N/A';
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          .no-print { display: none !important; }
          body { background: white !important; }
          body:has(.print-container) > div, body:has(.print-container) > div > div, body:has(.print-container) main,
          body:has(.print-container) main > div { height: auto !important; max-height: none !important; overflow: visible !important; }
          body:has(.print-container) aside, body:has(.print-container) header, body:has(.print-container) #mobile-menu-portal { display: none !important; }
          body:has(.print-container) main { padding: 0 !important; display: block !important; }
          body:has(.print-container) main > div { display: block !important; }
          .print-report-shell { position: static !important; overflow: visible !important; padding: 0 !important; }
          .bulk-report { break-after: page; }
          .bulk-report:last-child { break-after: auto; }
          .print-container { box-shadow: none !important; border: none !important; margin: 0 !important; max-width: 100% !important; padding: 0 !important; }
          /* Compact only the printed report; keep screen layout unchanged. */
          .report-print-header { padding-bottom: 8px !important; margin-bottom: 10px !important; }
          .report-print-brand { flex-direction: row !important; gap: 12px !important; margin-bottom: 0 !important; }
          .report-print-logo { width: 56px !important; height: 56px !important; }
          .report-print-brand h1 { font-size: 20px !important; line-height: 1.1 !important; }
          .report-print-brand p { font-size: 9px !important; line-height: 1.3 !important; margin-top: 1px !important; }
          .report-print-title { font-size: 14px !important; line-height: 1.2 !important; margin-top: 4px !important; }
          .report-print-term { font-size: 10px !important; }
          .report-print-meta { display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
            gap: 8px !important; margin-bottom: 10px !important; padding: 8px !important; font-size: 9px !important; line-height: 1.25 !important; }
          .report-print-meta > div > * { margin-block-start: 3px !important; margin-block-end: 0 !important; }
          .report-print-meta > div > :first-child { margin-block-start: 0 !important; }
          .report-student-photo { width: 56px !important; height: 56px !important; }
          .report-print-tables { display: flex !important; flex-direction: row !important; align-items: flex-start !important;
            gap: 10px !important; margin-bottom: 10px !important; }
          .report-print-subjects { flex: 2 1 0 !important; min-width: 0 !important; overflow: visible !important; }
          .report-print-skills { flex: 1 1 0 !important; min-width: 0 !important; gap: 8px !important; }
          .report-print-tables table { width: 100% !important; font-size: 8px !important; line-height: 1.15 !important; }
          .report-print-tables th, .report-print-tables td { padding: 3px 2px !important; overflow-wrap: anywhere; }
          .report-print-tables th span { font-size: 7px !important; }
          .report-print-tables tr { break-inside: avoid; }
          .report-print-subjects table { table-layout: fixed !important; }
          .report-print-subjects th:nth-child(1) { width: 20% !important; }
          .report-print-subjects th:nth-child(2), .report-print-subjects th:nth-child(3) { width: 7% !important; }
          .report-print-subjects th:nth-child(4) { width: 8% !important; }
          .report-print-subjects th:nth-child(5), .report-print-subjects th:nth-child(6) { width: 7% !important; }
          .report-print-subjects th:nth-child(7) { width: 11% !important; }
          .report-print-subjects th:nth-child(8) { width: 10% !important; }
          .report-print-subjects th:nth-child(9) { width: 23% !important; }
          .report-print-skills table { break-inside: avoid; }
          .report-print-ratings { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 8px !important; margin-bottom: 10px !important; font-size: 9px !important; line-height: 1.2 !important; }
          .report-print-ratings > div { padding: 6px !important; }
          .report-print-comments { font-size: 10px !important; line-height: 1.35 !important; }
          .report-print-comments > p { margin-block-start: 5px !important; margin-block-end: 0 !important; }
          @page { margin: 1cm; }
          input { border: none !important; outline: none !important; background: transparent !important; }
        }
      `}} />

      <div data-unsaved-report={draftComments || savingComments ? 'true' : undefined} className={bulk ? "bulk-report" : "fixed inset-0 z-[100] bg-slate-100 overflow-y-auto pt-6 pb-20 px-4 print-report-shell"}>

        {!bulk && <div className="max-w-5xl mx-auto flex justify-between items-center mb-6 no-print">
          {!isReadOnly && (
            <Link href="/broadsheet" className="flex items-center gap-2 text-slate-600 hover:text-slate-900 font-medium bg-white px-4 py-2 rounded-lg shadow-sm border border-slate-200">
              <ArrowLeft className="w-4 h-4" /> Back to Broadsheet
            </Link>
          )}
          {isReadOnly && <div></div>}
          <div className="flex flex-wrap justify-end gap-3 items-start">
            <button disabled={!!draftComments || savingComments} onClick={() => window.print()} className="disabled:opacity-50 flex items-center gap-2 bg-[#0033A0] text-white px-6 py-2 rounded-lg hover:bg-[#002277] shadow-sm font-bold">
              <Printer className="w-4 h-4" /> Print Reportsheet
            </button>
            <ReportActions studentId={studentId} classId={classId} term={resolvedTerm ?? term} canSend={canEditComments} disabled={!!draftComments || savingComments} />
          </div>
        </div>}

        <div className="max-w-5xl mx-auto bg-white p-8 md:p-12 border border-slate-200 shadow-lg rounded-xl print-container">

          <div className="report-print-header flex flex-col items-center justify-center border-b-2 border-[#0033A0] pb-6 mb-6">
            <div className="report-print-brand flex flex-col md:flex-row items-center justify-center gap-6 mb-3">
              <div className="report-print-logo w-24 h-24 flex items-center justify-center shrink-0">
                <img src="/logo.jpg" alt="Ditmur Academy Logo" className="w-full h-full object-contain mix-blend-multiply" />
              </div>
              <div className="text-center md:text-left">
                <h1 className="text-3xl font-black text-[#0033A0] tracking-tight uppercase">Ditmur Academy</h1>
                <p className="text-sm font-medium text-slate-700 mt-1">11 Adeshina Close, Off Pipeline, Ishasi Akute Ogun State</p>
                <p className="text-sm font-medium text-slate-700">08038164705</p>
              </div>
            </div>
            <h2 className="report-print-title text-xl font-bold text-slate-900 uppercase mt-4 text-center">Academic Report Sheet</h2>
            <p className="report-print-term text-sm font-bold text-slate-600 uppercase text-center">{resolvedTerm ?? ''}</p>
          </div>

          <div className="report-print-meta grid grid-cols-1 md:grid-cols-3 gap-6 mb-8 text-sm border border-slate-200 p-4 rounded-lg bg-slate-50">
            <div className="space-y-2">
              {student.imageUrl && !photoFailed ? (
                <img src={student.imageUrl} alt={`Photo of ${student.firstName} ${student.lastName}`} onError={() => setPhotoFailed(true)} className="report-student-photo w-24 h-24 object-cover border border-slate-300 rounded" />
              ) : <div className="report-student-photo w-24 h-24 flex items-center justify-center border border-slate-300 rounded text-xs text-slate-500">No photo</div>}
              <p><span className="font-bold text-slate-700 uppercase">Name:</span> <span className="font-bold text-slate-900">{student.firstName} {student.lastName}</span></p>
              <p><span className="font-bold text-slate-700 uppercase">Class:</span> <span className="font-bold text-slate-900">{classInfo?.name}</span></p>
              <p><span className="font-bold text-slate-700 uppercase">Student ID:</span> <span className="font-bold text-slate-900">{student.id}</span></p>
            </div>
            <div className="space-y-2">
              <p><span className="font-bold text-slate-700 uppercase">No of Student in Class:</span> <span className="font-bold text-slate-900">{totalStudents}</span></p>
              <p><span className="font-bold text-slate-700 uppercase">Final Grade:</span> <span className="font-bold text-slate-900">{student.subjectsTaken ? finalGrade(student.average) : 'N/A'}</span></p>
              <p><span className="font-bold text-slate-700 uppercase">Percentage:</span> <span className="font-bold text-slate-900">{student.average.toFixed(2)}%</span></p>
            </div>
            <div className="space-y-2">
              {attendanceSummaryLoading ? <p className="text-slate-500">Loading attendance totals…</p> : attendanceSummary?.available ? <>
                <p className="font-bold text-slate-700">Attendance</p>
                <p><span className="font-bold text-slate-700">School Opened:</span> <span className="font-bold text-slate-900">{attendanceSessions(attendanceSummary.schoolDaysOpened)}</span></p>
                <p><span className="font-bold text-slate-700">Present:</span> <span className="font-bold text-slate-900">{attendanceSessions(attendanceSummary.presentDays)}</span></p>
                <p><span className="font-bold text-slate-700">Absent:</span> <span className="font-bold text-slate-900">{attendanceSessions(attendanceSummary.absentDays)}</span></p>
                <p className="text-[10px] text-slate-500">{attendanceSummary.throughDate ? `Through ${attendanceSummary.throughDate}` : 'Term has not started'}</p>
              </> : <p className="text-amber-800" role="status">{attendanceSummary?.message || 'Attendance totals require term dates in Configuration.'}</p>}
            </div>
          </div>

          <div className="report-print-tables flex flex-col lg:flex-row gap-6 mb-8">
            <div className="report-print-subjects flex-[2] overflow-x-auto">
              <table className="w-full text-left border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300">
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700">Subjects</th>
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700 text-center w-12">CA 1<br/><span className="font-normal text-[10px]">(20)</span></th>
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700 text-center w-12">CA 2<br/><span className="font-normal text-[10px]">(20)</span></th>
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700 text-center w-12">EXAM<br/><span className="font-normal text-[10px]">(60)</span></th>
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700 text-center">Total</th>
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700 text-center">Grade</th>
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700 text-center leading-tight">Class<br/>Average</th>
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700 text-center">Position</th>
                    <th className="p-2 font-bold text-slate-700">Remark</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {takenSubjects.map((sub: Subject) => {
                    const grade = student.subjectScores[sub.id];
                    const stats = subjectStats[sub.id];
                    const pos = stats.positions[student.id] || 0;
                    return (
                      <tr key={sub.id}>
                        <td className="p-2 border-r border-slate-300 font-bold text-[#0033A0]">{sub.name}</td>
                        <td className="p-2 border-r border-slate-300 text-center">{grade.ca1}</td>
                        <td className="p-2 border-r border-slate-300 text-center">{grade.ca2}</td>
                        <td className="p-2 border-r border-slate-300 text-center">{grade.exam}</td>
                        <td className="p-2 border-r border-slate-300 text-center font-bold">{grade.total}</td>
                        <td className="p-2 border-r border-slate-300 text-center font-bold text-[#0033A0]">{grade.letter}</td>
                        <td className="p-2 border-r border-slate-300 text-center">{stats.average.toFixed(1)}</td>
                        <td className="p-2 border-r border-slate-300 text-center">{getOrdinalSuffix(pos)}</td>
                        <td className="p-2 font-medium text-slate-600">{getRemark(grade.total || 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="report-print-skills flex-[1] flex flex-col gap-6">
              <table className="w-full text-left border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300">
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700 w-2/3">Physical Skills</th>
                    <th className="p-2 font-bold text-slate-700 text-center">Rating</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {PHYSICAL_SKILLS.map(skill => (
                    <tr key={skill}><td className="p-2 border-r border-slate-300">{skill === 'Swimming' ? 'Aerobics' : skill}</td><td className="p-2 text-center font-medium">{getSkillRating(skill)}</td></tr>
                  ))}
                </tbody>
              </table>
              <table className="w-full text-left border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300">
                    <th className="p-2 border-r border-slate-300 font-bold text-slate-700 w-2/3">Affective Skills</th>
                    <th className="p-2 font-bold text-slate-700 text-center">Rating</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {AFFECTIVE_SKILLS.map(skill => (
                    <tr key={skill}><td className="p-2 border-r border-slate-300">{skill}</td><td className="p-2 text-center font-medium">{getSkillRating(skill)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="report-print-ratings grid grid-cols-1 md:grid-cols-2 gap-8 text-xs font-bold text-slate-700 mb-6">
            <div className="space-y-1 border border-slate-200 p-3 rounded bg-slate-50">
              <p>COGNITIVE RATING:</p>
              <p className="font-medium text-slate-600">A = 75-100, B = 65-74, C = 55-64, D = 45-54, E = 40-44, F = 0-39</p>
            </div>
            <div className="space-y-1 border border-slate-200 p-3 rounded bg-slate-50">
              <p>SCALE:</p>
              <div className="font-medium text-slate-600 grid grid-cols-2">
                <span>5 - Very High</span><span>4 - High</span><span>3 - Average</span><span>2 - Below Average</span><span>1 - Low</span>
              </div>
            </div>
          </div>

          <div className="report-print-comments space-y-4 text-sm relative">
            {canEditComments && !bulk && student.subjectsTaken > 0 && (
              <div className="flex items-center gap-4 no-print mb-2">
                <button onClick={handleGenerateComment} disabled={isGeneratingAI} className="flex items-center gap-1.5 bg-indigo-50 text-indigo-700 px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-indigo-100 transition-colors">
                  {isGeneratingAI ? <Loader2 className="w-3.5 h-3.5 animate-spin"/> : <Sparkles className="w-3.5 h-3.5"/>} Auto-Generate AI Comment
                </button>
              </div>
            )}
            <p className="flex items-center"><span className="font-bold text-slate-800 mr-2 whitespace-nowrap">Class Teacher&apos;s Comment:</span> <input disabled={!canEditComments || savingComments} maxLength={500} value={shownTeacherComment} onChange={e => { setDraftComments({ ...currentComments, teacher: e.target.value }); setCommentMessage('Unsaved changes.'); }} className="print:hidden italic text-slate-600 border-b border-slate-300 min-w-0 outline-none bg-transparent w-full disabled:bg-transparent" /><span className="hidden print:inline italic text-slate-600 whitespace-normal">{shownTeacherComment}</span></p>
            <p className="flex items-center"><span className="font-bold text-slate-800 mr-2 whitespace-nowrap">Head Teacher&apos;s Comment:</span> <input disabled={!canEditComments || savingComments} maxLength={500} value={shownHeadComment} onChange={e => { setDraftComments({ ...currentComments, head: e.target.value }); setCommentMessage('Unsaved changes.'); }} className="print:hidden italic text-slate-600 border-b border-slate-300 min-w-0 outline-none bg-transparent w-full disabled:bg-transparent" /><span className="hidden print:inline italic text-slate-600 whitespace-normal">{shownHeadComment}</span></p>
            {canEditComments && <div className="no-print space-y-1">
              <button type="button" onClick={saveComments} disabled={!draftComments || savingComments} className="rounded-lg bg-blue-800 text-white px-4 py-2 font-bold disabled:opacity-50">{savingComments ? 'Saving…' : 'Save Comments'}</button>
              {commentMessage && <p role="status" className="text-sm text-slate-700">{commentMessage}</p>}
            </div>}
            <p className="mt-6"><span className="font-bold text-slate-800">Resumption Date:</span> {reportResumptionDate(resolvedTerm ?? term)}</p>
          </div>

        </div>
      </div>
    </>
  );
}
