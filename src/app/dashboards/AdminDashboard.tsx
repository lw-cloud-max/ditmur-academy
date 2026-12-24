"use client";

import { useState, useEffect } from 'react';
import { Users, GraduationCap, School, CreditCard, ClipboardCheck, CalendarDays,
  Activity, UserPlus, Send, MonitorPlay, ArrowRight, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { Badge, Card, CardHead, EmptyNote, PageHead, StatCard, WeekBars } from '@/components/ui/primitives';
import { greeting, greetingName, type LevelBucket, type WeekDay } from '@/lib/dashboard-stats';

type Stats = {
  totalStudents: number; totalStaff: number; activeClasses: number; totalRevenue?: number;
  attendanceWeek: WeekDay[]; attendanceToday: { present: number; absent: number; late: number; marked: number; rate: number | null };
  studentsByLevel: LevelBucket[];
  upcomingEvents: { id: string; title: string; type: string; description: string | null; date: string }[];
  recentActivity: { text: string; at: string; category: string }[];
};

const CATEGORY_TONE: Record<string, string> = { student: 'blue', staff: 'green', term: 'amber', finance: 'gold' };

export default function AdminDashboard({ canViewFinance = false }: { canViewFinance?: boolean }) {
  const { data: session } = useSession();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDashboardStats = async () => {
      try {
        const res = await fetch('/api/dashboard');
        const data = await res.json();
        if (data.success) setStats(data.data);
      } catch (error) {
        console.error("Failed to load stats", error);
      } finally {
        setLoading(false);
      }
    };
    fetchDashboardStats();
  }, []);

  const now = new Date();
  const firstName = greetingName(session?.user?.name);
  const today = stats?.attendanceToday;
  const revenue = stats?.totalRevenue ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-24 animation-fade-in">
      <PageHead
        eyebrow={now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        title={`${greeting(now)}, ${firstName}`}
        sub="Here's what's happening at Ditmur Academy today."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total students" value={loading ? '—' : stats?.totalStudents ?? 0} sub="active enrolments" icon={Users} tone="blue" />
        <StatCard label="Total staff" value={loading ? '—' : stats?.totalStaff ?? 0} sub="on the payroll" icon={GraduationCap} tone="green" />
        <StatCard label="Active classes" value={loading ? '—' : stats?.activeClasses ?? 0} sub="across all levels" icon={School} tone="navy" />
        <StatCard label="Today's attendance" value={loading || today?.rate === null || today?.rate === undefined ? '—' : `${Math.round(today.rate)}%`}
          sub={today?.marked ? `${today.marked} marked today` : 'no register taken yet'} icon={ClipboardCheck} tone="amber"
          spark={stats?.attendanceWeek.map(day => day.rate)} />
      </div>

      {canViewFinance && (
        <Card className="relative overflow-hidden border-0 bg-gradient-to-r from-brand-800 to-brand-600 text-white shadow-pop">
          <div className="absolute -right-10 -top-16 h-44 w-44 rounded-full bg-gold-400 opacity-20 blur-3xl" aria-hidden="true" />
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-6 py-5">
            <div className="flex items-center gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-gold-400">
                <CreditCard className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-black uppercase tracking-widest text-gold-400">Revenue collected</p>
                <p className="mt-0.5 text-2xl font-black tracking-tight">
                  {loading ? '—' : revenue > 0 ? `₦${revenue.toLocaleString()}` : 'No paid invoices yet'}
                </p>
                <p className="text-xs font-semibold text-blue-200">Paid invoices to date</p>
              </div>
            </div>
            <Link href="/payments" className="inline-flex items-center gap-2 rounded-xl bg-gold-400 px-4 py-2.5 text-sm font-bold text-brand-900 shadow-sm transition-colors hover:bg-gold-300">
              View payments <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead icon={ClipboardCheck} title="Attendance overview" sub="Attendance rate over the last seven days" />
          <div className="space-y-5 p-6">
            {loading ? <div className="skeleton h-36 w-full" /> : (
              <WeekBars days={stats?.attendanceWeek ?? []} />
            )}
            <div className="grid grid-cols-3 divide-x divide-slate-100 rounded-2xl border border-slate-100 bg-slate-50/60">
              <div className="px-4 py-3 text-center">
                <p className="text-lg font-black text-emerald-600">{today?.present ?? 0}</p>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Present</p>
              </div>
              <div className="px-4 py-3 text-center">
                <p className="text-lg font-black text-rose-500">{today?.absent ?? 0}</p>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Absent</p>
              </div>
              <div className="px-4 py-3 text-center">
                <p className="text-lg font-black text-amber-500">{today?.late ?? 0}</p>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Late</p>
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardHead icon={CalendarDays} title="Upcoming events" sub="From the school calendar"
            action={<Link href="/calendar" className="text-xs font-bold text-brand-600 hover:underline">View all</Link>} />
          {!loading && (stats?.upcomingEvents.length ?? 0) === 0 && <EmptyNote icon={CalendarDays} title="Nothing scheduled" sub="Add events from the school calendar." />}
          <ul className="divide-y divide-slate-100">
            {(stats?.upcomingEvents ?? []).map(event => (
              <li key={event.id} className="flex items-center gap-4 px-6 py-4">
                <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                  <span className="text-[9px] font-black uppercase">{new Date(event.date).toLocaleDateString(undefined, { month: 'short' })}</span>
                  <span className="text-base font-black leading-none">{new Date(event.date).getDate()}</span>
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-slate-900">{event.title}</span>
                  <span className="mt-0.5 block text-[10px] font-bold uppercase tracking-wider text-slate-400">{event.type}</span>
                </span>
              </li>
            ))}
            {loading && <li className="p-6"><div className="skeleton h-12 w-full" /></li>}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead icon={Activity} title="Recent activity" sub="The latest updates across the portal" />
          {!loading && (stats?.recentActivity.length ?? 0) === 0 && <EmptyNote icon={Activity} title="No recent activity" sub="Enrolments, staff and terms will show up here." />}
          <ul className="divide-y divide-slate-100">
            {(stats?.recentActivity ?? []).map((activity, index) => (
              <li key={`${activity.at}-${index}`} className="flex items-start gap-4 px-6 py-4">
                <Badge tone={CATEGORY_TONE[activity.category] ?? 'slate'}>{activity.category}</Badge>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-700">{activity.text}</span>
                  <span className="mt-0.5 block text-xs font-medium text-slate-400">{new Date(activity.at).toLocaleString()}</span>
                </span>
              </li>
            ))}
            {loading && Array.from({ length: 3 }).map((_, index) => <li key={index} className="p-6"><div className="skeleton h-4 w-full" /></li>)}
          </ul>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHead icon={Users} title="Students by level" sub="Where your enrolment sits" />
            {!loading && (stats?.studentsByLevel.length ?? 0) === 0 && <EmptyNote icon={Users} title="No enrolled students yet" />}
            <ul className="space-y-4 p-6">
              {(stats?.studentsByLevel ?? []).map(bucket => (
                <li key={bucket.level}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-bold text-slate-800">{bucket.level}</span>
                    <span className="font-black text-slate-900">{bucket.students}<span className="ml-1 text-xs font-semibold text-slate-400">{bucket.pct}%</span></span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-slate-100">
                    <div className="h-2 rounded-full bg-gradient-to-r from-brand-600 to-brand-400" style={{ width: `${bucket.pct}%` }} />
                  </div>
                  <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">{bucket.classes} class{bucket.classes === 1 ? '' : 'es'}</p>
                </li>
              ))}
              {loading && Array.from({ length: 3 }).map((_, index) => <li key={index}><div className="skeleton h-4 w-full" /></li>)}
            </ul>
          </Card>

          <Card className="overflow-hidden">
            <CardHead icon={Sparkles} title="Quick actions" sub="Jump straight into common tasks" />
            <div className="space-y-2 p-4">
              <Link href="/admissions" className="group flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3 text-sm font-bold text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700">
                <span className="flex items-center gap-3"><UserPlus className="h-4 w-4" /> Process new admission</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
              {canViewFinance && (
                <Link href="/payments" className="group flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3 text-sm font-bold text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700">
                  <span className="flex items-center gap-3"><CreditCard className="h-4 w-4" /> Record a payment</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              )}
              <Link href="/messaging" className="group flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3 text-sm font-bold text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700">
                <span className="flex items-center gap-3"><Send className="h-4 w-4" /> Send broadcast message</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
              <Link href="/entrance-exam" className="group flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3 text-sm font-bold text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700">
                <span className="flex items-center gap-3"><MonitorPlay className="h-4 w-4" /> Create CBT exam</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
