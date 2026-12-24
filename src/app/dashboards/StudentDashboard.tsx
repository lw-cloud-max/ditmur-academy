"use client";

import { useState, useEffect } from 'react';
import { BookOpen, GraduationCap, Trophy, MonitorPlay, Loader2, Calendar, Bot, Sparkles, ArrowRight, FolderOpen, Gamepad2 } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, CardHead, EmptyNote, StatCard } from '@/components/ui/primitives';

type DashboardStudent = { id: string; firstName: string; lastName: string; imageUrl: string | null;
  class: { name: string } | null; grades: unknown[] };
type DashboardExam = { id: string; title: string; kind: 'new' | 'legacy';
  status: 'completed' | 'available' | 'in_progress' | 'scheduled' | 'ended' | 'no_questions';
  subject: { name: string } | null; startTime?: string | null };
type DashboardData = { student: DashboardStudent; average: string; cbtExamsTaken: number;
  publishedResultCount: number; upcomingExams: DashboardExam[] };

const STATUS_BADGE: Record<DashboardExam['status'], { tone: string; label: string }> = {
  completed: { tone: 'green', label: 'Completed' },
  available: { tone: 'blue', label: 'Ready to start' },
  in_progress: { tone: 'amber', label: 'In progress' },
  scheduled: { tone: 'slate', label: 'Not started yet' },
  ended: { tone: 'rose', label: 'Exam ended' },
  no_questions: { tone: 'slate', label: 'No questions yet' }
};

export default function StudentDashboard({ studentId }: { studentId: string }) {
  const cleanId = studentId ? encodeURIComponent(studentId.toUpperCase().trim()) : '';
  const [view, setView] = useState<{ id: string; data: DashboardData | null; error?: string } | null>(null);

  useEffect(() => {
    if (!cleanId) return;
    const controller = new AbortController();
    let current = true;
    fetch(`/api/student-dashboard?studentId=${cleanId}`, { cache: 'no-store', signal: controller.signal })
      .then(async res => {
        const result = await res.json();
        if (!res.ok || !result.success) throw new Error('Could not load dashboard');
        if (current) setView({ id: cleanId, data: result.data });
      })
      .catch(err => {
        if (current && err.name !== 'AbortError') setView({ id: cleanId, data: null, error: 'Could not load dashboard. Please refresh and try again.' });
      });
    return () => { current = false; controller.abort(); }
  }, [cleanId]);

  if (!cleanId) return <div className="p-12 text-center text-slate-500 font-medium">Student profile not found.</div>;
  if (!view || view.id !== cleanId) return <div className="p-20 flex justify-center"><Loader2 className="w-12 h-12 text-brand-600 animate-spin" /></div>;
  if (view.error) return <div role="alert" className="p-12 text-center text-red-700 font-medium">{view.error}</div>;
  if (!view.data?.student) return <div className="p-12 text-center text-slate-500 font-medium">Student profile not found.</div>;

  const { student, average, upcomingExams, publishedResultCount, cbtExamsTaken } = view.data;

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-32 animation-fade-in">

      {/* HERO */}
      <Card className="relative overflow-hidden border-0 bg-gradient-to-br from-brand-800 via-brand-700 to-brand-600 p-8 text-white shadow-pop">
        <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-gold-400 opacity-20 blur-3xl" aria-hidden="true" />
        <div className="relative z-10 flex flex-col items-center gap-6 md:flex-row">
          <div className="h-24 w-24 shrink-0 overflow-hidden rounded-3xl border-2 border-white/25 bg-white/10 backdrop-blur-md">
            {student.imageUrl ? (
              <img src={student.imageUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-3xl font-black text-gold-400">
                {student.firstName[0]}{student.lastName[0]}
              </div>
            )}
          </div>
          <div className="text-center md:text-left">
            <p className="text-xs font-bold uppercase tracking-widest text-gold-400">Student workspace</p>
            <h1 className="mt-1 text-3xl font-black tracking-tight">Welcome back, {student.firstName}!</h1>
            <p className="mt-1 text-sm font-bold text-blue-200">{student.id} • {student.class?.name || 'Unassigned'}</p>
          </div>
        </div>
      </Card>

      {/* AI TUTOR PROMO */}
      <Link href="/ai-tutor" className="group block rounded-card bg-gradient-to-r from-gold-400 to-amber-500 p-6 shadow-pop transition-transform hover:-translate-y-0.5">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/25 backdrop-blur-md transition-transform group-hover:scale-110">
            <Bot className="h-7 w-7 text-white" aria-hidden="true" />
          </span>
          <span className="flex-1">
            <span className="flex items-center gap-2 text-lg font-black text-white"><Sparkles className="h-5 w-5" /> AI Tutor Now Available!</span>
            <span className="mt-0.5 block text-sm font-semibold text-white/85">Get instant help with any subject. Ask questions, understand concepts, and ace your exams!</span>
          </span>
          <ArrowRight className="h-6 w-6 text-white transition-transform group-hover:translate-x-2" aria-hidden="true" />
        </div>
      </Link>

      {/* QUICK STATS */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <StatCard label="Current average" value={publishedResultCount ? `${average}%` : 'Awaiting approval'} sub={publishedResultCount ? 'approved results' : 'no published results yet'} icon={GraduationCap} tone="green" />
        <StatCard label="CBT exams taken" value={cbtExamsTaken} sub="completed attempts" icon={Trophy} tone="amber" />
        <StatCard label="Published subject results" value={student.grades.length} sub="on your report sheet" icon={BookOpen} tone="blue" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* UPCOMING EXAMS */}
        <Card className="lg:col-span-2">
          <CardHead icon={MonitorPlay} title="Upcoming assessments" sub="Exams you can start or finish" />
          {upcomingExams.length === 0 ? (
            <EmptyNote icon={MonitorPlay} title="No active exams." sub="Enjoy your study time — no exams are scheduled right now." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {upcomingExams.map((exam: DashboardExam) => {
                const canStart = exam.status === 'available' || exam.status === 'in_progress';
                const href = exam.kind === 'new' ? `/my-exams/${encodeURIComponent(exam.id)}/take` : '/cbt';
                const badge = STATUS_BADGE[exam.status];
                return (
                  <li key={`${exam.kind}-${exam.id}`} className="flex flex-col justify-between gap-4 px-6 py-5 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <p className="truncate text-base font-bold text-slate-900">{exam.title}</p>
                      <p className="mt-0.5 text-sm font-semibold text-brand-600">{exam.subject?.name}</p>
                      {exam.status === 'scheduled' && exam.startTime && (
                        <p className="mt-1 text-xs font-medium text-slate-400">Starts: {new Date(exam.startTime).toLocaleString()}</p>
                      )}
                    </div>
                    {exam.status === 'completed' ? (
                      <Badge tone={badge.tone}>✓ {badge.label}</Badge>
                    ) : canStart ? (
                      <Link href={href} className="rounded-xl bg-brand-600 px-6 py-2.5 text-center text-sm font-bold text-white shadow-sm transition-colors hover:bg-brand-700">
                        {exam.status === 'in_progress' ? 'Continue Exam' : exam.kind === 'new' ? 'Start Exam' : 'Enter Portal'}
                      </Link>
                    ) : (
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* QUICK ACTIONS */}
        <div className="space-y-4">
          <Link href="/timetable" className="group block rounded-card border border-slate-200/80 bg-white p-5 shadow-card transition-transform hover:-translate-y-0.5">
            <Calendar className="h-7 w-7 text-brand-600" aria-hidden="true" />
            <p className="mt-3 text-base font-bold text-slate-900">My timetable</p>
            <p className="mt-0.5 text-sm font-medium text-slate-500">View your class schedule</p>
          </Link>
          <Link href="/study-hub" className="group block rounded-card border border-slate-200/80 bg-white p-5 shadow-card transition-transform hover:-translate-y-0.5">
            <Gamepad2 className="h-7 w-7 text-emerald-600" aria-hidden="true" />
            <p className="mt-3 text-base font-bold text-slate-900">Study Hub</p>
            <p className="mt-0.5 text-sm font-medium text-slate-500">Flashcards & trivia games</p>
          </Link>
          <Link href="/portfolio" className="group block rounded-card border border-slate-200/80 bg-white p-5 shadow-card transition-transform hover:-translate-y-0.5">
            <FolderOpen className="h-7 w-7 text-brand-600" aria-hidden="true" />
            <p className="mt-3 text-base font-bold text-slate-900">My portfolio</p>
            <p className="mt-0.5 text-sm font-medium text-slate-500">Your work, showcased</p>
          </Link>
        </div>
      </div>
    </div>
  );
}
