"use client";
import { useEffect, useRef, useState } from 'react';
import { Download, Mail } from 'lucide-react';

type Preview = { recipient: string; studentName: string; className: string; term: string; from: string };
export default function ReportActions({ studentId, classId, term, canSend, disabled }: {
  studentId: string; classId: string | null; term: string; canSend: boolean; disabled: boolean;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preparingPdf, setPreparingPdf] = useState(false);
  const [message, setMessage] = useState('');
  // Persist uncertain/in-flight sends across reloads in this browser, so a
  // connection failure does not silently turn into a second email.
  const [unknown, setUnknown] = useState(true);
  const sending = useRef(false);
  const lockKey = `report-email-pending:${JSON.stringify([studentId, classId, term])}`;
  useEffect(() => {
    const sync = () => { try { setUnknown(!!localStorage.getItem(lockKey)); } catch { setUnknown(true); } };
    sync(); window.addEventListener('storage', sync); return () => window.removeEventListener('storage', sync);
  }, [lockKey]);
  function unlockAfterChecking() {
    if (!window.confirm('Only continue after an administrator has checked the email provider logs. Sending again may duplicate an earlier email. Unlock?')) return;
    try { localStorage.removeItem(lockKey); setUnknown(false); setMessage('Unlocked after checking email logs. Review before sending again.'); }
    catch { setMessage('Browser storage is unavailable; email sending remains locked.'); }
  }
  const query = new URLSearchParams({ studentId, classId: classId || '', term }).toString();

  async function downloadPdf() {
    setBusy(true); setPreparingPdf(true); setMessage('');
    try {
      const response = await fetch(`/api/report-pdf?${query}`, { cache: 'no-store' });
      if (!response.ok) { const body = await response.json(); throw new Error(body.error || 'Could not prepare PDF.'); }
      const blob = await response.blob();
      const href = URL.createObjectURL(blob); const a = document.createElement('a');
      a.href = href; a.download = 'report-sheet.pdf'; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not prepare PDF.'); }
    finally { setPreparingPdf(false); setBusy(false); }
  }
  async function reviewEmail() {
    setBusy(true); setMessage(''); setConfirmed(false);
    try {
      const response = await fetch(`/api/report-email?${query}`, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok || !body.success) throw new Error(body.error || 'Could not prepare email.');
      setPreview(body.data);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not prepare email.'); }
    finally { setBusy(false); }
  }
  async function sendEmail() {
    if (!preview || !confirmed || busy || disabled || unknown || sending.current) return;
    sending.current = true;
    setBusy(true); setMessage('');
    let requestId: string;
    try { requestId = crypto.randomUUID(); }
    catch { sending.current = false; setBusy(false); setMessage('This browser cannot safely start an email request.'); return; }
    try {
      if (localStorage.getItem(lockKey)) { setUnknown(true); sending.current = false; setBusy(false); return; }
      localStorage.setItem(lockKey, requestId);
    } catch { sending.current = false; setBusy(false); setUnknown(true); setMessage('Browser storage is unavailable; email sending is locked to prevent accidental duplicates.'); return; }
    try {
      const response = await fetch('/api/report-email', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, classId, term, expectedRecipient: preview.recipient, requestId, confirmed: true }) });
      const body = await response.json();
      if (!response.ok || !body.success) {
        if (body.status === 'UNKNOWN') { setUnknown(true); setMessage(body.error || 'Email outcome uncertain. Check email logs before retrying.'); }
        else { localStorage.removeItem(lockKey); setMessage(body.error || 'Email was not accepted.'); }
        return;
      }
      localStorage.removeItem(lockKey); setPreview(null); setConfirmed(false); setMessage('Accepted by the email service. This does not confirm delivery to the inbox.');
    } catch {
      setUnknown(true); setMessage('Email outcome uncertain. Check the email service logs before retrying.');
    } finally { sending.current = false; setBusy(false); }
  }
  return <div className="space-y-2 no-print">
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={downloadPdf} disabled={disabled || busy} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-4 py-2 font-bold text-blue-900 disabled:opacity-50"><Download className="w-4 h-4" />{preparingPdf ? 'Preparing PDF…' : 'Save as PDF'}</button>
      {canSend && <button type="button" onClick={reviewEmail} disabled={disabled || busy || unknown} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 font-bold text-white disabled:opacity-50"><Mail className="w-4 h-4" />Send to Email</button>}
    </div>
    {preparingPdf && <p role="status" className="text-xs text-slate-600">Loading the photo may take up to a minute.</p>}
    {disabled && <p className="text-xs text-slate-600">Save comment edits before downloading or emailing.</p>}
    {unknown && <p className="text-sm text-amber-900">A previous send may have completed, or browser storage is unavailable. Check the email service logs before retrying. <button type="button" onClick={unlockAfterChecking} className="underline">Unlock after checking</button></p>}
    {message && <p role="status" className="text-sm text-slate-700 max-w-lg">{message}</p>}
    {preview && <div role="dialog" aria-modal="true" aria-labelledby="email-report-title" className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl space-y-4">
        <h2 id="email-report-title" className="font-bold text-lg">Review before sending</h2>
        <p className="text-sm">Student: <strong>{preview.studentName}</strong><br />Class: {preview.className}<br />Term: {preview.term}</p>
        <p className="text-sm">Registered parent email: <strong className="break-all">{preview.recipient}</strong><br />From: {preview.from}</p>
        <p className="text-sm text-amber-900">The PDF contains private student results and can be forwarded. The email also includes a parent sign-in link. Verify this address belongs to the correct parent.</p>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy || unknown} />I have verified the parent address and am authorized to send this report.</label>
        {message && <p role="status" className="text-sm text-slate-700">{message}</p>}
        <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => { setPreview(null); setConfirmed(false); }} className="rounded border px-4 py-2">Close</button>
          <button type="button" onClick={sendEmail} disabled={!confirmed || busy || unknown || disabled} className="rounded bg-emerald-700 px-4 py-2 font-bold text-white disabled:opacity-50">{busy ? 'Sending…' : 'Confirm and Send'}</button></div>
      </div>
    </div>}
  </div>;
}
