'use client';

import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { groupForPath } from './GroupedMenu';

/** Breadcrumb: Portal / <current group>. Pure navigation aid, no data. */
export default function HeaderCrumbs() {
  const pathname = usePathname();
  const group = groupForPath(pathname || '/dashboard');
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm font-bold sm:flex">
      <span className="text-slate-400">Portal</span>
      <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-slate-300" />
      <span className="truncate text-slate-800">{group}</span>
    </nav>
  );
}
