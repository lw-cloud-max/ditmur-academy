"use client";

import { useState, useEffect } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Save, Users, Loader2, CheckCircle2, Check, X } from 'lucide-react';
import Link from 'next/link';
import { isDateKey, isWeekdayDateKey, localDateKey } from '@/lib/attendance-calendar';

interface AbsenceReason {
  studentId: string;
  studentName: string;
  isExcused: boolean;
  reason: string;
}

export default function AttendancePage() {
  const [classes, setClasses] = useState<any[]>([]);
  const [selectedClass, setSelectedClass] = useState('');
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingStudents, setLoadingStudents] = useState(false);

  // Calendar State
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [currentTermLabel, setCurrentTermLabel] = useState('');
  
  // Local state to hold attendance for the selected class/date.
  const [attendanceRecord, setAttendanceRecord] = useState<Record<string, Record<string, string>>>({});
  const [calendarEvents, setCalendarEvents] = useState<any[]>([]);
  const [attendanceLoad, setAttendanceLoad] = useState<{ key: string; error: string }>({ key: '', error: '' });
  const [saving, setSaving] = useState(false);
  // One-tap Present state: per-pupil instant saves never block the bulk flow.
  const [quickSaving, setQuickSaving] = useState<Record<string, boolean>>({});
  const [markAllSaving, setMarkAllSaving] = useState(false);
  const [quickError, setQuickError] = useState<{ studentId: string | null; message: string }>({ studentId: null, message: '' });

  // Absence reason modal state
  const [showAbsenceModal, setShowAbsenceModal] = useState(false);
  const [currentAbsentStudent, setCurrentAbsentStudent] = useState<any>(null);
  const [absenceReason, setAbsenceReason] = useState('');
  const [isExcused, setIsExcused] = useState(false);
  const [absenceReasons, setAbsenceReasons] = useState<Record<string, Record<string, AbsenceReason>>>({});

  // Fetch Classes on load
  useEffect(() => {
    const fetchClasses = async () => {
      try {
        const res = await fetch('/api/classes');
        const data = await res.json();
        if (data.success) {
          setClasses(data.data);
          if (data.data.length > 0) setSelectedClass(data.data[0].id);
        }
      } catch (err) {
        console.error("Failed to fetch classes");
      } finally {
        setLoading(false);
      }
    };
    fetchClasses();
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/terms', { cache: 'no-store' }).then(response => response.json()).then(data => {
      if (!active || !data.success || !Array.isArray(data.data)) return;
      const current = data.data.find((item: { isCurrent: boolean }) => item.isCurrent);
      const first = data.data[0];
      setCurrentTermLabel(current ? `${current.name} ${current.session}` : first ? `${first.name} ${first.session}` : 'Term 1 - 2024');
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshCalendar = async () => {
      try {
        const response = await fetch('/api/calendar', { cache: 'no-store' });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Could not load school calendar');
        if (active) setCalendarEvents(result.data);
      } catch {
        if (active) setCalendarEvents([]);
      }
    };
    refreshCalendar();
    window.addEventListener('focus', refreshCalendar);
    return () => { active = false; window.removeEventListener('focus', refreshCalendar); };
  }, []);

  // Fetch Students when Class changes
  useEffect(() => {
    const fetchStudents = async () => {
      if (!selectedClass) {
        setStudents([]);
        return;
      }
      setLoadingStudents(true);
      try {
        const res = await fetch(`/api/students?classId=${selectedClass}`);
        const data = await res.json();
        if (data.success) {
          setStudents(data.data);
        }
      } catch (err) {
        console.error("Failed to fetch students");
      } finally {
        setLoadingStudents(false);
      }
    };
    fetchStudents();
  }, [selectedClass]);

  // Calendar Helpers
  const getDaysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (year: number, month: number) => new Date(year, month, 1).getDay();
  
  const nextMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1));
  const prevMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1));

  const daysInMonth = getDaysInMonth(currentMonth.getFullYear(), currentMonth.getMonth());
  const firstDay = getFirstDayOfMonth(currentMonth.getFullYear(), currentMonth.getMonth());
  // Adjust so Monday is the first day of the grid
  const adjustedFirstDay = firstDay === 0 ? 6 : firstDay - 1; 
  const blanks = Array.from({ length: adjustedFirstDay });
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  const dateString = localDateKey(selectedDate);
  const registerKey = `${selectedClass}:${dateString}`;
  const loadingAttendance = !!selectedClass && attendanceLoad.key !== registerKey;
  const attendanceLoadError = attendanceLoad.key === registerKey ? attendanceLoad.error : '';
  const holidayEvent = calendarEvents.find(event => {
    const eventDate = new Date(event.date);
    return typeof event.type === 'string' && event.type.toLowerCase() === 'holiday' &&
      !Number.isNaN(eventDate.getTime()) && eventDate.toISOString().slice(0, 10) === dateString;
  });
  const isWeekend = isDateKey(dateString) && !isWeekdayDateKey(dateString);
  const isSchoolClosed = isWeekend || !!holidayEvent;

  useEffect(() => {
    if (!selectedClass || !isDateKey(dateString)) return;
    let active = true;
    fetch(`/api/attendance?classId=${encodeURIComponent(selectedClass)}&date=${encodeURIComponent(dateString)}`, { cache: 'no-store' })
      .then(async response => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Could not load the saved register');
        if (!active) return;
        const marks: Record<string, string> = {};
        for (const row of result.data as { studentId: string; status: string }[]) marks[row.studentId] = row.status;
        setAttendanceRecord(previous => ({ ...previous, [registerKey]: marks }));
        setAttendanceLoad({ key: registerKey, error: '' });
      })
      .catch(cause => {
        if (!active) return;
        setAttendanceRecord(previous => ({ ...previous, [registerKey]: {} }));
        setAttendanceLoad({ key: registerKey, error: cause instanceof Error ? cause.message : 'Could not load the saved register' });
      });
    return () => { active = false; };
  }, [selectedClass, dateString, registerKey]);

  const handleMarkAttendance = (studentId: string, status: string) => {
    if (isSchoolClosed || loadingAttendance) return;
    // If marking as absent, show the reason modal
    if (status === 'ABSENT') {
      const student = students.find(s => s.id === studentId);
      setCurrentAbsentStudent(student);
      setAbsenceReason('');
      setIsExcused(false);
      setShowAbsenceModal(true);
      return;
    }

    // If changing from absent to present/late, remove the absence reason
    if (absenceReasons[registerKey]?.[studentId]) {
      setAbsenceReasons(previous => {
        const dayReasons = { ...(previous[registerKey] || {}) };
        delete dayReasons[studentId];
        return { ...previous, [registerKey]: dayReasons };
      });
    }

    setAttendanceRecord(prev => ({
      ...prev,
      [registerKey]: {
        ...prev[registerKey],
        [studentId]: status
      }
    }));
  };

  const handleAbsenceSubmit = () => {
    if (!currentAbsentStudent) return;

    // Save the absence reason
    setAbsenceReasons(previous => ({
      ...previous,
      [registerKey]: {
        ...(previous[registerKey] || {}),
        [currentAbsentStudent.id]: {
          studentId: currentAbsentStudent.id,
          studentName: `${currentAbsentStudent.firstName} ${currentAbsentStudent.lastName}`,
          isExcused,
          reason: absenceReason
        }
      }
    }));

    // Mark as absent
    setAttendanceRecord(prev => ({
      ...prev,
      [registerKey]: {
        ...prev[registerKey],
        [currentAbsentStudent.id]: 'ABSENT'
      }
    }));

    setShowAbsenceModal(false);
    setCurrentAbsentStudent(null);
  };

  // Save explicit rows through the attendance API and award behavior points,
  // exactly as the bulk Save Register flow has always done. Shared by the
  // bulk save, one-tap Present and Mark-all-present so behavior points and
  // payloads stay identical however a mark was saved.
  const saveAttendanceRows = async (rowsToSave: { studentId: string; status: string }[]) => {
    const attendanceData = rowsToSave.map(record => ({
      studentId: record.studentId,
      status: record.status,
      date: dateString,
      classId: selectedClass,
      absenceReason: absenceReasons[registerKey]?.[record.studentId]?.reason || null,
      isExcused: absenceReasons[registerKey]?.[record.studentId]?.isExcused || false
    }));
    const res = await fetch('/api/attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attendance: attendanceData, date: dateString })
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to save attendance');

    // Automatically award behavior points based on attendance
    for (const record of attendanceData) {
      try {
        if (record.status === 'ABSENT' && !record.isExcused) {
          await fetch('/api/behavior/auto', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              studentId: record.studentId,
              attendanceStatus: 'ABSENT',
              date: record.date,
              term: currentTermLabel,
              reason: record.absenceReason
            })
          });
        } else if (record.status === 'LATE') {
          await fetch('/api/behavior/auto', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              studentId: record.studentId,
              attendanceStatus: 'LATE',
              date: record.date,
              term: currentTermLabel
            })
          });
        } else if (record.status === 'PRESENT') {
          await fetch('/api/behavior/auto', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              studentId: record.studentId,
              attendanceStatus: 'PRESENT',
              date: record.date,
              term: currentTermLabel
            })
          });
        }
      } catch (err) {
        console.error('Failed to award behavior points:', err);
      }
    }
  };

  const handleSaveAttendance = async () => {
    if (isSchoolClosed) {
      alert(holidayEvent ? `School is closed for ${holidayEvent.title}. Attendance was not changed.` : 'Attendance cannot be marked on weekends.');
      return;
    }
    // Save only explicit selections. Students left unmarked are not counted as present or absent.
    const rows = Object.entries(attendanceRecord[registerKey] || {}).map(([studentId, status]) => ({ studentId, status }));
    if (!rows.length) {
      alert('Select at least one student status before saving. Unmarked students will remain unmarked.');
      return;
    }
    setSaving(true);
    try {
      await saveAttendanceRows(rows);
      alert(`Attendance for ${selectedDate.toDateString()} saved successfully!`);
      // Clear absence reasons after saving
      setAbsenceReasons(previous => ({ ...previous, [registerKey]: {} }));
    } catch (error) {
      console.error('Error saving attendance:', error);
      alert(error instanceof Error ? error.message : 'Failed to save attendance');
    } finally {
      setSaving(false);
    }
  };

  // One tap saves PRESENT for a single pupil right away (optimistic, with
  // rollback and an inline error if the save fails).
  const handleQuickPresent = async (studentId: string) => {
    if (isSchoolClosed || loadingAttendance || saving || markAllSaving || quickSaving[studentId]) return;
    if (attendanceRecord[registerKey]?.[studentId] === 'PRESENT') return;
    const previousStatus = attendanceRecord[registerKey]?.[studentId] || '';
    if (absenceReasons[registerKey]?.[studentId]) {
      setAbsenceReasons(previous => {
        const dayReasons = { ...(previous[registerKey] || {}) };
        delete dayReasons[studentId];
        return { ...previous, [registerKey]: dayReasons };
      });
    }
    setAttendanceRecord(prev => ({ ...prev, [registerKey]: { ...prev[registerKey], [studentId]: 'PRESENT' } }));
    setQuickSaving(prev => ({ ...prev, [studentId]: true }));
    setQuickError({ studentId, message: '' });
    try {
      await saveAttendanceRows([{ studentId, status: 'PRESENT' }]);
    } catch (error) {
      setAttendanceRecord(prev => {
        const day = { ...(prev[registerKey] || {}) };
        if (previousStatus) day[studentId] = previousStatus; else delete day[studentId];
        return { ...prev, [registerKey]: day };
      });
      const student = students.find(item => item.id === studentId);
      const name = student ? `${student.firstName} ${student.lastName}` : 'That pupil';
      setQuickError({ studentId, message: `${name} was not saved as Present. ${error instanceof Error ? error.message : 'Please tap Present again to retry.'}` });
    } finally {
      setQuickSaving(prev => ({ ...prev, [studentId]: false }));
    }
  };

  // One tap marks every still-unmarked pupil Present and saves them together.
  // Pupils already marked Absent or Late keep their marks.
  const handleMarkAllPresent = async () => {
    if (isSchoolClosed || loadingAttendance || saving || markAllSaving) return;
    const unmarked = students.filter(student => !attendanceRecord[registerKey]?.[student.id]);
    if (!unmarked.length) return;
    const rows = unmarked.map(student => ({ studentId: student.id, status: 'PRESENT' }));
    setMarkAllSaving(true);
    setQuickError({ studentId: null, message: '' });
    setAttendanceRecord(prev => ({
      ...prev,
      [registerKey]: { ...prev[registerKey], ...Object.fromEntries(rows.map(row => [row.studentId, 'PRESENT'])) }
    }));
    try {
      await saveAttendanceRows(rows);
    } catch (error) {
      setAttendanceRecord(prev => {
        const day = { ...(prev[registerKey] || {}) };
        for (const row of rows) delete day[row.studentId];
        return { ...prev, [registerKey]: day };
      });
      setQuickError({ studentId: null, message: `Class was not marked present. ${error instanceof Error ? error.message : 'Please try again.'}` });
    } finally {
      setMarkAllSaving(false);
    }
  };

  const getStatus = (studentId: string) => attendanceRecord[registerKey]?.[studentId] || '';
  const currentMarks = attendanceRecord[registerKey] || {};
  const presentCount = Object.values(currentMarks).filter(status => status === 'PRESENT').length;
  const absentCount = Object.values(currentMarks).filter(status => status === 'ABSENT').length;
  const lateCount = Object.values(currentMarks).filter(status => status === 'LATE').length;
  const unmarkedCount = students.filter(student => !currentMarks[student.id]).length;

  return (
    <div className="space-y-6 pb-32 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Attendance Tracker</h1>
          <p className="text-slate-500">Select a date from the calendar to mark class attendance.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* CALENDAR MODULE (LEFT SIDE) */}
        <div className="lg:col-span-1 space-y-6">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <label className="block text-sm font-bold text-slate-700 mb-2">Select Class</label>
            {loading ? (
              <div className="h-10 bg-slate-100 animate-pulse rounded-lg"></div>
            ) : (
              <select 
                value={selectedClass} 
                onChange={(e) => { setShowAbsenceModal(false); setSelectedClass(e.target.value); }}
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none font-medium"
              >
                {classes.length === 0 && <option value="">No classes available</option>}
                {classes.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            )}
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <div className="flex justify-between items-center mb-4">
              <h2 className="font-bold text-slate-900 text-lg">
                {currentMonth.toLocaleString('default', { month: 'long', year: 'numeric' })}
              </h2>
              <div className="flex gap-1">
                <button onClick={prevMonth} className="p-1.5 hover:bg-slate-100 rounded-md transition-colors"><ChevronLeft className="w-5 h-5 text-slate-600" /></button>
                <button onClick={nextMonth} className="p-1.5 hover:bg-slate-100 rounded-md transition-colors"><ChevronRight className="w-5 h-5 text-slate-600" /></button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center mb-2">
              {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(day => (
                <div key={day} className="text-xs font-bold text-slate-400 py-1">{day}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
              {blanks.map((_, i) => <div key={`blank-${i}`} className="p-2"></div>)}
              {days.map(day => {
                const isSelected = selectedDate.getDate() === day && selectedDate.getMonth() === currentMonth.getMonth() && selectedDate.getFullYear() === currentMonth.getFullYear();
                const isToday = new Date().getDate() === day && new Date().getMonth() === currentMonth.getMonth() && new Date().getFullYear() === currentMonth.getFullYear();
                
                return (
                  <button 
                    key={day}
                    onClick={() => { setShowAbsenceModal(false); setSelectedDate(new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day)); }}
                    className={`p-2 rounded-lg text-sm font-medium transition-all ${
                      isSelected ? 'bg-[#0033A0] text-white shadow-md' : 
                      isToday ? 'bg-blue-50 text-[#0033A0] border border-blue-200' : 
                      'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* REGISTER MODULE (RIGHT SIDE) */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col min-h-[500px]">
          {isSchoolClosed && <div role="status" className="m-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900">
            <p className="font-bold">School is closed — attendance is not recorded for this date.</p>
            <p className="mt-1 text-sm">{holidayEvent ? `${holidayEvent.title}${holidayEvent.description ? `: ${holidayEvent.description}` : ''}` : 'Weekends are not counted as school days.'} Term attendance totals exclude this date.</p>
          </div>}
          {attendanceLoadError && <p role="alert" className="m-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{attendanceLoadError}</p>}
          {quickError.message && <p role="alert" className="m-4 mb-0 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{quickError.message}</p>}
          {!isSchoolClosed && <p className="px-5 pt-3 text-xs text-slate-500">Tap <strong className="text-emerald-700">Present</strong> to save a pupil instantly, or use <strong>Mark all present</strong> for the whole class. Absent/Late marks are saved with Save Register. Pupils left unmarked are not counted.</p>}
          {!isSchoolClosed && students.length > 0 && (
            <p className="px-5 pt-2 text-xs font-bold text-slate-600" aria-live="polite">
              <span className="text-emerald-600">Present {presentCount}</span> · <span className="text-red-600">Absent {absentCount}</span> · <span className="text-amber-600">Late {lateCount}</span> · <span className="text-slate-400">Unmarked {unmarkedCount}</span>
            </p>
          )}
          <div className="p-5 border-b border-slate-200 flex justify-between items-center bg-slate-50/50 rounded-t-xl">
            <div>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <CalendarIcon className="w-5 h-5 text-[#0033A0]" /> Daily Register
              </h2>
              <p className="text-sm text-slate-500 font-medium mt-1">
                {selectedDate.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
              </p>
            </div>
            
            <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleMarkAllPresent}
              disabled={isSchoolClosed || loadingAttendance || saving || markAllSaving || students.length === 0 || unmarkedCount === 0}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-bold transition-colors ${isSchoolClosed || loadingAttendance || saving || markAllSaving || students.length === 0 || unmarkedCount === 0 ? 'bg-emerald-300 text-white cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'}`}
            >
              {markAllSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {markAllSaving ? 'Marking...' : 'Mark all present'}
            </button>
            <button 
              onClick={handleSaveAttendance}
              disabled={saving || loadingAttendance || isSchoolClosed || students.length === 0 || Object.keys(attendanceRecord[registerKey] || {}).length === 0}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-bold text-white transition-colors ${
                saving || loadingAttendance || isSchoolClosed || students.length === 0 || Object.keys(attendanceRecord[registerKey] || {}).length === 0 ? 'bg-blue-400 cursor-not-allowed' : 'bg-[#0033A0] hover:bg-[#002277]'
              }`}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {saving ? 'Saving...' : 'Save Register'}
            </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto custom-scrollbar p-0">
            {loadingStudents || loadingAttendance ? (
              <div className="h-full flex items-center justify-center min-h-[300px]">
                <Loader2 className="w-8 h-8 animate-spin text-[#0033A0]" />
              </div>
            ) : students.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center min-h-[300px] text-center p-6">
                <Users className="w-12 h-12 text-slate-300 mb-3" />
                <p className="font-bold text-slate-900 text-lg">No students found</p>
                <p className="text-sm text-slate-500 max-w-sm mt-1">There are no students assigned to this class yet. Assign them in the Students Directory.</p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-white shadow-sm z-10">
                  <tr className="border-b border-slate-200">
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Student Name</th>
                    <th className="px-6 py-4 text-xs font-bold text-emerald-600 uppercase tracking-wider text-center bg-emerald-50/50">Present</th>
                    <th className="px-6 py-4 text-xs font-bold text-red-600 uppercase tracking-wider text-center bg-red-50/50">Absent</th>
                    <th className="px-6 py-4 text-xs font-bold text-amber-600 uppercase tracking-wider text-center bg-amber-50/50">Late</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((student) => {
                    const status = getStatus(student.id);
                    const reason = absenceReasons[registerKey]?.[student.id];
                    return (
                      <tr key={student.id} className="hover:bg-slate-50 transition-colors">
                        <td className="px-6 py-4">
                          <p className="text-sm font-bold text-slate-900">{student.firstName} {student.lastName}</p>
                          <p className="text-xs text-slate-500">{student.id}</p>
                        </td>
                        <td className="px-6 py-4 text-center bg-emerald-50/10">
                          <button
                            type="button"
                            onClick={() => handleQuickPresent(student.id)}
                            disabled={isSchoolClosed || loadingAttendance || saving || markAllSaving || status === 'PRESENT' || !!quickSaving[student.id]}
                            aria-pressed={status === 'PRESENT'}
                            aria-label={`Mark ${student.firstName} ${student.lastName} present`}
                            title={status === 'PRESENT' ? 'Saved as present' : 'One tap saves as Present'}
                            className={`inline-flex h-10 min-w-28 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold shadow-sm transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${status === 'PRESENT' ? 'bg-emerald-600 text-white' : 'border-2 border-emerald-500 bg-white text-emerald-700 hover:bg-emerald-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60'}`}
                          >
                            {quickSaving[student.id] ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}
                            Present
                          </button>
                        </td>
                        <td className="px-6 py-4 text-center bg-red-50/10">
                          <input 
                            type="radio" 
                            name={`att-${student.id}`} 
                            checked={status === 'ABSENT'}
                            onChange={() => handleMarkAttendance(student.id, 'ABSENT')}
                            disabled={isSchoolClosed || loadingAttendance || saving}
                            className="w-5 h-5 text-red-600 focus:ring-red-500 cursor-pointer disabled:cursor-not-allowed" 
                          />
                        </td>
                        <td className="px-6 py-4 text-center bg-amber-50/10">
                          <input 
                            type="radio" 
                            name={`att-${student.id}`} 
                            checked={status === 'LATE'}
                            onChange={() => handleMarkAttendance(student.id, 'LATE')}
                            disabled={isSchoolClosed || loadingAttendance || saving}
                            className="w-5 h-5 text-amber-500 focus:ring-amber-500 cursor-pointer disabled:cursor-not-allowed" 
                          />
                        </td>
                        <td className="px-6 py-4">
                          {status === 'ABSENT' && reason ? (
                            <div className="text-xs">
                              <span className={`px-2 py-0.5 rounded-full font-bold ${
                                reason.isExcused ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
                              }`}>
                                {reason.isExcused ? 'Excused' : 'Unexcused'}
                              </span>
                              {reason.reason && (
                                <p className="text-slate-500 mt-1 truncate max-w-[150px]">{reason.reason}</p>
                              )}
                            </div>
                          ) : status === 'ABSENT' ? (
                            <span className="text-xs text-slate-400">Click to add reason</span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Absence Reason Modal */}
      {showAbsenceModal && currentAbsentStudent && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-[100] p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animation-fade-in">
            <div className="flex justify-between items-center p-6 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Absence Reason</h3>
                <p className="text-xs text-slate-500 mt-1">
                  {currentAbsentStudent.firstName} {currentAbsentStudent.lastName}
                </p>
              </div>
              <button onClick={() => setShowAbsenceModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Is this absence excused?</label>
                <div className="flex gap-4">
                  <button
                    onClick={() => setIsExcused(false)}
                    className={`flex-1 px-4 py-3 rounded-xl font-bold text-sm transition-all ${
                      !isExcused 
                        ? 'bg-red-500 text-white shadow-md' 
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    ❌ Unexcused
                  </button>
                  <button
                    onClick={() => setIsExcused(true)}
                    className={`flex-1 px-4 py-3 rounded-xl font-bold text-sm transition-all ${
                      isExcused 
                        ? 'bg-emerald-500 text-white shadow-md' 
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    ✅ Excused
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Reason (Optional)</label>
                <textarea
                  value={absenceReason}
                  onChange={(e) => setAbsenceReason(e.target.value)}
                  rows={3}
                  placeholder="e.g., Sick, Family emergency, Medical appointment..."
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-[#0033A0] resize-none"
                />
              </div>

              <div className="bg-blue-50 p-3 rounded-lg border border-blue-100">
                <p className="text-xs text-blue-800">
                  <strong>Note:</strong> Only <span className="font-bold text-red-600">unexcused absences</span> will result in demerit points. 
                  Excused absences will not affect the student&apos;s behavior score.
                </p>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => setShowAbsenceModal(false)}
                  className="flex-1 px-4 py-3 bg-slate-100 text-slate-700 rounded-xl font-bold hover:bg-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAbsenceSubmit}
                  className="flex-1 px-4 py-3 bg-[#0033A0] text-white rounded-xl font-bold hover:bg-[#002277] transition-colors"
                >
                  Save Reason
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
