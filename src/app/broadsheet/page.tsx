"use client";

import { useState, useEffect } from 'react';
import { Search, Save, Download, Loader2, CheckCircle2, ChevronDown, ArrowRight, TableProperties, PenLine, FileSpreadsheet, X } from 'lucide-react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { finalGrade } from '@/lib/report-display';

const getOrdinalSuffix = (i: number) => {
  if (!i) return '-';
  const j = i % 10, k = i % 100;
  if (j == 1 && k != 11) return i + "st";
  if (j == 2 && k != 12) return i + "nd";
  if (j == 3 && k != 13) return i + "rd";
  return i + "th";
};

export default function BroadsheetPage() {
  const { data: gateSession, status } = useSession();
  // Families and students never see class broadsheets: their results live on
  // the per-student report sheet. Block the page itself, not just nav links.
  const gateRole = status === 'authenticated' ? gateSession?.user?.role : null;
  if (gateRole === 'PARENT' || gateRole === 'STUDENT') {
    const ownId = gateSession?.user?.id ? encodeURIComponent(gateSession.user.id) : '';
    return (
      <div className="mx-auto max-w-xl p-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-slate-700 shadow-sm">
          <h1 className="text-lg font-black text-slate-900">Report sheets only</h1>
          <p className="mt-2 text-sm">{gateRole === 'PARENT'
            ? <>Class broadsheets are a staff tool. Your child&apos;s results live on their own report sheet — open it from the Parent Dashboard under My Wards.</>
            : <>Class broadsheets are a staff tool. Your results live on your own report sheet — subjects, grades, position and attendance.</>}</p>
          <Link href={gateRole === 'PARENT' ? '/dashboard' : `/reportsheet/${ownId}`}
            className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-[#0033A0] px-5 py-3 text-sm font-bold text-white">
            {gateRole === 'PARENT' ? 'Back to my dashboard' : 'Open my report sheet'}
          </Link>
        </div>
      </div>
    );
  }
  return <BroadsheetWorkspace />;
}

function BroadsheetWorkspace() {
  const { data: session } = useSession();
  const userRole = session?.user?.role;
  const isReadOnly = userRole !== 'STAFF' && userRole !== 'ADMIN';
  const isSuperAdmin = userRole === 'ADMIN' && session?.user?.id === 'admin-1';
  const canManageSubjectOfferings = isSuperAdmin || (userRole === 'STAFF' && ['TEACHER', 'ACCOUNTANT_TEACHER'].includes(session?.user?.staffRole || ''));
  const [termOptions, setTermOptions] = useState<string[]>(['Term 1 - 2024']);
  const [selectedTerm, setSelectedTerm] = useState('Term 1 - 2024');
  const [reportError, setReportError] = useState('');
  const [approving, setApproving] = useState(false);
  const [approvalMessage, setApprovalMessage] = useState('');
  const [scoreEntryWindow, setScoreEntryWindow] = useState<{term:string;configured:boolean;isOpen:boolean;isReopened:boolean;reason:string}|null>(null);

  const [viewMode, setViewMode] = useState<'class' | 'entry'>('class');

  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  
  // Data for "Class" View
  const [classData, setClassData] = useState<any>(null);
  const [classLoading, setClassLoading] = useState(false);

  // Data for "Entry" View
  const [students, setStudents] = useState<any[]>([]);
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [entryNotice, setEntryNotice] = useState('');

  // Modal State
  const [selectedStudent, setSelectedStudent] = useState<any>(null);

  // Fetch Classes and Subjects
  useEffect(() => {
    const fetchData = async () => {
      try {
        let defaultClassId = null;
        let allowedClassIds: Set<string> | null = null;
        if (userRole === 'STUDENT' && session?.user?.id) {
          const stRes = await fetch(`/api/student-dashboard?studentId=${encodeURIComponent(session.user.id)}`);
          const stData = await stRes.json();
          if (stData.success && stData.data?.student?.classId) {
            defaultClassId = stData.data.student.classId;
          }
        } else if (userRole === 'PARENT' && session?.user?.id) {
          const pRes = await fetch('/api/parents');
          const pData = await pRes.json();
          if (pData.success) {
            const parent = pData.data.find((p: any) => p.id === session.user.id || p.email === session.user.id || p.phone === session.user.id);
            if (parent && parent.students) {
              allowedClassIds = new Set(parent.students.map((child: any) => child.classId).filter(Boolean));
              defaultClassId = parent.students.find((child: any) => child.classId)?.classId || null;
            }
          }
        }

        const [classRes, subjectRes, termRes] = await Promise.all([
          fetch('/api/classes'), fetch('/api/subjects'), fetch('/api/terms')
        ]);
        const classData = await classRes.json();
        const subjectData = await subjectRes.json();
        const termData = await termRes.json();
        if (termData.success) {
          const keys = termData.data.map((item: any) => `${item.name} ${item.session}`);
          setTermOptions(Array.from(new Set(['Term 1 - 2024', ...keys])));
          const current = termData.data.find((item: any) => item.isCurrent);
          if (current) setSelectedTerm(`${current.name} ${current.session}`);
        }

        if (classData.success) {
          const visibleClasses = userRole === 'PARENT' ? classData.data.filter((item: any) => allowedClassIds?.has(item.id))
            : userRole === 'STUDENT' ? classData.data.filter((item: any) => item.id === defaultClassId) : classData.data;
          setClasses(visibleClasses);
          if (defaultClassId) setSelectedClass(defaultClassId);
          else if (visibleClasses.length > 0) setSelectedClass(visibleClasses[0].id);
        }
        if (subjectData.success) {
          setSubjects(subjectData.data);
          if (subjectData.data.length > 0) setSelectedSubject(subjectData.data[0].id);
        }
      } catch (err) {
        console.error(err);
      }
    };
    fetchData();
  }, [userRole, session?.user?.id]);

  useEffect(() => {
    if (isReadOnly || !selectedTerm) return;
    let active = true;
    const refreshWindow = () => fetch(`/api/score-entry-windows?term=${encodeURIComponent(selectedTerm)}`, { cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error || 'Could not check score-entry deadline');
        if (active) setScoreEntryWindow(data.data);
      })
      .catch(() => { if (active) setScoreEntryWindow(null); });
    void refreshWindow();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refreshWindow(); }, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [selectedTerm, isReadOnly]);
  const scoreEntryOpen = !!scoreEntryWindow && scoreEntryWindow.term === selectedTerm && scoreEntryWindow.isOpen;

  // Fetch full class broadsheet
  useEffect(() => {
    if (viewMode !== 'class' || !selectedClass) return;
    
    const fetchClassBroadsheet = async () => {
      setClassLoading(true); setReportError(''); setClassData(null); setApprovalMessage('');
      try {
        const res = await fetch(`/api/broadsheet/class?classId=${encodeURIComponent(selectedClass)}&term=${encodeURIComponent(selectedTerm)}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || !data.success) { setReportError(data.error || 'Report unavailable'); return; }
        if (data.success) {
          const { students: stus, subjects: subs } = data.data;

          // Aggregation Engine
          let classTotalAverage = 0;
          let highestAverage = 0;
          let lowestAverage = 100;

          // Calculate student totals and averages
          const studentStats = stus.map((stu: any) => {
            let totalScore = 0;
            let subjectsTaken = 0;
            const subjectScores: Record<string, any> = {};

            stu.grades.forEach((g: any) => {
              totalScore += (g.total || 0);
              subjectsTaken += 1;
              subjectScores[g.subjectId] = g;
            });

            const average = subjectsTaken > 0 ? (totalScore / subjectsTaken) : 0;
            if (average > highestAverage) highestAverage = average;
            if (average < lowestAverage && subjectsTaken > 0) lowestAverage = average;

            return { ...stu, totalScore, average, subjectsTaken, subjectScores };
          });

          // Sort by average to determine positions
          studentStats.sort((a: any, b: any) => b.average - a.average);
          studentStats.forEach((stu: any, index: number) => {
            stu.position = index + 1;
            classTotalAverage += stu.average;
          });

          const overallClassAverage = studentStats.length > 0 ? (classTotalAverage / studentStats.length) : 0;

          // Subject-level calculations (Averages and Positions per subject)
          const subjectStats: Record<string, any> = {};
          subs.forEach((sub: any) => {
            let sum = 0;
            let count = 0;
            const scores: any[] = [];

            studentStats.forEach((stu: any) => {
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

            subjectStats[sub.id] = {
              average: count > 0 ? (sum / count) : 0,
              highest: scores.length > 0 ? scores[0].total : 0,
              lowest: scores.length > 0 ? scores[scores.length - 1].total : 0,
              positions
            };
          });

          setClassData({
            students: studentStats,
            subjects: subs,
            overallClassAverage,
            highestAverage,
            lowestAverage: lowestAverage === 100 ? 0 : lowestAverage,
            subjectStats,
            approved: data.data.approved,
            subjectsConfigured: data.data.subjectsConfigured,
            subjectOfferingsComplete: data.data.subjectOfferingsComplete,
            studentsWithoutConfiguredOfferings: data.data.studentsWithoutConfiguredOfferings
          });
        }
      } catch (err) {
        setReportError('Could not load the report. Please retry.');
      } finally {
        setClassLoading(false);
      }
    };
    fetchClassBroadsheet();
  }, [selectedClass, selectedTerm, viewMode]);

  // Fetch Data Entry (Single Subject)
  useEffect(() => {
    if (viewMode !== 'entry' || !selectedClass || !selectedSubject) return;
    
    const fetchEntryData = async () => {
      setLoading(true); setEntryNotice('');
      try {
        const [stuRes, gradeRes] = await Promise.all([
          fetch(`/api/students?classId=${selectedClass}`),
          fetch(`/api/grades?classId=${encodeURIComponent(selectedClass)}&subjectId=${encodeURIComponent(selectedSubject)}&term=${encodeURIComponent(selectedTerm)}`)
        ]);
        const [stuData, gradeData] = await Promise.all([stuRes.json(), gradeRes.json()]);
        if (!stuRes.ok || !stuData.success) throw new Error(stuData.error || 'Could not load students');
        if (!gradeRes.ok || !gradeData.success) throw new Error(gradeData.error || 'Could not load offered students');
        const offeredIds = new Set(Array.isArray(gradeData.offeredStudentIds) ? gradeData.offeredStudentIds : []);
        if (!offeredIds.size) {
          setStudents([]);
          setEntryNotice(gradeData.subjectsConfigured
            ? 'No active students are assigned this subject for the selected term.'
            : 'Subject offerings are not configured for this class and term. Use Manage Subject Offerings first.');
          return;
        }
        const eligibleStudents = stuData.data.filter((stu: any) => offeredIds.has(stu.id));
        const studentsWithGrades = eligibleStudents.map((stu: any) => {
          const existingGrade = gradeData.data.find((grade: any) => grade.studentId === stu.id);
          return { ...stu, ca1: existingGrade?.ca1 || 0, ca2: existingGrade?.ca2 || 0, exam: existingGrade?.exam || 0 };
        });
        setStudents(studentsWithGrades);
      } catch (cause) {
        setStudents([]);
        setEntryNotice(cause instanceof Error ? cause.message : 'Could not load subject entry.');
      } finally { setLoading(false); }
    };
    fetchEntryData();
  }, [selectedClass, selectedSubject, selectedTerm, viewMode]);

  // Calculations for Data Entry
  const calculateGrade = (ca1: number, ca2: number, exam: number) => {
    const total = (Number(ca1) || 0) + (Number(ca2) || 0) + (Number(exam) || 0);
    let grade = 'F', color = 'text-red-600 bg-red-100';
    if (total >= 75) { grade = 'A'; color = 'text-emerald-700 bg-emerald-100'; }
    else if (total >= 65) { grade = 'B'; color = 'text-[#0033A0] bg-blue-100'; }
    else if (total >= 55) { grade = 'C'; color = 'text-yellow-700 bg-yellow-100'; }
    else if (total >= 45) { grade = 'D'; color = 'text-orange-700 bg-orange-100'; }
    else if (total >= 40) { grade = 'E'; color = 'text-amber-700 bg-amber-100'; }
    return { total, grade, color };
  };

  const handleScoreChange = (id: string, field: 'ca1' | 'ca2' | 'exam', value: string) => {
    const numValue = value === '' ? 0 : Math.min(Math.max(parseInt(value, 10), 0), field === 'exam' ? 60 : 20);
    setStudents(students.map(student => student.id === id ? { ...student, [field]: numValue } : student));
    setSaveMessage('');
  };

  const saveGrades = async () => {
    if (!selectedClass || !selectedSubject || students.length === 0) return;
    if (!scoreEntryOpen) { setSaveMessage(scoreEntryWindow?.reason || 'Checking score-entry deadline. Refresh or contact the super admin.'); return; }
    setSaving(true);
    setSaveMessage('');
    try {
      const gradesPayload = students.map(stu => {
        const { total, grade } = calculateGrade(stu.ca1, stu.ca2, stu.exam);
        return { studentId: stu.id, ca1: stu.ca1, ca2: stu.ca2, exam: stu.exam, total, grade };
      });
      const res = await fetch('/api/grades', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subjectId: selectedSubject, classId: selectedClass, term: selectedTerm, grades: gradesPayload })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not save grades');
      setSaveMessage('Grades saved as a draft. The super admin must approve this class and term before families can see the results.');
      setClassData(null);
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Failed to connect to the server.');
    } finally {
      setSaving(false);
    }
  };

  const changeApproval = async () => {
    if (!isSuperAdmin || !selectedClass || !classData) return;
    const next = !classData.approved;
    if (!confirm(next ? `Approve and release ${selectedTerm} results for this class?` : 'Withdraw these results from parents and students?')) return;
    setApproving(true); setApprovalMessage('');
    try {
      const res = await fetch('/api/report-releases', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId: selectedClass, term: selectedTerm, approved: next }) });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.error || 'Could not update approval');
      setClassData({ ...classData, approved: result.data.approved });
      setApprovalMessage(next ? 'Approved: families can now see this class and term.' : 'Release withdrawn: reports are private again.');
    } catch (error) { setApprovalMessage(error instanceof Error ? error.message : 'Could not update approval'); }
    finally { setApproving(false); }
  };

  return (
    <div className="space-y-6 pb-32">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Broadsheet & Reports</h1>
          <p className="text-slate-500">View aggregate class sheets or enter subject grades.</p>
        </div>
        
        {/* Toggle View */}
        <div className="flex bg-slate-200 p-1 rounded-lg">
          <button 
            onClick={() => setViewMode('class')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-bold transition-all ${
              viewMode === 'class' ? 'bg-white text-[#0033A0] shadow-sm' : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            <TableProperties className="w-4 h-4" /> Class Arm Broadsheet
          </button>
          {!isReadOnly && (
            <button 
              onClick={() => setViewMode('entry')}
              className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-bold transition-all ${
                viewMode === 'entry' ? 'bg-white text-[#0033A0] shadow-sm' : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <PenLine className="w-4 h-4" /> Subject Grading (Entry)
            </button>
          )}
        </div>
        {canManageSubjectOfferings && <Link href="/subject-offerings" className="inline-flex min-h-10 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-3 text-sm font-bold text-blue-800 hover:bg-blue-100">Manage Subject Offerings</Link>}
      </div>

      {isReadOnly && userRole === 'STUDENT' && (
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-4">
          <p className="text-sm font-bold text-[#0033A0]">Note: You are viewing records for your assigned class.</p>
        </div>
      )}

      {/* Shared Controls */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row gap-4 items-end">
        {(!isReadOnly || userRole === 'PARENT') && (
          <div className="flex-1 w-full">
            <label className="block text-xs font-medium text-slate-500 mb-1">Select Class Level</label>
            <select 
              value={selectedClass} 
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none font-bold text-slate-700"
            >
              {classes.length === 0 && <option value="">No classes configured...</option>}
              {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        )}
        
        {viewMode === 'entry' && (
          <div className="flex-1 w-full">
            <label className="block text-xs font-medium text-slate-500 mb-1">Select Subject</label>
            <select 
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none font-bold text-slate-700"
            >
              {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}

        <div className="flex-1 w-full">
          <label className="block text-xs font-medium text-slate-500 mb-1">Term and Session</label>
          <select value={selectedTerm} onChange={e => setSelectedTerm(e.target.value)} className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none font-medium text-slate-700">
            {termOptions.map(term => <option key={term} value={term}>{term}</option>)}
          </select>
        </div>
      </div>

      {viewMode === 'class' && selectedClass && !classLoading && classData && !isReadOnly && (
        <div className={`rounded-xl border p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 ${classData.approved ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'}`}>
          <div><p className="font-bold text-slate-900">{classData.approved ? 'Approved for families' : 'Draft: visible to staff only'}</p>
            <p className="text-sm text-slate-600">{selectedTerm} · {classes.find(c => c.id === selectedClass)?.name}</p>
            {approvalMessage && <p role="status" className="text-sm font-semibold text-slate-700 mt-1">{approvalMessage}</p>}
          </div>
          {isSuperAdmin && <button type="button" disabled={approving} onClick={changeApproval}
            className={`rounded-lg px-4 py-2.5 text-white font-bold text-sm disabled:opacity-60 ${classData.approved ? 'bg-amber-700' : 'bg-emerald-700'}`}>
            {approving ? 'Updating...' : classData.approved ? 'Withdraw Approval' : 'Approve Results'}
          </button>}
        </div>
      )}

      {/* --- CLASS BROADSHEET VIEW --- */}
      {viewMode === 'class' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          {classLoading ? (
            <div className="p-20 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-[#0033A0]" /></div>
          ) : reportError || !classData ? (
            <div role="status" className="p-10 text-center text-slate-700">{reportError || 'Select a class and term to view results.'}</div>
          ) : classData.students.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              <TableProperties className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <p className="font-medium text-slate-900">No students in this class.</p>
            </div>
          ) : (
            <>
              {!isReadOnly && <div className="p-4 border-b border-slate-200 no-print">
                <Link href={`/reportsheet/bulk/${encodeURIComponent(selectedClass)}?term=${encodeURIComponent(selectedTerm)}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0033A0] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#002277]">
                  <Download className="w-4 h-4" /> View / Download All Reports
                </Link>
              </div>}
              {/* Analytics Bar */}
              <div className="p-4 border-b border-slate-200 bg-blue-50/30 flex flex-wrap gap-6 text-sm">
                <p className="text-slate-600 font-medium">No. of students: <span className="font-bold text-[#0033A0]">{classData.students.length}</span></p>
                <p className="text-slate-600 font-medium">Class Average: <span className="font-bold text-[#0033A0]">{classData.overallClassAverage.toFixed(2)}</span></p>
                <p className="text-slate-600 font-medium">Highest Average in Class: <span className="font-bold text-[#0033A0]">{classData.highestAverage.toFixed(2)}</span></p>
                <p className="text-slate-600 font-medium">Lowest Average in Class: <span className="font-bold text-[#0033A0]">{classData.lowestAverage.toFixed(2)}</span></p>
              </div>
              {!classData.subjectOfferingsComplete && <div role="status" className="border-b border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                {classData.studentsWithoutConfiguredOfferings ? `${classData.studentsWithoutConfiguredOfferings} student(s) still use their existing graded subjects or have no subject list set for this term.` : 'Subject offerings are not fully configured for this class and term.'}
                {canManageSubjectOfferings && <Link href="/subject-offerings" className="ml-1 font-bold underline">Manage Subject Offerings</Link>}
              </div>}

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200">
                      <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider sticky left-0 bg-slate-50 z-10 min-w-[250px]">Students</th>
                      {classData.subjects.map((sub: any) => (
                        <th key={sub.id} className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-center border-l border-slate-200">
                          {sub.name.substring(0, 3)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {classData.students.filter((stu: any) => {
                      if (userRole === 'STUDENT') return stu.id === session?.user?.id;
                      if (userRole === 'PARENT') return stu.parent?.email === session?.user?.id || stu.parentId === session?.user?.id || stu.parent?.phone === session?.user?.id;
                      return true;
                    }).map((stu: any) => (
                      <tr 
                        key={stu.id} 
                        className="hover:bg-blue-50/50 transition-colors cursor-pointer group"
                        onClick={() => setSelectedStudent(stu)}
                      >
                        <td className="px-6 py-3 sticky left-0 bg-white group-hover:bg-blue-50/50 z-10">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-blue-100 text-[#0033A0] flex items-center justify-center font-bold text-xs">
                              {stu.firstName[0]}{stu.lastName[0]}
                            </div>
                            <div>
                              <p className="text-sm font-bold text-slate-900 group-hover:text-[#0033A0]">{stu.firstName} {stu.lastName}</p>
                              <p className="text-[10px] text-slate-500 font-mono">{stu.id}</p>
                            </div>
                          </div>
                        </td>
                        {classData.subjects.map((sub: any) => {
                          const score = stu.subjectScores[sub.id]?.total;
                          const offered = Array.isArray(stu.offeredSubjectIds) && stu.offeredSubjectIds.includes(sub.id);
                          return (
                            <td key={sub.id} className="px-4 py-3 text-center border-l border-slate-100 text-sm font-medium text-slate-700">
                              {score !== undefined ? score : offered ? '-' : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* --- DATA ENTRY VIEW --- */}
      {viewMode === 'entry' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className={`border-b p-4 text-sm ${scoreEntryOpen ? 'border-emerald-200 bg-emerald-50 text-emerald-950' : 'border-amber-200 bg-amber-50 text-amber-950'}`}>
            <p className="font-bold">{scoreEntryWindow?.term === selectedTerm && scoreEntryWindow.isOpen ? scoreEntryWindow.isReopened ? 'Score entry temporarily reopened' : 'Score entry is open' : 'Score entry is locked'}</p>
            <p className="mt-1">{scoreEntryWindow?.term === selectedTerm ? scoreEntryWindow.reason : 'Checking the school-wide term deadline…'}</p>
            {!scoreEntryWindow?.configured && <p className="mt-1 text-xs">The super admin must configure this term’s score-entry window in Configuration → Terms & Sessions.</p>}
          </div>
          {entryNotice && <div role="status" className="border-b border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">{entryNotice} {canManageSubjectOfferings && <Link href="/subject-offerings" className="ml-1 font-bold underline">Manage Subject Offerings</Link>}</div>}
          <div className="p-4 border-b border-slate-200 flex justify-end bg-slate-50">
            <button onClick={saveGrades} disabled={saving || students.length === 0 || !scoreEntryOpen} className={`flex items-center gap-2 text-white px-5 py-2 rounded-lg text-sm font-bold ${saving || students.length === 0 || !scoreEntryOpen ? 'bg-blue-400' : 'bg-[#0033A0] hover:bg-[#002277]'}`}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save Subject Grades
            </button>
          </div>

          {saveMessage && (
            <div className="bg-emerald-50 border-b border-emerald-200 text-emerald-700 p-3 flex items-center gap-3 text-sm">
              <CheckCircle2 className="w-4 h-4" /> <span className="font-bold">{saveMessage}</span>
            </div>
          )}

          {loading ? (
            <div className="p-12 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-[#0033A0]" /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0A192F] text-white">
                    <th className="px-4 py-3 text-sm font-semibold">Student Name</th>
                    <th className="px-4 py-3 text-sm font-semibold w-24">CA 1 (20)</th>
                    <th className="px-4 py-3 text-sm font-semibold w-24">CA 2 (20)</th>
                    <th className="px-4 py-3 text-sm font-semibold w-24">Exam (60)</th>
                    <th className="px-4 py-3 text-sm font-semibold text-center w-24">Total</th>
                    <th className="px-4 py-3 text-sm font-semibold text-center w-24">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {students.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500 font-medium">No students found.</td></tr>
                  ) : (
                    students.map((student) => {
                      const { total, grade, color } = calculateGrade(student.ca1, student.ca2, student.exam);
                      return (
                        <tr key={student.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 text-sm font-bold text-slate-900">{student.firstName} {student.lastName}</td>
                          <td className="px-4 py-3"><input type="number" value={student.ca1 || ''} onChange={(e) => handleScoreChange(student.id, 'ca1', e.target.value)} disabled={!scoreEntryOpen} className="w-full px-2 py-1.5 text-center border rounded outline-none" /></td>
                          <td className="px-4 py-3"><input type="number" value={student.ca2 || ''} onChange={(e) => handleScoreChange(student.id, 'ca2', e.target.value)} disabled={!scoreEntryOpen} className="w-full px-2 py-1.5 text-center border rounded outline-none" /></td>
                          <td className="px-4 py-3"><input type="number" value={student.exam || ''} onChange={(e) => handleScoreChange(student.id, 'exam', e.target.value)} disabled={!scoreEntryOpen} className="w-full px-2 py-1.5 text-center border rounded outline-none" /></td>
                          <td className="px-4 py-3 text-center font-bold text-slate-700">{total}</td>
                          <td className="px-4 py-3 text-center"><span className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-sm font-bold ${color}`}>{grade}</span></td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* STUDENT PERFORMANCE MODAL (Matches Screenshot 2) */}
      {selectedStudent && classData && (
        <div className="fixed inset-0 bg-[#0A192F]/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden animation-fade-in flex flex-col max-h-[90vh]">
            
            {/* Header Block */}
            <div className="bg-[#0033A0] text-white p-6 relative">
              <button onClick={() => setSelectedStudent(null)} className="absolute top-4 right-4 p-1 bg-white/10 hover:bg-white/20 rounded-full transition-colors">
                <X className="w-5 h-5" />
              </button>
              
              <div className="flex justify-between items-start">
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-full bg-white text-[#0033A0] flex items-center justify-center font-black text-2xl shadow-lg">
                    {selectedStudent.firstName[0]}{selectedStudent.lastName[0]}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-blue-200 uppercase tracking-wider mb-1">{selectedStudent.id}</p>
                    <h2 className="text-2xl font-bold">{selectedStudent.firstName} {selectedStudent.lastName}</h2>
                    <p className="text-blue-100 text-sm mt-1">{classes.find(c => c.id === selectedClass)?.name}</p>
                  </div>
                </div>
                
                <div className="flex flex-col items-end gap-3">
                  <div className="flex items-center gap-1.5 bg-emerald-500/20 px-3 py-1 rounded-full text-emerald-100 text-xs font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {classData.approved ? 'Approved' : 'Draft - Staff Only'}
                  </div>
                  <Link 
                    href={`/reportsheet/${encodeURIComponent(selectedStudent.id)}?classId=${encodeURIComponent(selectedClass)}&term=${encodeURIComponent(selectedTerm)}`}
                    className="bg-white text-[#0033A0] hover:bg-blue-50 px-5 py-2.5 rounded-lg text-sm font-bold transition-colors shadow-sm"
                  >
                    View Reportsheet
                  </Link>
                </div>
              </div>

              {/* Stats Row */}
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4 mt-8">
                <div>
                  <p className="text-xs font-bold text-blue-200 mb-1">Position</p>
                  <p className="text-xl font-bold">{selectedStudent.position} <span className="text-sm font-normal text-blue-200">/ {classData.students.length}</span></p>
                </div>
                <div>
                  <p className="text-xs font-bold text-blue-200 mb-1">Final Grade</p>
                  <p className="text-xl font-bold">
                    {selectedStudent.subjectsTaken ? finalGrade(selectedStudent.average) : 'N/A'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-blue-200 mb-1">Total Score</p>
                  <p className="text-xl font-bold">{selectedStudent.totalScore}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-blue-200 mb-1">Final Average</p>
                  <p className="text-xl font-bold">{selectedStudent.average.toFixed(2)}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-blue-200 mb-1">No. of Subjects</p>
                  <p className="text-xl font-bold">{selectedStudent.subjectsTaken}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-blue-200 mb-1">Class Average</p>
                  <p className="text-xl font-bold">{classData.overallClassAverage.toFixed(2)}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-blue-200 mb-1">High/Low Avg</p>
                  <p className="text-sm font-bold">{classData.highestAverage.toFixed(2)} / {classData.lowestAverage.toFixed(2)}</p>
                </div>
              </div>
            </div>

            {/* Detailed Table */}
            <div className="p-0 overflow-y-auto flex-1 bg-slate-50">
              <div className="p-4 bg-slate-100 border-b border-slate-200 font-bold text-slate-500 text-xs tracking-wider uppercase">Assessments</div>
              <table className="w-full text-left border-collapse">
                <thead className="bg-white border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="px-6 py-3 text-xs font-bold text-slate-500 uppercase">Subjects</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase text-center">CA 1</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase text-center">CA 2</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase text-center">EXAM</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-900 uppercase text-center">TOTAL</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase text-center">Grade</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase text-center">Position</th>
                    <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase text-center">Out of</th>
                    <th className="px-6 py-3 text-xs font-bold text-slate-500 uppercase text-right">Class average</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {classData.subjects.map((sub: any) => {
                    const grade = selectedStudent.subjectScores[sub.id];
                    if (!grade) return null; // Only show subjects they took
                    
                    const subStats = classData.subjectStats[sub.id];
                    const pos = subStats.positions[selectedStudent.id];
                    
                    return (
                      <tr key={sub.id} className="hover:bg-slate-50">
                        <td className="px-6 py-3 font-bold text-slate-700 text-sm">{sub.name}</td>
                        <td className="px-4 py-3 text-center text-slate-600 text-sm">{grade.ca1}/20</td>
                        <td className="px-4 py-3 text-center text-slate-600 text-sm">{grade.ca2}/20</td>
                        <td className="px-4 py-3 text-center text-slate-600 text-sm">{grade.exam}/60</td>
                        <td className="px-4 py-3 text-center font-bold text-slate-900">{grade.total}</td>
                        <td className="px-4 py-3 text-center font-bold text-[#0033A0]">{grade.letter}</td>
                        <td className="px-4 py-3 text-center font-bold text-slate-700">{getOrdinalSuffix(pos)}</td>
                        <td className="px-4 py-3 text-center text-slate-500 text-sm">{Object.keys(subStats.positions).length}</td>
                        <td className="px-6 py-3 text-right text-slate-600 text-sm font-medium">{subStats.average.toFixed(1)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            
          </div>
        </div>
      )}
    </div>
  );
}
