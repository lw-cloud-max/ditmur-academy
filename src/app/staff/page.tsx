"use client";

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import TemporaryPasswordNotice, { type IssuedCredential } from '@/components/TemporaryPasswordNotice';
import { Search, Plus, MoreVertical, GraduationCap, Loader2, Mail, Trash2 } from 'lucide-react';

type StaffClassSummary = { id: string; name: string };
type StaffMember = {
  id: string;
  firstName: string;
  lastName: string;
  role: string;
  email?: string | null;
  phone?: string | null;
  classes?: StaffClassSummary[];
  classAssignments?: { class: StaffClassSummary }[];
};

export default function StaffPage() {
  const { data: session } = useSession();
  const isSuperAdmin = session?.user?.role === 'ADMIN' && session?.user?.id === 'admin-1';
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [issuedCredential, setIssuedCredential] = useState<IssuedCredential | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    role: 'TEACHER'
  });

  const fetchStaff = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/staff');
      const data = await res.json();
      if (res.ok && data.success) setStaff(data.data);
      else setError(data.error || 'Could not load staff');
    } catch {
      console.error("Failed to fetch staff");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/staff')
      .then(async response => ({ response, data: await response.json() }))
      .then(({ response, data }) => {
        if (cancelled) return;
        if (response.ok && data.success) setStaff(data.data);
        else setError(data.error || 'Could not load staff');
      })
      .catch(() => {
        if (!cancelled) console.error('Failed to fetch staff');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true); setError(''); setMessage('');
    
    try {
      const res = await fetch('/api/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
      
      const data = await res.json();
      if (res.ok && data.success) {
        setIsModalOpen(false);
        setFormData({ firstName: '', lastName: '', email: '', phone: '', role: 'TEACHER' });
        setMessage(`Added ${data.data.firstName} ${data.data.lastName} (${data.data.id}). Give them the temporary password privately.`);
        setIssuedCredential({ kind: 'STAFF', id: data.data.id, temporaryPassword: data.data.temporaryPassword });
        fetchStaff();
      } else {
        setError(data.error || 'Failed to create staff member');
      }
    } catch {
      setError('Failed to create staff member. Please check your connection.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetLogin = async (id: string) => {
    setError(''); setIssuedCredential(null);
    try {
      const res = await fetch('/api/credentials/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'STAFF', id }) });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not reset login');
      setIssuedCredential(data.data);
      setMessage('Login reset. The previous password is no longer usable.');
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not reset login'); }
    setActiveDropdown(null);
  };

  const handleToggleTeaching = async (id: string, enabled: boolean) => {
    setActiveDropdown(null); setError('');
    if (!confirm(`${enabled ? 'Grant' : 'Remove'} teacher access for this accountant? Their current session will be signed out.`)) return;
    try {
      const res = await fetch('/api/staff', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, teachingEnabled: enabled })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not update role');
      setStaff(previous => previous.map(person => person.id === id ? { ...person, role: data.data.role } : person));
      setMessage('Role changed. Ask the accountant to sign out and sign in again. Their password is unchanged.');
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not update role'); }
  };

  const handleDeleteStaff = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to remove ${name} from the staff directory?`)) return;
    
    try {
      const res = await fetch(`/api/staff?id=${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setStaff(staff.filter(s => s.id !== id));
        setMessage('Staff record deactivated. Historic records were preserved.');
      } else {
        setError(data.error || 'Could not remove staff');
      }
    } catch {
      setError('Could not remove staff');
    }
  };

  const shownStaff = staff.filter(s =>
    (!roleFilter || s.role === roleFilter) &&
    (`${s.firstName} ${s.lastName} ${s.id}`.toLowerCase().includes(search.toLowerCase()))
  );
  return (
    <div className="space-y-6 pb-32">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Staff Directory</h1>
          <p className="text-slate-500">Manage teachers, administrators, accountants and support staff. New logins receive a temporary password.</p>
        </div>
        {isSuperAdmin && <button 
          onClick={() => setIsModalOpen(true)}
          className="flex items-center gap-2 bg-emerald-600 text-white px-4 py-2 rounded-lg hover:bg-emerald-700 transition-colors text-sm font-medium"
        >
          <Plus className="w-4 h-4" /> Add Staff Member
        </button>}
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">{message}</div>}
      <TemporaryPasswordNotice credential={issuedCredential} onClose={() => setIssuedCredential(null)} />
      <div className="flex flex-col sm:flex-row gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input 
            type="text" 
            placeholder="Search staff by name or ID..."
            value={search} onChange={e => setSearch(e.target.value)} 
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition-all"
          />
        </div>
        <select value={roleFilter} onChange={e => setRoleFilter(e.target.value)} className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none">
          <option value="">All Roles</option>
          <option value="TEACHER">Teachers</option>
          <option value="ADMIN">Administrators</option>
          <option value="ACCOUNTANT">Accountants (finance only)</option>
          <option value="ACCOUNTANT_TEACHER">Accountant + Teacher</option>
          <option value="SUPPORT">Support staff</option>
        </select>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-12 flex justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
        </div>
      ) : shownStaff.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-12 text-center">
          <div className="w-16 h-16 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mx-auto mb-4">
            <GraduationCap className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 mb-1">No staff found</h3>
          <p className="text-slate-500 text-sm mb-4">Add your first teacher or administrator to the system.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-[850px] w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600">Staff ID</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600">Name</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600">Role</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600">Contact</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600">Form Classes</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {shownStaff.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-6 py-4 text-sm font-bold text-emerald-600">{s.id}</td>
                    <td className="px-6 py-4 font-bold text-slate-900">{s.firstName} {s.lastName}</td>
                    <td className="px-6 py-4 text-sm">
                      <span className={`inline-flex px-2 py-1 rounded text-xs font-bold ${
                        s.role === 'ADMIN' ? 'bg-purple-100 text-purple-700' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {s.role === 'ACCOUNTANT_TEACHER' ? 'Accountant + Teacher' : s.role}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <p className="text-sm text-slate-900">{s.email}</p>
                      <p className="text-xs text-slate-500">{s.phone}</p>
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-500 font-medium">
                      {(() => {
                        const assignedClasses = new Map<string, string>();
                        for (const assignment of s.classAssignments || []) assignedClasses.set(assignment.class.id, assignment.class.name);
                        for (const schoolClass of s.classes || []) assignedClasses.set(schoolClass.id, schoolClass.name);
                        return assignedClasses.size ? Array.from(assignedClasses.values()).join(', ') : 'None';
                      })()}
                    </td>
                    <td className="px-6 py-4 text-right relative">
                      {isSuperAdmin && <button 
                        onClick={() => setActiveDropdown(activeDropdown === s.id ? null : s.id)}
                        className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                      >
                        <MoreVertical className="w-5 h-5" />
                      </button>}

                      {isSuperAdmin && activeDropdown === s.id && (
                        <>
                          <div className="fixed inset-0 z-40" onClick={() => setActiveDropdown(null)}></div>
                          <div className="absolute right-8 top-12 w-48 bg-white rounded-xl shadow-xl border border-slate-200 z-50 py-2 text-left animate-in fade-in slide-in-from-top-2">
                            {s.email && <a href={`mailto:${s.email}`} className="w-full px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2">
                              <Mail className="w-4 h-4 text-slate-400" /> Send Email
                            </a>}
                            <button type="button" onClick={() => handleResetLogin(s.id)} className="w-full px-4 py-2 text-sm text-blue-700 hover:bg-blue-50 text-left">Reset Login Password</button>
                            {(s.role === 'ACCOUNTANT' || s.role === 'ACCOUNTANT_TEACHER') && (
                              <button type="button" onClick={() => handleToggleTeaching(s.id, s.role === 'ACCOUNTANT')}
                                className="w-full px-4 py-2 text-sm text-blue-700 hover:bg-blue-50 text-left">
                                {s.role === 'ACCOUNTANT' ? 'Grant Teacher Access' : 'Remove Teacher Access'}
                              </button>
                            )}
                            <div className="h-px bg-slate-100 my-1"></div>
                            <button 
                              onClick={() => { handleDeleteStaff(s.id, `${s.firstName} ${s.lastName}`); setActiveDropdown(null); }}
                              className="w-full px-4 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2 font-medium"
                            >
                              <Trash2 className="w-4 h-4 text-red-500" /> Remove Staff
                            </button>
                          </div>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREATE MODAL */}
      {isSuperAdmin && isModalOpen && (
        <div className="fixed inset-0 bg-[#0A192F]/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-6 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">Add Staff Member</h3>
            </div>
            <form onSubmit={handleCreateStaff} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">First Name</label>
                  <input type="text" required value={formData.firstName} onChange={e => setFormData({...formData, firstName: e.target.value})} className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Last Name</label>
                  <input type="text" required value={formData.lastName} onChange={e => setFormData({...formData, lastName: e.target.value})} className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Email Address</label>
                <input type="email" required value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Phone Number</label>
                <input type="text" required value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">System Role</label>
                <select value={formData.role} onChange={e => setFormData({...formData, role: e.target.value})} className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none">
                  <option value="TEACHER">Teacher</option>
                  <option value="ADMIN">Administrator</option>
                  <option value="ACCOUNTANT">Accountant (finance only)</option>
                  <option value="ACCOUNTANT_TEACHER">Accountant + Teacher</option>
                  <option value="SUPPORT">Support staff</option>
                </select>
              </div>
              <p className="text-xs text-slate-500">A one-time temporary password is shown after saving. The staff member must change it at first login.</p>
              <div className="pt-4 flex gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium text-sm transition-colors">Cancel</button>
                <button type="submit" disabled={isSubmitting} className="flex-1 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium text-sm transition-colors flex justify-center items-center gap-2">
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save Staff'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
