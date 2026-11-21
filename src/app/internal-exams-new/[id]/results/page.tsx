"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, BarChart3, Loader2 } from 'lucide-react';

type Score = { id: string; score: number | null; totalMarks: number | null; student: { id: string; firstName: string; lastName: string } };
type Results = { exam: { id: string; title: string }; attempts: Score[] };

export default function InternalExamScores() {
  const { id } = useParams();
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    fetch(`/api/internal-exams-new/take?examId=${encodeURIComponent(String(id))}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Could not load scores');
        if (current) setResults({ exam: result.exam, attempts: result.data });
      })
      .catch(e => { if (current && e.name !== 'AbortError') setError(e.message || 'Could not load scores'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [id]);

  return <div className="mx-auto max-w-4xl space-y-5 pb-32">
    <Link href="/internal-exams-new" className="inline-flex items-center gap-2 text-blue-700"><ArrowLeft className="h-4 w-4" />Back to exams</Link>
    <div><h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><BarChart3 className="h-6 w-6 text-blue-700" />Exam Scores</h1>
      {results && <p className="mt-1 text-slate-600">{results.exam.title}</p>}
    </div>
    {loading ? <div className="flex justify-center p-12"><Loader2 className="h-8 w-8 animate-spin" /></div> :
      error ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-800">{error}</div> :
      !results?.attempts.length ? <div className="rounded-xl border bg-white p-6 text-slate-600">No submitted scores yet.</div> :
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600"><tr><th className="p-4">Student</th><th className="p-4">Student ID</th><th className="p-4 text-right">Score</th></tr></thead>
          <tbody className="divide-y divide-slate-200">{results.attempts.map(a => <tr key={a.id}>
            <td className="p-4 font-medium text-slate-900">{a.student.firstName} {a.student.lastName}</td>
            <td className="p-4 text-slate-600">{a.student.id}</td>
            <td className="p-4 text-right font-bold text-slate-900">{a.score == null ? '—' : a.score}{a.totalMarks == null ? '' : ` / ${a.totalMarks}`}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </div>;
}
