import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * Ditmur portal design primitives — one visual language for every page.
 * Pure presentation: no data fetching, no state, safe on server and client.
 */

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-card border border-slate-200/80 bg-white shadow-card ${className}`}>
      {children}
    </section>
  );
}

export function CardHead({ icon: Icon, title, sub, action }: {
  icon?: LucideIcon; title: string; sub?: string; action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
      <div className="flex min-w-0 items-start gap-3">
        {Icon && <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Icon className="h-4.5 w-4.5" aria-hidden="true" /></span>}
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold text-slate-900">{title}</h2>
          {sub && <p className="mt-0.5 truncate text-xs font-medium text-slate-500">{sub}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

const TONES: Record<string, string> = {
  blue: 'bg-brand-50 text-brand-600',
  green: 'bg-emerald-50 text-emerald-600',
  amber: 'bg-amber-50 text-amber-600',
  rose: 'bg-rose-50 text-rose-600',
  navy: 'bg-brand-800 text-gold-400'
};

export function StatCard({ label, value, sub, icon: Icon, tone = 'blue', spark }: {
  label: string; value: ReactNode; sub?: string; icon: LucideIcon; tone?: keyof typeof TONES | string; spark?: (number | null)[];
}) {
  return (
    <Card className="relative overflow-hidden p-4 transition-transform duration-200 hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TONES[tone] ?? TONES.blue}`}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <Sparkline points={spark ?? []} className="h-8 w-20 text-brand-300" />
      </div>
      <p className="mt-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-1 text-[1.7rem] font-black leading-tight tracking-tight text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-xs font-semibold text-slate-400">{sub}</p>}
    </Card>
  );
}

/**
 * Tiny inline SVG trend line. Normalises any numeric series to a 100×32 box.
 * Null/unmarked points are dropped; with fewer than two real points there
 * is nothing honest to draw, so it renders nothing (no fake flat line).
 */
export function Sparkline({ points, className = '' }: { points: (number | null)[]; className?: string }) {
  const values = points.filter((point): point is number => typeof point === 'number' && Number.isFinite(point));
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = 100 / (values.length - 1);
  const coords = values.map((value, index) => `${(index * step).toFixed(1)},${(28 - ((value - min) / span) * 24).toFixed(1)}`);
  return (
    <svg viewBox="0 0 100 32" className={className} aria-hidden="true" preserveAspectRatio="none">
      <polyline points={coords.join(' ')} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Seven labelled vertical bars (0–100%), for the attendance week. */
export function WeekBars({ days }: { days: { label: string; rate: number | null }[] }) {
  return (
    <div className="flex h-36 items-end gap-2 sm:gap-3" role="img" aria-label="Attendance rate for the last seven days">
      {days.map(day => (
        <div key={day.label} className="flex flex-1 flex-col items-center gap-2">
          <span className="text-[10px] font-bold text-slate-400">{day.rate === null ? '—' : `${Math.round(day.rate)}%`}</span>
          <div className="flex h-full w-full items-end rounded-lg bg-slate-100/80">
            <div
              className={`w-full rounded-lg ${day.rate === null ? 'bg-slate-200' : day.rate >= 90 ? 'bg-brand-500' : day.rate >= 75 ? 'bg-brand-300' : 'bg-amber-400'}`}
              style={{ height: `${Math.max(day.rate ?? 0, 4)}%` }}
            />
          </div>
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{day.label}</span>
        </div>
      ))}
    </div>
  );
}

export function PageHead({ eyebrow, title, sub, right }: { eyebrow?: string; title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-brand-600"><span aria-hidden="true" className="h-3 w-1 rounded-full bg-gold-400" />{eyebrow}</p>}
        <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
        {sub && <p className="mt-1 text-sm font-medium text-slate-500">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: string }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-600',
    blue: 'bg-brand-50 text-brand-700',
    green: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
    gold: 'bg-gold-400/20 text-gold-500'
  };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${tones[tone] ?? tones.slate}`}>{children}</span>;
}

export function EmptyNote({ icon: Icon, title, sub }: { icon: LucideIcon; title: string; sub?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><Icon className="h-6 w-6" aria-hidden="true" /></span>
      <p className="text-sm font-bold text-slate-700">{title}</p>
      {sub && <p className="text-xs font-medium text-slate-400">{sub}</p>}
    </div>
  );
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <Card className="space-y-3 p-5">
      <div className="skeleton h-4 w-1/3" />
      {Array.from({ length: lines }).map((_, index) => <div key={index} className="skeleton h-3 w-full" />)}
    </Card>
  );
}
