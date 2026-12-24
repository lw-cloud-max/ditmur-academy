'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { GraduationCap, LayoutGrid, School, Search, Users, X, type LucideIcon } from 'lucide-react';

/**
 * Header quick search (⌘K / Ctrl+K).
 * Searches the signed-in user's own portal pages — filtered by exactly the
 * same role rules as the sidebar (finance and super-admin pages never leak)
 * — plus, for staff-side roles, live student/staff/class results from
 * /api/search. Students and parents only ever see their own pages.
 */

type PageEntry = {
  name: string; path: string; group: string;
  staff?: boolean; student?: boolean; parent?: boolean; accountant?: boolean;
  finance?: boolean; superAdmin?: boolean;
};
const ALL = { staff: true, student: true, parent: true, accountant: true };
const PAGES: PageEntry[] = [
  { name: 'Dashboard', path: '/dashboard', group: 'Overview', ...ALL },
  { name: 'Admissions', path: '/admissions', group: 'Admissions & People', staff: true },
  { name: 'Students', path: '/students', group: 'Admissions & People', staff: true },
  { name: 'My Children', path: '/students', group: 'Admissions & People', parent: true },
  { name: 'Parents', path: '/parents', group: 'Admissions & People', staff: true },
  { name: 'Staff', path: '/staff', group: 'Admissions & People', staff: true },
  { name: 'Classes', path: '/classes', group: 'School Operations', staff: true },
  { name: 'Timetable', path: '/timetable', group: 'School Operations', staff: true },
  { name: 'My Timetable', path: '/timetable', group: 'School Operations', student: true },
  { name: 'School Calendar', path: '/calendar', group: 'School Operations', staff: true, parent: true },
  { name: 'Attendance', path: '/school-attendance', group: 'School Operations', staff: true },
  { name: 'Configuration', path: '/configuration', group: 'School Operations', staff: true, superAdmin: true },
  { name: 'Question Bank', path: '/question-bank', group: 'Learning & Assessment', staff: true },
  { name: 'Exam Practice', path: '/exam-practice', group: 'Learning & Assessment', staff: true, student: true },
  { name: 'Internal Exams', path: '/internal-exams-new', group: 'Learning & Assessment', staff: true },
  { name: 'My Exams', path: '/my-exams', group: 'Learning & Assessment', student: true },
  { name: 'AI Tutor', path: '/ai-tutor', group: 'Learning & Assessment', student: true },
  { name: 'Broadsheet', path: '/broadsheet', group: 'Learning & Assessment', staff: true },
  { name: 'My Results', path: '/reportsheet/me', group: 'Learning & Assessment', student: true },
  { name: 'Assessment Format', path: '/assessment-format', group: 'Learning & Assessment', staff: true, superAdmin: true },
  { name: 'Entrance Exam', path: '/entrance-exam', group: 'Learning & Assessment', staff: true },
  { name: 'CBT Portal', path: '/cbt', group: 'Learning & Assessment', staff: true },
  { name: 'Lesson Notes', path: '/lesson-notes', group: 'Learning & Assessment', staff: true },
  { name: 'Behavior System', path: '/behavior', group: 'Student Life', staff: true },
  { name: 'Student Portfolios', path: '/portfolio', group: 'Student Life', staff: true },
  { name: 'My Portfolio', path: '/portfolio', group: 'Student Life', student: true },
  { name: 'Child Portfolio', path: '/portfolio', group: 'Student Life', parent: true },
  { name: 'Study Hub', path: '/study-hub', group: 'Student Life', staff: true, student: true },
  { name: 'Hall of Fame', path: '/hall-of-fame', group: 'Student Life', staff: true, student: true },
  { name: 'Daily Trivia', path: '/trivia', group: 'Student Life', staff: true, student: true },
  { name: 'Parent Chat', path: '/chat', group: 'Communication', staff: true },
  { name: 'Teacher Chat', path: '/chat', group: 'Communication', parent: true },
  { name: 'Messaging', path: '/messaging', group: 'Communication', staff: true },
  { name: 'Video Meetings', path: '/video-meetings', group: 'Communication', staff: true },
  { name: 'Join Meetings', path: '/video-meetings', group: 'Communication', student: true, parent: true },
  { name: 'SMS Notifications', path: '/sms-notifications', group: 'Communication', staff: true, superAdmin: true },
  { name: 'Email Center', path: '/email-center', group: 'Communication', staff: true, superAdmin: true },
  { name: 'Payments', path: '/payments', group: 'Finance', staff: true, accountant: true, finance: true },
  { name: 'Payments & Fees', path: '/payments', group: 'Finance', accountant: true, finance: true },
  { name: 'Fee Payments', path: '/payments', group: 'Finance', parent: true },
  { name: 'Change Password', path: '/change-password', group: 'Account & Support', ...ALL },
  { name: 'Help', path: '/help', group: 'Account & Support', staff: true, parent: true, accountant: true },
  { name: 'Support', path: '/help', group: 'Account & Support', parent: true }
];

type People = { students: { id: string; label: string; sub: string }[]; staff: { id: string; label: string; sub: string }[]; classes: { id: string; label: string; sub: string }[] };
const EMPTY_PEOPLE: People = { students: [], staff: [], classes: [] };
type ResultItem = { id: string; label: string; sub: string; href: string };
type Section = { title: string; icon: LucideIcon; items: ResultItem[] };

export default function QuickSearch({ role, userId, staffRole }: { role: string; userId: string; staffRole?: string }) {
  const router = useRouter();
  const uid = useId().replace(/:/g, '');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [people, setPeople] = useState<People>(EMPTY_PEOPLE);
  const desktopRef = useRef<HTMLInputElement>(null);
  const mobileRef = useRef<HTMLInputElement>(null);

  const isSuperAdmin = role === 'ADMIN' && userId === 'admin-1';
  const canSeeFinance = isSuperAdmin || role === 'ACCOUNTANT' || (role === 'STAFF' && staffRole === 'ACCOUNTANT_TEACHER');
  const canSearchPeople = ['ADMIN', 'STAFF', 'TEACHER'].includes(role);

  useEffect(() => {
    if (!canSearchPeople || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal, cache: 'no-store' })
        .then(res => res.ok ? res.json() : null)
        .then(result => { if (result?.success) setPeople(result.data); })
        .catch(() => { /* stale results stay; search stays usable for pages */ });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, canSearchPeople]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (window.innerWidth >= 768) desktopRef.current?.focus();
        else { setMobileOpen(true); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (mobileOpen) mobileRef.current?.focus();
  }, [mobileOpen]);

  const sections = useMemo<Section[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const visible = PAGES.filter(entry => {
      if (entry.superAdmin) return isSuperAdmin;
      if (entry.finance) return canSeeFinance || role === 'PARENT';
      if (role === 'STUDENT') return !!entry.student;
      if (role === 'PARENT') return !!entry.parent;
      if (role === 'ACCOUNTANT') return !!entry.accountant;
      return (role === 'ADMIN' || role === 'STAFF' || role === 'TEACHER') && !!entry.staff;
    });
    const pageItems = visible
      .filter(entry => `${entry.name} ${entry.group} ${entry.path}`.toLowerCase().includes(q))
      .map(entry => ({
        id: `page-${entry.path}-${entry.name}`,
        label: entry.name, sub: entry.group,
        href: entry.path === '/reportsheet/me' && userId ? `/reportsheet/${encodeURIComponent(userId)}` : entry.path
      }))
      .filter((item, index, items) => items.findIndex(other => other.href === item.href) === index)
      .slice(0, 6);
    const found = q.length >= 2 ? people : EMPTY_PEOPLE;
    const list: Section[] = [];
    if (pageItems.length) list.push({ title: 'Pages', icon: LayoutGrid, items: pageItems });
    if (found.students.length) list.push({ title: 'Students', icon: Users, items: found.students.map(s => ({ id: `student-${s.id}`, label: s.label, sub: s.sub, href: `/students/${encodeURIComponent(s.id)}` })) });
    if (found.staff.length) list.push({ title: 'Staff', icon: GraduationCap, items: found.staff.map(s => ({ id: `staff-${s.id}`, label: s.label, sub: s.sub, href: '/staff' })) });
    if (found.classes.length) list.push({ title: 'Classes', icon: School, items: found.classes.map(c => ({ id: `class-${c.id}`, label: c.label, sub: c.sub, href: '/classes' })) });
    return list;
  }, [query, people, role, userId, isSuperAdmin, canSeeFinance]);

  const flat = useMemo(() => sections.flatMap(section => section.items), [sections]);
  const showResults = (open || mobileOpen) && query.trim().length >= 1;

  const navigate = (href: string) => {
    setOpen(false);
    setMobileOpen(false);
    setQuery('');
    router.push(href);
  };

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!flat.length) return;
      setActiveIndex(index => event.key === 'ArrowDown'
        ? (index + 1) % flat.length
        : (index - 1 + flat.length) % flat.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = flat[Math.min(activeIndex, flat.length - 1)];
      if (item) navigate(item.href);
    } else if (event.key === 'Escape') {
      setOpen(false);
      setMobileOpen(false);
      event.currentTarget.blur();
    }
  };

  const renderResults = (variant: 'desktop' | 'mobile') => {
    const listId = `${variant}-quick-search-${uid}`;
    let running = -1;
    return (
      <div id={listId} role="listbox" aria-label="Search results"
        className="absolute inset-x-0 top-full z-50 mt-2 max-h-[60vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-pop">
        {flat.length === 0 ? (
          <p className="px-3 py-4 text-sm font-medium text-slate-500">
            No results for “{query.trim()}”. Try a page name{canSearchPeople ? ', a student, staff member or class' : ''}.
          </p>
        ) : sections.map(section => (
          <div key={section.title} className="py-1">
            <p className="flex items-center gap-1.5 px-2.5 pb-1 pt-1.5 text-[10px] font-black uppercase tracking-widest text-slate-400">
              <section.icon className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" /> {section.title}
            </p>
            {section.items.map(item => {
              running += 1;
              const index = running;
              const active = index === activeIndex;
              return (
                <button key={item.id} type="button" role="option" id={`${listId}-opt-${index}`} aria-selected={active}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={event => { event.preventDefault(); navigate(item.href); }}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left ${active ? 'bg-brand-50' : ''}`}>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-slate-800">{item.label}</span>
                    <span className="block truncate text-xs font-medium text-slate-400">{item.sub}</span>
                  </span>
                  {active && <span aria-hidden="true" className="h-4 w-1 shrink-0 rounded-full bg-gold-400" />}
                </button>
              );
            })}
          </div>
        ))}
        <p className="border-t border-slate-100 px-2.5 pb-1 pt-2 text-[10px] font-semibold text-slate-400">↑↓ to move · ↵ to open · esc to close</p>
      </div>
    );
  };

  const renderInput = (variant: 'desktop' | 'mobile') => (
    <div className="relative w-full">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={variant === 'desktop' ? desktopRef : mobileRef}
        type="search" value={query} role="combobox" aria-expanded={showResults}
        aria-controls={`${variant}-quick-search-${uid}`}
        aria-activedescendant={showResults && flat[activeIndex] ? `${variant}-quick-search-${uid}-opt-${activeIndex}` : undefined}
        aria-label="Quick search"
        placeholder={variant === 'desktop' ? 'Search pages, students, classes…' : 'Search pages, people…'}
        onChange={event => { setQuery(event.target.value); setActiveIndex(0); }}
        onFocus={() => { if (variant === 'desktop') setOpen(true); else setMobileOpen(true); }}
        onKeyDown={onInputKeyDown}
        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-12 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:border-brand-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 [&::-webkit-search-cancel-button]:hidden"
      />
      {variant === 'desktop'
        ? <kbd aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-black text-slate-400">⌘K</kbd>
        : <button type="button" aria-label="Close search" onClick={() => { setMobileOpen(false); setQuery(''); }}
            className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>}
    </div>
  );

  return (
    <>
      <div className="relative mx-2 hidden w-full max-w-md flex-1 md:block" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false); }}>
        {renderInput('desktop')}
        {showResults && renderResults('desktop')}
      </div>
      <button type="button" aria-label="Open quick search" onClick={() => setMobileOpen(true)}
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm transition-colors hover:border-brand-200 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 md:hidden">
        <Search className="h-4.5 w-4.5" aria-hidden="true" />
      </button>
      {mobileOpen && (
        <div className="fixed inset-x-4 top-[4.25rem] z-50 md:hidden" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setMobileOpen(false); }}>
          <div className="relative">
            {renderInput('mobile')}
            {showResults && renderResults('mobile')}
          </div>
        </div>
      )}
    </>
  );
}
