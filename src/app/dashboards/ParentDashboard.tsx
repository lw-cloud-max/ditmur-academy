"use client";

import { useState, useEffect } from 'react';
import { Users, GraduationCap, CreditCard, Loader2, ArrowRight, CalendarDays, MessageCircle } from 'lucide-react';
import Link from 'next/link';
import { Card, CardHead, EmptyNote } from '@/components/ui/primitives';

type ParentStudent = { id: string; firstName: string; lastName: string; class: { id: string; name: string } | null };
type ParentData = { id: string; fullName: string; email?: string; students: ParentStudent[] | null };

export default function ParentDashboard({ parentId }: { parentId: string }) {
  const [data, setData] = useState<ParentData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // We can fetch parents list and filter, or make a new API route later.
    // Reusing the parents GET API for now.
    fetch('/api/parents')
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          const p = (result.data as ParentData[]).find(x => x.id === parentId || x.email === parentId) ?? null;
          setData(p);
        }
      })
      .catch(err => console.error(err))
      .finally(() => setLoading(false));
  }, [parentId]);

  if (loading) {
    return <div className="p-20 flex justify-center"><Loader2 className="w-12 h-12 text-brand-600 animate-spin" /></div>;
  }

  if (!data) return (
    <div className="mx-auto max-w-6xl space-y-6 pb-32 animation-fade-in">
      <Card className="relative overflow-hidden border-0 bg-brand-800 p-8 text-white shadow-pop">
        <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-brand-600 opacity-40 blur-3xl" aria-hidden="true" />
        <div className="relative z-10">
          <p className="text-xs font-bold uppercase tracking-widest text-gold-400">Parent portal</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight">Parent profile unavailable</h1>
          <p className="mt-1 text-sm font-bold text-gold-400">Parent ID: {parentId}</p>
        </div>
      </Card>
      <Card><EmptyNote icon={Users} title="We could not find your detailed parent profile in the database." sub="Contact the school office if this persists." /></Card>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-32 animation-fade-in">
      <Card className="relative overflow-hidden border-0 bg-gradient-to-br from-brand-800 via-brand-700 to-brand-600 p-8 text-white shadow-pop">
        <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-gold-400 opacity-20 blur-3xl" aria-hidden="true" />
        <div className="relative z-10">
          <p className="text-xs font-bold uppercase tracking-widest text-gold-400">Parent portal</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight">Welcome, {data.fullName}</h1>
          <p className="mt-1 text-sm font-bold text-blue-200">Ditmur Academy — your children’s schooling at a glance</p>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardHead icon={Users} title="My wards" sub="Children linked to your account" />
          {data.students?.length === 0 ? (
            <EmptyNote icon={Users} title="No children linked to your account." sub="Visit the school office to link your wards." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {(data.students ?? []).map(stu => (
                <li key={stu.id} className="flex items-center justify-between gap-4 px-6 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900">{stu.firstName} {stu.lastName}</p>
                    <p className="mt-0.5 text-xs font-bold text-slate-500">{stu.class?.name || 'Unassigned'} • {stu.id}</p>
                  </div>
                  <Link
                    href={`/reportsheet/${encodeURIComponent(stu.id)}${stu.class?.id ? `?classId=${encodeURIComponent(stu.class.id)}` : ''}`}
                    aria-label={`Open ${stu.firstName}'s report sheet`}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-brand-600 shadow-sm transition-colors hover:bg-brand-600 hover:text-white"
                  >
                    <GraduationCap className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHead icon={CreditCard} title="Financial overview" sub="Fees and invoices" />
            <div className="space-y-4 p-6">
              <div className="rounded-2xl border border-amber-100 bg-amber-50 px-6 py-5 text-center">
                <p className="text-[10px] font-black uppercase tracking-widest text-amber-700">Outstanding balance</p>
                <p className="mt-1 text-2xl font-black text-amber-900">Check Invoices</p>
              </div>
              <Link href="/payments" className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-bold text-white transition-colors hover:bg-brand-700">
                View Fee Payments <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </Card>

          <div className="grid grid-cols-2 gap-4">
            <Link href="/calendar" className="rounded-card border border-slate-200/80 bg-white p-5 shadow-card transition-transform hover:-translate-y-0.5">
              <CalendarDays className="h-6 w-6 text-brand-600" aria-hidden="true" />
              <p className="mt-2 text-sm font-bold text-slate-900">School calendar</p>
            </Link>
            <Link href="/chat" className="rounded-card border border-slate-200/80 bg-white p-5 shadow-card transition-transform hover:-translate-y-0.5">
              <MessageCircle className="h-6 w-6 text-emerald-600" aria-hidden="true" />
              <p className="mt-2 text-sm font-bold text-slate-900">Teacher chat</p>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
