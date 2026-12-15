"use client";
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import ReportSheet, { type AttendanceSummary, type ClassReport } from '@/components/ReportSheet';

type BulkState = { key: string; report: ClassReport; attendance: Record<string, AttendanceSummary> };

export default function BulkReports() {
  const params = useParams();
  const search = useSearchParams();
  const { data: session, status } = useSession();
  const classId = decodeURIComponent(params.classId as string);
  const term = search.get('term') || 'Term 1 - 2024';
  const key = `${classId}:${term}`;
  const [data, setData] = useState<BulkState | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('Loading class reports…');
  const [printing, setPrinting] = useState(false);
  const canView = session?.user?.role === 'ADMIN' || session?.user?.role === 'STAFF';

  useEffect(() => {
    if (status !== 'authenticated' || !canView) return;
    const controller = new AbortController();
    let active = true;
    async function load() {
      try {
        const res = await fetch(`/api/broadsheet/class?classId=${encodeURIComponent(classId)}&term=${encodeURIComponent(term)}`, { cache: 'no-store', signal: controller.signal });
        const result = await res.json();
        if (!res.ok || !result.success) throw new Error(result.error || 'Could not load class reports.');
        const report: ClassReport = result.data;
        const attendance: Record<string, AttendanceSummary> = {};
        let next = 0, finished = 0;
        async function worker() {
          while (next < report.students.length) {
            const student = report.students[next++];
            const response = await fetch(`/api/attendance/summary?studentId=${encodeURIComponent(student.id)}&term=${encodeURIComponent(term)}`, { cache: 'no-store', signal: controller.signal });
            const body = await response.json();
            if (!response.ok || !body.success) throw new Error('Could not load attendance for all reports. Refresh and try again.');
            attendance[student.id] = body.data;
            finished++;
            if (active) setProgress(`Preparing reports: ${finished} of ${report.students.length}`);
          }
        }
        await Promise.all(Array.from({ length: Math.min(4, report.students.length) }, () => worker()));
        if (active) setData({ key, report, attendance });
      } catch (e) {
        if (active && !controller.signal.aborted) { controller.abort(); setError(e instanceof Error ? e.message : 'Could not load reports.'); }
      }
    }
    void load();
    return () => { active = false; controller.abort(); };
  }, [status, canView, classId, term, key]);

  async function printAll() {
    if (!data || data.key !== key) return;
    setPrinting(true); setError('');
    try {
      if (document.querySelectorAll('.bulk-report .print-container').length !== data.report.students.length) {
        throw new Error('Reports are still preparing. Please try again in a moment.');
      }
      if (document.querySelector('[data-unsaved-report="true"]')) {
        throw new Error('Save all edited comments before printing.');
      }
      // Wait for photos and school logos; never silently print a partially loaded image.
      const images = Array.from(document.querySelectorAll<HTMLImageElement>('.bulk-report img'));
      await Promise.all(images.map(img => {
        if (img.complete) return Promise.resolve();
        return new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error('Photos are still loading. Please try again.')), 15000);
          img.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
          img.addEventListener('error', () => { clearTimeout(timer); resolve(); }, { once: true });
        });
      }));
      window.print();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not print reports.'); }
    finally { setPrinting(false); }
  }

  if (status === 'loading') return <p className="p-8">Checking access…</p>;
  if (!canView) return <p role="alert" className="p-8">Class reports are available to staff only.</p>;
  return <div className="bulk-report-page space-y-4 pb-12">
    <style>{`@media print { .bulk-controls { display: none !important; } .bulk-report-page { padding: 0 !important; } }`}</style>
    <div className="bulk-controls space-y-3 rounded-xl bg-white p-5 border border-slate-200">
      <Link href="/broadsheet" className="text-blue-800 font-bold">← Back to Broadsheet</Link>
      <h1 className="text-xl font-bold">All individual report sheets</h1>
      <p>{data?.report.classInfo?.name || ''} · {data?.report.term || term}</p>
      <p className="text-sm text-slate-600">To download one file, choose Save as PDF in the print dialog. Reports contain private student information.</p>
      <p className="text-sm text-slate-600">Comments are generated from each student’s average unless saved edits exist. Save any edits before printing.</p>
      <button disabled={!data || data.key !== key || !data.report.students.length || printing} onClick={printAll} className="rounded-lg bg-blue-800 text-white px-4 py-2 font-bold disabled:opacity-50">{printing ? 'Preparing…' : 'Print / Save all as PDF'}</button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
    {!data || data.key !== key ? <p role="status" className="bulk-controls">{error ? 'Reports could not be prepared.' : progress}</p>
      : !data.report.students.length ? <p className="bulk-controls">No active students in this class.</p>
      : <div>{data.report.students.map(student => <ReportSheet key={JSON.stringify([classId, term, student.id])} studentId={student.id} classId={classId} term={term} bulk classReport={data.report} bulkAttendance={data.attendance[student.id]} />)}</div>}
  </div>;
}
