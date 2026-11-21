"use client";

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Loader2, Plus, Save, Trash2 } from 'lucide-react';

type Question = { id?: string; bankId?: string; questionBankId?: string | null; text: string; optionA: string; optionB: string; optionC: string; optionD: string; correctAnswer: string; explanation?: string | null; imageUrl?: string | null };
type BankQuestion = Question & { id: string; classId?: string | null };
type Details = { id: string; title: string; description: string; durationMinutes: number; totalMarks: number; passingMarks: number; startTime: string; endTime: string; shuffleQuestions: boolean; showResults: boolean; isActive: boolean; subject: { id: string; name: string }; class: { id: string; name: string } | null; questions: Question[]; attempts: { id: string }[] };
const localDateTime = (value?: string | null) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export default function EditInternalExam() {
  const { id } = useParams();
  const router = useRouter();
  const [exam, setExam] = useState<Details | null>(null);
  const [bankData, setBankData] = useState<{ scope: string; questions: BankQuestion[]; error: string } | null>(null);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(`/api/internal-exams-new?id=${encodeURIComponent(String(id))}`);
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Could not load exam');
        const current = result.data;
        const classesRes = await fetch('/api/classes');
        const classesResult = await classesRes.json();
        if (!classesRes.ok || !classesResult.success || !Array.isArray(classesResult.data)) throw new Error('Could not load classes');
        if (cancelled) return;
        setExam({ ...current, description: current.description || '', startTime: localDateTime(current.startTime), endTime: localDateTime(current.endTime) });
        setClasses(classesResult.data);
      } catch (e) { if (!cancelled) setMessage(e instanceof Error ? e.message : 'Could not load exam'); }
      finally { if (!cancelled) setLoading(false); }
    }
    load();
    return () => { cancelled = true; };
  }, [id]);

  const subjectId = exam?.subject.id;
  const classId = exam?.class?.id || null;
  const bankScope = `${subjectId || ''}|${classId || ''}`;
  const bank = bankData?.scope === bankScope ? bankData.questions : [];
  const bankLoading = Boolean(subjectId && bankData?.scope !== bankScope);
  const bankError = bankData?.scope === bankScope ? bankData.error : '';
  useEffect(() => {
    if (!subjectId) return;
    const controller = new AbortController();
    let current = true;
    const query = new URLSearchParams({ subjectId });
    if (classId) query.set('classId', classId);
    else query.set('classScope', 'all');
    fetch(`/api/internal-question-bank?${query.toString()}`, { signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Could not load question bank');
        if (current) setBankData({ scope: `${subjectId}|${classId || ''}`, questions: result.data.filter((q: BankQuestion) => (q.classId || null) === classId), error: '' });
      })
      .catch(e => { if (current && e.name !== 'AbortError') setBankData({ scope: `${subjectId}|${classId || ''}`, questions: [], error: e.message || 'Could not load question bank' }); });
    return () => { current = false; controller.abort(); };
  }, [subjectId, classId]);

  const changeClass = (newClassId: string) => {
    if (!exam || newClassId === (exam.class?.id || '')) return;
    if (exam.questions.length && !window.confirm('Changing the class clears the current question selection and unsaved question edits. You must choose questions for the new class. Nothing changes in the database until you save. Continue?')) return;
    const selected = newClassId ? classes.find(c => c.id === newClassId) : null;
    if (newClassId && !selected) return;
    setSearch('');
    setExam({ ...exam, class: selected || null, questions: [] });
  };

  const setField = <K extends keyof Details>(key: K, value: Details[K]) => setExam(previous => previous ? { ...previous, [key]: value } : previous);
  const editQuestion = (index: number, patch: Partial<Question>) => setExam(previous => previous ? {
    ...previous, questions: previous.questions.map((q, i) => i === index ? { ...q, ...patch } : q)
  } : previous);
  const addQuestion = (q: BankQuestion) => setExam(previous => previous ? { ...previous, questions: [...previous.questions, {
    bankId: q.id, text: q.text, optionA: q.optionA, optionB: q.optionB, optionC: q.optionC, optionD: q.optionD,
    correctAnswer: q.correctAnswer, explanation: q.explanation || '', imageUrl: q.imageUrl
  }] } : previous);
  const removeQuestion = (index: number) => setExam(previous => previous ? { ...previous, questions: previous.questions.filter((_, i) => i !== index) } : previous);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!exam) return;
    setMessage(''); setSaving(true);
    try {
      const res = await fetch('/api/internal-exams-new/edit', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: exam.id, classId: exam.class?.id || null, title: exam.title, description: exam.description,
          durationMinutes: Number(exam.durationMinutes), totalMarks: Number(exam.totalMarks), passingMarks: Number(exam.passingMarks),
          startTime: exam.startTime ? new Date(exam.startTime).toISOString() : null,
          endTime: exam.endTime ? new Date(exam.endTime).toISOString() : null,
          shuffleQuestions: exam.shuffleQuestions, showResults: exam.showResults,
          questions: exam.questions.map(({ id, bankId, text, optionA, optionB, optionC, optionD, correctAnswer, explanation }) => ({ id, bankId, text, optionA, optionB, optionC, optionD, correctAnswer, explanation })) }) });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.error || 'Could not save exam');
      router.push('/internal-exams-new');
      router.refresh();
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not save exam'); }
    finally { setSaving(false); }
  };
  if (loading) return <div className="p-12 flex justify-center"><Loader2 className="w-8 h-8 animate-spin" /></div>;
  if (!exam) return <div className="p-6"><p role="alert">{message || 'Exam not found'}</p><Link className="text-blue-700" href="/internal-exams-new">Back to exams</Link></div>;
  const locked = exam.isActive || exam.attempts.length > 0;
  const selectedBankIds = new Set(exam.questions.map(q => q.bankId || q.questionBankId).filter(Boolean));
  const available = bank.filter(q => !selectedBankIds.has(q.id) && q.text.toLowerCase().includes(search.toLowerCase()));
  const input = 'w-full rounded-lg border border-slate-300 p-2 text-sm';
  return <div className="max-w-5xl mx-auto pb-32 space-y-5">
    <Link href="/internal-exams-new" className="inline-flex items-center gap-2 text-blue-700"><ArrowLeft className="w-4 h-4" />Back to exams</Link>
    <h1 className="text-2xl font-bold">Edit Exam</h1>
    <p className="text-slate-600">Subject: {exam.subject.name} (subject cannot be changed here)</p>
    {locked && <div role="alert" className="rounded-lg bg-amber-50 p-4 text-amber-900">{exam.attempts.length > 0 ? 'This exam has student attempts and cannot be edited, to protect their answers and results.' : 'Deactivate this exam before editing it.'}</div>}
    {message && <div role="alert" className="rounded-lg bg-red-50 p-4 text-red-800">{message}</div>}
    <form onSubmit={submit} className="space-y-5">
      <fieldset disabled={locked || saving} className="space-y-5 disabled:opacity-60">
        <div className="rounded-xl border bg-white p-5 grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2">Title<input className={input} required maxLength={300} value={exam.title} onChange={e => setField('title', e.target.value)} /></label>
          <label>Class<select className={input} value={exam.class?.id || ''} onChange={e => changeClass(e.target.value)}>
            <option value="">All Classes</option>
            {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <label className="sm:col-span-2">Description<textarea className={input} maxLength={5000} value={exam.description} onChange={e => setField('description', e.target.value)} /></label>
          <label>Duration (minutes)<input className={input} type="number" min={5} max={300} required value={exam.durationMinutes} onChange={e => setField('durationMinutes', Number(e.target.value))} /></label>
          <label>Total marks<input className={input} type="number" min={1} required value={exam.totalMarks} onChange={e => setField('totalMarks', Number(e.target.value))} /></label>
          <label>Passing marks<input className={input} type="number" min={0} required value={exam.passingMarks} onChange={e => setField('passingMarks', Number(e.target.value))} /></label>
          <label>Start time<input className={input} type="datetime-local" value={exam.startTime} onChange={e => setField('startTime', e.target.value)} /></label>
          <label>End time<input className={input} type="datetime-local" value={exam.endTime} onChange={e => setField('endTime', e.target.value)} /></label>
          <div className="flex flex-wrap items-center gap-5"><label><input type="checkbox" checked={exam.shuffleQuestions} onChange={e => setField('shuffleQuestions', e.target.checked)} /> Shuffle questions</label><label><input type="checkbox" checked={exam.showResults} onChange={e => setField('showResults', e.target.checked)} /> Show results</label></div>
        </div>
        <div className="rounded-xl border bg-white p-5 space-y-4">
          <h2 className="font-bold text-lg">Exam questions ({exam.questions.length})</h2>
          <p className="text-sm text-slate-600">Edits affect this exam only, not the question bank. If questions are added or removed, or total marks change, marks are redistributed across the questions.</p>
          {exam.questions.map((q, index) => <div key={q.id || q.bankId} className="rounded-lg border p-4 space-y-3">
            <div className="flex justify-between items-center"><strong>Question {index + 1}</strong><button type="button" onClick={() => removeQuestion(index)} aria-label={`Remove question ${index + 1}`} className="text-red-700 flex gap-1"><Trash2 className="w-4 h-4" /> Remove</button></div>
            {q.imageUrl && <p className="text-xs text-slate-600">This question has an image, which will be retained.</p>}
            <label className="block">Question text<textarea required className={input} value={q.text} onChange={e => editQuestion(index, { text: e.target.value })} /></label>
            <div className="grid sm:grid-cols-2 gap-3">{(['A','B','C','D'] as const).map(letter => { const key = `option${letter}` as 'optionA' | 'optionB' | 'optionC' | 'optionD'; return <label key={letter}>Option {letter}<input className={input} required value={q[key]} onChange={e => editQuestion(index, { [key]: e.target.value })} /></label>; })}</div>
            <label className="block">Correct answer<select className={input} value={q.correctAnswer} onChange={e => editQuestion(index, { correctAnswer: e.target.value })}>{['A','B','C','D'].map(letter => <option key={letter} value={letter}>{letter}</option>)}</select></label>
            <label className="block">Explanation (optional)<textarea className={input} value={q.explanation || ''} onChange={e => editQuestion(index, { explanation: e.target.value })} /></label>
          </div>)}
        </div>
        <div className="rounded-xl border bg-white p-5 space-y-3">
          <h2 className="font-bold text-lg">Add from question bank</h2>
          <input aria-label="Search available questions" className={input} placeholder="Search available questions" value={search} onChange={e => setSearch(e.target.value)} />
          {bankError && <p role="alert" className="text-sm text-red-700">{bankError}</p>}
          <div className="max-h-80 overflow-y-auto space-y-2">{bankLoading ? <p className="text-sm text-slate-500">Loading questions…</p> : available.length ? available.map(q => <div key={q.id} className="border rounded-lg p-3 flex items-center justify-between gap-3"><p className="text-sm">{q.text}</p><button type="button" onClick={() => addQuestion(q)} aria-label={`Add question: ${q.text}`} className="shrink-0 text-blue-700 font-bold flex gap-1"><Plus className="w-4 h-4" />Add</button></div>) : <p className="text-sm text-slate-500">No available questions found.</p>}</div>
        </div>
        <button type="submit" className="rounded-lg bg-blue-800 text-white px-5 py-3 font-bold flex items-center gap-2"><Save className="w-4 h-4" />{saving ? 'Saving...' : 'Save changes'}</button>
      </fieldset>
    </form>
  </div>;
}
