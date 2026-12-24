'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Sparkles, type LucideIcon } from 'lucide-react';

export type MenuItem = { name: string; path: string; icon: LucideIcon; isNew?: boolean; isFun?: boolean };
export const GROUPS = [
  'Overview', 'Admissions & People', 'School Operations', 'Learning & Assessment',
  'Student Life', 'Communication', 'Finance', 'Account & Support'
] as const;
type Group = typeof GROUPS[number];
const PATH_GROUP: Record<string, Group> = {
  '/dashboard': 'Overview',
  '/admissions': 'Admissions & People', '/students': 'Admissions & People',
  '/parents': 'Admissions & People', '/staff': 'Admissions & People',
  '/classes': 'School Operations', '/timetable': 'School Operations',
  '/calendar': 'School Operations', '/school-attendance': 'School Operations',
  '/configuration': 'School Operations',
  '/question-bank': 'Learning & Assessment', '/exam-practice': 'Learning & Assessment',
  '/internal-exams-new': 'Learning & Assessment', '/broadsheet': 'Learning & Assessment',
  '/assessment-format': 'Learning & Assessment', '/entrance-exam': 'Learning & Assessment',
  '/cbt': 'Learning & Assessment', '/my-exams': 'Learning & Assessment',
  '/ai-tutor': 'Learning & Assessment', '/lesson-notes': 'Learning & Assessment',
  '/behavior': 'Student Life', '/portfolio': 'Student Life', '/study-hub': 'Student Life',
  '/hall-of-fame': 'Student Life', '/trivia': 'Student Life',
  '/chat': 'Communication', '/messaging': 'Communication',
  '/sms-notifications': 'Communication', '/email-center': 'Communication', '/video-meetings': 'Communication',
  '/payments': 'Finance',
  '/change-password': 'Account & Support', '/help': 'Account & Support'
};
export const isCurrentPath = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(`${path}/`) ||
  (path === '/broadsheet' && pathname.startsWith('/reportsheet/')) ||
  (path === '/parents' && pathname.startsWith('/parent-reconciliation'));
export function groupForPath(path: string): Group {
  if (path.startsWith('/reportsheet')) return 'Learning & Assessment';
  return PATH_GROUP[path] || 'Account & Support';
}

export default function GroupedMenu({ items, pathname, onNavigate, idPrefix }: {
  items: MenuItem[]; pathname: string; onNavigate?: () => void; idPrefix: string;
}) {
  const uid = useId().replace(/:/g, '');
  const currentItem = items.find(item => isCurrentPath(pathname, item.path));
  // The component is keyed by pathname by its callers, so a route change
  // remounts it with the new route's group expanded; users may still collapse it.
  const [expanded, setExpanded] = useState<Group[]>([currentItem ? groupForPath(currentItem.path) : 'Overview']);
  return <nav aria-label="Portal navigation" className="space-y-1 px-3 pb-6">
    {GROUPS.map(group => {
      const links = items.filter(item => groupForPath(item.path) === group);
      if (!links.length) return null;
      const open = expanded.includes(group);
      const current = links.some(item => isCurrentPath(pathname, item.path));
      const regionId = `${idPrefix}-${uid}-${GROUPS.indexOf(group)}`;
      return <section key={group}>
        <h2>
          <button type="button" aria-expanded={open} aria-controls={regionId}
            onClick={() => setExpanded(previous => open ? previous.filter(item => item !== group) : [...previous, group])}
            className={`flex w-full min-h-9 items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[10px] font-black uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${current ? 'text-brand-700' : 'text-slate-400 hover:text-slate-600'}`}>
            <span className="flex min-w-0 items-center gap-1.5">
              {group === 'Student Life' && <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-gold-500" />}
              <span>{group}</span>
            </span>
            <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </h2>
        <div id={regionId} hidden={!open} className="mt-0.5 space-y-0.5">
          {links.map((item, index) => {
            const active = isCurrentPath(pathname, item.path);
            const Icon = item.icon;
            return <Link key={`${item.path}-${item.name}-${index}`} href={item.path} onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${active ? 'bg-brand-50 text-brand-700 shadow-[inset_0_0_0_1px_var(--color-brand-100)]' : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'}`}>
              {active && <span aria-hidden="true" className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full bg-gold-400" />}
              <Icon aria-hidden="true" className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-brand-600' : item.isFun ? 'text-gold-500' : 'text-slate-400'}`} />
              <span className="min-w-0 flex-1 break-words">{item.name}</span>
              {item.isFun && <Sparkles aria-label="Student Life" className="h-3.5 w-3.5 shrink-0 text-gold-500" />}
              {item.isNew && <span className="shrink-0 rounded-full bg-brand-600 px-2 py-0.5 text-[9px] font-black tracking-wider text-white">NEW</span>}
            </Link>;
          })}
        </div>
      </section>;
    })}
  </nav>;
}
