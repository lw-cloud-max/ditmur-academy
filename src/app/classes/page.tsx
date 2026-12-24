"use client";

import { useCallback, useState, useEffect } from 'react';
import { Search, Filter, MoreVertical, Eye, UserPlus, School, Loader2, Users } from 'lucide-react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';

type Teacher = { id: string; firstName: string; lastName: string; role: string; status?: string };
type ClassAssignment = { staffId: string; staff: Teacher };
type SchoolClass = {
  id: string; name: string; level: string; teacherId?: string | null; teacher?: Teacher | null;
  teacherIds?: string[]; teachers?: Teacher[]; teacherAssignments?: ClassAssignment[];
  _count?: { students: number };
};

export default function ClassesPage() {
  const { data: session } = useSession();
  const isSuperAdmin = session?.user?.role === 'ADMIN' && session?.user?.id === 'admin-1';
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [staff, setStaff] = useState<Teacher[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [classToAssign, setClassToAssign] = useState<string | null>(null);
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);
  const [assigning, setAssigning] = useState(false);

  const fetchData = useCallback(async () => {
    const [classRes, staffRes] = await Promise.all([
      fetch('/api/classes?includeTeacher=1', { cache: 'no-store' }),
      fetch('/api/staff', { cache: 'no-store' })
    ]);
    const [classData, staffData] = await Promise.all([classRes.json(), staffRes.json()]);
    if (!classData.success) throw new Error(classData.error || 'Could not load classes');
    if (!staffData.success) throw new Error(staffData.error || 'Could not load teachers');
    const teachers = staffData.data.filter((member: Teacher) => member.role === 'TEACHER' || member.role === 'ACCOUNTANT_TEACHER');
    return { classes: classData.data as SchoolClass[], staff: teachers as Teacher[] };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchData()
      .then(data => {
        if (!cancelled) {
          setClasses(data.classes);
          setStaff(data.staff);
        }
      })
      .catch(() => {
        if (!cancelled) console.error('Failed to fetch class and teacher data');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [fetchData]);

  const assignedTeachers = (schoolClass: SchoolClass): Teacher[] => {
    if (Array.isArray(schoolClass.teachers) && schoolClass.teachers.length) return schoolClass.teachers.filter(Boolean);
    if (Array.isArray(schoolClass.teacherAssignments) && schoolClass.teacherAssignments.length) return schoolClass.teacherAssignments.map(assignment => assignment.staff).filter(Boolean);
    return schoolClass.teacher ? [schoolClass.teacher] : [];
  };

  const openAssignModal = (classId: string) => {
    const schoolClass = classes.find(item => item.id === classId);
    const currentIds = schoolClass?.teacherIds?.length ? schoolClass.teacherIds :
      schoolClass?.teacherAssignments?.length ? schoolClass.teacherAssignments.map(assignment => assignment.staffId) :
      (schoolClass?.teacherId ? [schoolClass.teacherId] : []);
    setClassToAssign(classId);
    setSelectedTeacherIds([...new Set(currentIds)]);
    setIsAssignModalOpen(true);
    setActiveDropdown(null);
  };

  const toggleTeacher = (staffId: string) => {
    setSelectedTeacherIds(previous => previous.includes(staffId)
      ? previous.filter(id => id !== staffId)
      : [...previous, staffId]);
  };

  const handleAssignTeacher = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!classToAssign || assigning) return;

    setAssigning(true);
    try {
      const response = await fetch('/api/classes/assign-teacher', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId: classToAssign, teacherIds: selectedTeacherIds })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not save class teachers');
      setIsAssignModalOpen(false);
      setLoading(true);
      try {
        const refreshed = await fetchData();
        setClasses(refreshed.classes);
        setStaff(refreshed.staff);
      } catch {
        console.error('Class teachers were saved, but the list could not be refreshed');
      } finally {
        setLoading(false);
      }
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Failed to save class teachers');
    } finally {
      setAssigning(false);
    }
  };

  const filteredClasses = classes.filter(schoolClass => {
    const teacherNames = assignedTeachers(schoolClass).map(teacher => `${teacher.firstName} ${teacher.lastName}`).join(' ');
    const query = searchQuery.toLowerCase();
    return !query || schoolClass.name.toLowerCase().includes(query) || schoolClass.level.toLowerCase().includes(query) || teacherNames.toLowerCase().includes(query);
  });
  const modalClass = classes.find(item => item.id === classToAssign);
  const inactiveAssignedTeachers = modalClass
    ? assignedTeachers(modalClass).filter(teacher => !staff.some(activeTeacher => activeTeacher.id === teacher.id))
    : [];

  return (
    <div className="space-y-6 pb-32">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Classes</h1>
          <p className="text-slate-500">Browse school classes and their class teachers.</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search classes by name, level, or teacher..."
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition-all"
          />
        </div>
        <div className="text-sm text-slate-500 flex items-center gap-2">
          <Filter className="w-4 h-4" />
          {filteredClasses.length} of {classes.length} classes
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-visible">
        {loading ? (
          <div className="p-12 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-[#0033A0]" /></div>
        ) : filteredClasses.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <School className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <p className="font-medium">No classes found</p>
            <p className="text-sm mt-1">{searchQuery ? 'Try adjusting your search' : 'No classes available'}</p>
          </div>
        ) : (
          <div className="overflow-visible">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600">Class Name</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600">Academic Level</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600">Class Teachers</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600">Students</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredClasses.map(schoolClass => {
                  const teachers = assignedTeachers(schoolClass);
                  return (
                    <tr key={schoolClass.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-6 py-4 font-bold text-slate-900">{schoolClass.name}</td>
                      <td className="px-6 py-4 text-sm text-slate-700">{schoolClass.level}</td>
                      <td className="px-6 py-4 text-sm">
                        {teachers.length ? <div className="flex flex-wrap gap-1.5">{teachers.map(teacher => (
                          <span key={teacher.id} className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-slate-800">
                            {teacher.firstName} {teacher.lastName}
                          </span>
                        ))}</div> : <span className="text-slate-400 italic">Unassigned</span>}
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-[#0033A0]">
                          <Users className="w-3 h-3" /> {schoolClass._count?.students || 0}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right relative">
                        <button
                          onClick={() => setActiveDropdown(activeDropdown === schoolClass.id ? null : schoolClass.id)}
                          className="p-2 text-slate-400 hover:text-[#0033A0] hover:bg-blue-50 rounded-lg transition-colors"
                          aria-label={`Actions for ${schoolClass.name}`}
                        >
                          <MoreVertical className="w-5 h-5" />
                        </button>

                        {activeDropdown === schoolClass.id && (
                          <>
                            <div className="fixed inset-0 z-40" onClick={() => setActiveDropdown(null)}></div>
                            <div className="absolute right-8 top-12 w-52 bg-white rounded-xl shadow-xl border border-slate-200 z-50 py-2 text-left animate-in fade-in slide-in-from-top-2">
                              <Link href={`/classes/${schoolClass.id}`} className="w-full px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition-colors">
                                <Eye className="w-4 h-4 text-slate-400" /> View Class
                              </Link>
                              <div className="h-px bg-slate-100 my-1"></div>
                              {isSuperAdmin && <button onClick={() => openAssignModal(schoolClass.id)} className="w-full px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition-colors">
                                <UserPlus className="w-4 h-4 text-slate-400" /> Manage Class Teachers
                              </button>}
                            </div>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isSuperAdmin && isAssignModalOpen && (
        <div className="fixed inset-0 bg-[#0A192F]/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden">
            <div className="p-6 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">Manage Class Teachers</h3>
              <p className="text-sm text-slate-500 mt-1">Every assigned teacher has the same class-teacher permissions. Select all teachers who should share access to {modalClass?.name || 'this class'}.</p>
            </div>
            <form onSubmit={handleAssignTeacher} className="p-6 space-y-4">
              <fieldset className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
                <legend className="px-1 text-sm font-semibold text-slate-700">Active teachers</legend>
                {staff.length ? staff.map(member => <label key={member.id} className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-slate-50">
                  <input type="checkbox" checked={selectedTeacherIds.includes(member.id)} onChange={() => toggleTeacher(member.id)} className="mt-1" />
                  <span className="text-sm text-slate-800">{member.firstName} {member.lastName}<span className="block text-xs text-slate-500">{member.role === 'ACCOUNTANT_TEACHER' ? 'Accountant + Teacher' : 'Teacher'}</span></span>
                </label>) : <p className="p-2 text-sm text-slate-500">No active teachers are available.</p>}
                {inactiveAssignedTeachers.length > 0 && <div className="mt-3 border-t pt-3">
                  <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-amber-800">Existing assignment not currently an active teacher</p>
                  {inactiveAssignedTeachers.map(member => <label key={member.id} className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-amber-50">
                    <input type="checkbox" checked={selectedTeacherIds.includes(member.id)} onChange={() => toggleTeacher(member.id)} className="mt-1" />
                    <span className="text-sm text-slate-800">{member.firstName} {member.lastName}<span className="block text-xs text-amber-700">Keep this existing assignment or uncheck it to remove.</span></span>
                  </label>)}
                </div>}
              </fieldset>
              <p className="text-xs text-slate-500">Uncheck every name to leave the class unassigned. Removing an assignment does not delete staff or class records.</p>
              <div className="pt-2 flex gap-3">
                <button type="button" onClick={() => setIsAssignModalOpen(false)} className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium text-sm transition-colors">Cancel</button>
                <button type="submit" disabled={assigning} className="flex-1 px-4 py-2 bg-[#0033A0] hover:bg-[#002277] text-white rounded-lg font-medium text-sm transition-colors flex justify-center items-center gap-2">
                  {assigning ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save Class Teachers'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
