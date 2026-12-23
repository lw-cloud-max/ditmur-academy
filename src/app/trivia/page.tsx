"use client";

import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { Lightbulb, Quote, Send, Loader2, Sparkles, CheckCircle2, Trophy, Clock, BrainCircuit, Shield } from 'lucide-react';

type ServerQuestion = { q: string; options: string[] };
type Broadcast = { id: string; subject: string; section: string; fact: string; quote: string; questions: ServerQuestion[];
  questionCount: number; createdAt: string; attempt: { score: number; total: number } | null };
type Preview = { fact: string; quote: string; questions: { q: string; options: string[]; answer: number }[] };
type BoardRow = { studentId: string; name: string; className: string; score: number; total: number; completedAt: string };
type Board = { broadcast: { id: string; subject: string; section: string; sectionLabel: string; createdAt: string };
  audienceCount: number; playedCount: number; perfectCount: number; rows: BoardRow[];
  notPlayed: { studentId: string; name: string; className: string }[] };

const SUBJECTS = [
  { value: 'Science', label: 'Science & Nature' },
  { value: 'History', label: 'World History' },
  { value: 'Literature', label: 'Literature & Arts' },
  { value: 'Mathematics', label: 'Mathematics' },
  { value: 'Geography', label: 'Geography' }
];
const SECTIONS = [
  { value: 'ALL', label: 'Whole school' },
  { value: 'PRIMARY', label: 'Primary section' },
  { value: 'SECONDARY', label: 'Secondary section' }
];
const sectionLabel = (value: string) => SECTIONS.find(item => item.value === value)?.label ?? 'Whole school';
const QUIZ_SECONDS = 60;

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export default function TriviaPage() {
  const { data: session } = useSession();
  const userRole = session?.user?.role;
  const isStudent = userRole === 'STUDENT';
  const isStaff = userRole === 'STAFF' || userRole === 'ADMIN';

  // --- SHARED ---
  const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
  const [loadingBroadcast, setLoadingBroadcast] = useState(true);

  // --- TEACHER STATE ---
  const [subject, setSubject] = useState('Science');
  const [section, setSection] = useState('ALL');
  const [generating, setGenerating] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [broadcasting, setBroadcasting] = useState(false);
  const [notice, setNotice] = useState('');
  const [teacherError, setTeacherError] = useState('');
  const [board, setBoard] = useState<Board | null>(null);

  // --- STUDENT STATE ---
  const [challenge, setChallenge] = useState<{ q: string; options: string[]; original: number[] }[] | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState(QUIZ_SECONDS);
  const [phase, setPhase] = useState<'idle' | 'running' | 'submitting' | 'result'>('idle');
  const [result, setResult] = useState<{ score: number; total: number; best: number; perfect: boolean } | null>(null);

  const refreshBroadcast = useCallback(async () => {
    try {
      const res = await fetch('/api/trivia', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json.success) setBroadcast(json.data);
    } catch { /* empty state stays */ }
    finally { setLoadingBroadcast(false); }
  }, []);
  useEffect(() => {
    // Deferred so no state update runs synchronously inside the effect body.
    const id = setTimeout(() => { void refreshBroadcast(); }, 0);
    return () => clearTimeout(id);
  }, [refreshBroadcast]);

  // --- TEACHER HANDLERS ---
  const loadBoard = useCallback(async (broadcastId: string) => {
    try {
      const res = await fetch(`/api/trivia/results?broadcastId=${encodeURIComponent(broadcastId)}`);
      const json = await res.json();
      if (res.ok && json.success) setBoard(json.data);
    } catch { /* board stays hidden */ }
  }, []);

  const handleGenerate = async () => {
    setGenerating(true); setNotice(''); setTeacherError('');
    try {
      const res = await fetch('/api/ai/trivia', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject, section }) });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Generation failed');
      setPreview(json.data);
    } catch (cause) {
      setTeacherError(cause instanceof Error ? cause.message : 'Failed to generate trivia');
    } finally { setGenerating(false); }
  };

  const handleBroadcast = async () => {
    if (!preview) return;
    setBroadcasting(true); setNotice(''); setTeacherError('');
    try {
      const res = await fetch('/api/trivia', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject, section, fact: preview.fact, quote: preview.quote, questions: preview.questions }) });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Broadcast failed');
      setNotice(json.message || 'Trivia broadcast is live.');
      setPreview(null);
      await refreshBroadcast();
    } catch (cause) {
      setTeacherError(cause instanceof Error ? cause.message : 'Could not broadcast trivia');
    } finally { setBroadcasting(false); }
  };

  useEffect(() => {
    if (!isStaff || !broadcast) return;
    const id = setTimeout(() => { void loadBoard(broadcast.id); }, 0);
    return () => clearTimeout(id);
  }, [isStaff, broadcast, loadBoard]);

  // --- STUDENT HANDLERS ---
  const startQuiz = () => {
    if (!broadcast) return;
    // Shuffle is cosmetic only: we submit the ORIGINAL option indices so the
    // server can grade against the stored answers it never sent us.
    const mixed = shuffled(broadcast.questions.map(item => {
      const order = shuffled([0, 1, 2, 3]);
      return { q: item.q, options: order.map(slot => item.options[slot]), original: order };
    }));
    setChallenge(mixed);
    setAnswers(Array(mixed.length).fill(-1));
    setCurrentQuestion(0);
    setSelectedSlot(null);
    setTimeLeft(QUIZ_SECONDS);
    setResult(null);
    setPhase('running');
  };

  const submitAttempt = useCallback(async (finalAnswers: number[]) => {
    if (!broadcast) return;
    setPhase('submitting');
    try {
      const res = await fetch('/api/trivia/attempt', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ broadcastId: broadcast.id, answers: finalAnswers }) });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not record your attempt');
      setResult(json.data);
      setPhase('result');
      await refreshBroadcast();
    } catch {
      setPhase('idle');
    }
  }, [broadcast, refreshBroadcast]);

  useEffect(() => {
    if (phase !== 'running') return;
    if (timeLeft <= 0) {
      const id = setTimeout(() => { void submitAttempt(answers); }, 0);
      return () => clearTimeout(id);
    }
    const timer = setTimeout(() => setTimeLeft(value => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [phase, timeLeft, answers, submitAttempt]);

  const pickAnswer = (slot: number) => {
    if (!challenge || selectedSlot !== null) return;
    setSelectedSlot(slot);
    const next = [...answers];
    next[currentQuestion] = challenge[currentQuestion].original[slot];
    setTimeout(() => {
      setAnswers(next);
      setSelectedSlot(null);
      if (currentQuestion < challenge.length - 1) setCurrentQuestion(currentQuestion + 1);
      else void submitAttempt(next);
    }, 350);
  };

  // --- STUDENT VIEW ---
  if (isStudent) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto pb-32 animation-fade-in">
        <div className="bg-[#0A192F] rounded-3xl p-8 relative overflow-hidden shadow-lg text-white">
          <div className="absolute top-0 right-0 w-64 h-64 bg-[#FFD700] rounded-full blur-3xl opacity-20 -mr-20 -mt-20"></div>
          <div className="relative z-10 flex items-center gap-4">
            <div className="p-4 bg-white/10 rounded-2xl backdrop-blur-sm">
              <BrainCircuit className="w-10 h-10 text-[#FFD700]" />
            </div>
            <div>
              <h1 className="text-3xl font-black tracking-tight">Daily Trivia Challenge</h1>
              <p className="text-blue-200 mt-1">Test your knowledge, beat the clock, and earn the Trivia Master badge!</p>
            </div>
          </div>
        </div>

        {loadingBroadcast && <div className="p-12 flex justify-center"><Loader2 className="animate-spin text-blue-700" /></div>}

        {!loadingBroadcast && !broadcast && (
          <div className="bg-white p-12 rounded-3xl border border-slate-200 shadow-sm text-center">
            <Shield className="w-20 h-20 text-[#0033A0] mx-auto mb-6 opacity-20" />
            <h2 className="text-2xl font-bold text-slate-900 mb-2">No trivia broadcast yet</h2>
            <p className="text-slate-500 max-w-md mx-auto">Your teachers have not published today&apos;s challenge yet. Check back after the next broadcast — a fresh set of 10 questions arrives with every broadcast.</p>
          </div>
        )}

        {!loadingBroadcast && broadcast && phase === 'idle' && (
          <>
            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm space-y-4">
              <p className="text-xs font-bold uppercase tracking-wider text-[#0033A0]">Live broadcast · {broadcast.subject} · {sectionLabel(broadcast.section)} · {new Date(broadcast.createdAt).toLocaleDateString()}</p>
              <p className="flex items-start gap-3 text-slate-700"><Lightbulb className="h-5 w-5 shrink-0 text-amber-500 mt-0.5" />{broadcast.fact}</p>
              <p className="flex items-start gap-3 text-slate-600 italic"><Quote className="h-5 w-5 shrink-0 text-[#0033A0] mt-0.5" />{broadcast.quote}</p>
              {broadcast.attempt && <p className="text-sm font-bold text-emerald-700">Your best score on this broadcast: {broadcast.attempt.score}/{broadcast.attempt.total}. Play again to beat it!</p>}
            </div>
            <div className="bg-white p-12 rounded-3xl border border-slate-200 shadow-sm text-center">
              <Shield className="w-20 h-20 text-[#0033A0] mx-auto mb-6 opacity-20" />
              <h2 className="text-2xl font-bold text-slate-900 mb-2">Ready for today&apos;s challenge?</h2>
              <p className="text-slate-500 mb-8 max-w-md mx-auto">You have {QUIZ_SECONDS} seconds to answer {broadcast.questionCount} questions from the live broadcast. Get a perfect score to unlock today&apos;s badge.</p>
              <button onClick={startQuiz} className="bg-[#0033A0] text-white px-8 py-4 rounded-xl font-bold text-lg hover:bg-[#002277] transition-all hover:shadow-lg hover:-translate-y-1">
                Start Quiz Now
              </button>
            </div>
          </>
        )}

        {!loadingBroadcast && broadcast && challenge && (phase === 'running' || phase === 'submitting') && (
          <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
            <div className="flex justify-between items-center mb-8 pb-6 border-b border-slate-100">
              <span className="text-sm font-bold text-slate-400 uppercase tracking-wider">Question {currentQuestion + 1} of {challenge.length}</span>
              <div className={`flex items-center gap-2 px-4 py-2 rounded-lg font-bold ${timeLeft <= 10 ? 'bg-red-50 text-red-600 animate-pulse' : 'bg-blue-50 text-[#0033A0]'}`}>
                <Clock className="w-5 h-5" />
                <span className="text-lg">{Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}</span>
              </div>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-8">{challenge[currentQuestion].q}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {challenge[currentQuestion].options.map((opt, idx) => (
                <button key={idx} disabled={selectedSlot !== null || phase === 'submitting'} onClick={() => pickAnswer(idx)}
                  className={`p-5 rounded-xl border-2 text-left font-semibold transition-all ${selectedSlot === idx ? 'border-[#0033A0] bg-blue-50 text-[#0033A0]' : 'border-slate-200 hover:border-[#0033A0] hover:bg-blue-50 text-slate-700'}`}>
                  <span className="inline-block w-8 h-8 text-center leading-8 rounded-lg bg-white shadow-sm border border-slate-200 mr-3 text-slate-500">
                    {String.fromCharCode(65 + idx)}
                  </span>
                  {opt}
                </button>
              ))}
            </div>
            {phase === 'submitting' && <p className="mt-6 text-center text-sm font-bold text-slate-500">Marking your answers…</p>}
          </div>
        )}

        {phase === 'result' && result && (
          <div className="bg-white p-12 rounded-3xl border border-slate-200 shadow-sm text-center animation-fade-in">
            {result.perfect ? (
              <div className="mb-6 relative inline-block">
                <div className="absolute inset-0 bg-yellow-400 blur-2xl opacity-40 rounded-full animate-pulse"></div>
                <Trophy className="w-24 h-24 text-[#FFD700] mx-auto relative z-10" />
              </div>
            ) : (
              <BrainCircuit className="w-20 h-20 text-slate-300 mx-auto mb-6" />
            )}
            <h2 className="text-3xl font-black text-slate-900 mb-2">{result.perfect ? 'Perfect Score!' : 'Quiz Complete!'}</h2>
            <p className="text-slate-500 mb-4 text-lg">You scored <span className="font-bold text-[#0033A0]">{result.score}</span> out of {result.total}</p>
            <p className="text-sm font-bold text-emerald-700 mb-8">Best on this broadcast: {result.best}/{result.total}</p>
            {result.perfect && (
              <div className="inline-flex items-center gap-2 bg-yellow-50 border border-yellow-200 text-yellow-800 px-6 py-3 rounded-xl font-bold mb-8">
                <Sparkles className="w-5 h-5" /> Trivia Master badge unlocked for today!
              </div>
            )}
            <div><button onClick={() => { setPhase('idle'); setChallenge(null); }} className="bg-[#0033A0] text-white px-8 py-4 rounded-xl font-bold text-lg hover:bg-[#002277] transition-all">Back to challenge home</button></div>
          </div>
        )}
      </div>
    );
  }

  // --- TEACHER / ADMIN VIEW ---
  if (isStaff) {
    return (
      <div className="space-y-6 max-w-3xl mx-auto pb-32 animation-fade-in">
        <header>
          <h1 className="text-3xl font-black text-slate-900 flex items-center gap-3"><Lightbulb className="text-[#0033A0]" /> Daily Trivia & Facts</h1>
          <p className="mt-1 text-slate-600">Generate a subject-specific trivia set and broadcast it. The latest broadcast is the live challenge for every student.</p>
        </header>

        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 flex items-start gap-2"><CheckCircle2 className="h-5 w-5 shrink-0" />{notice}</p>}
        {teacherError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{teacherError}</p>}

        <section className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
          <h2 className="font-bold text-slate-900 flex items-center gap-2"><Sparkles className="h-5 w-5 text-[#0033A0]" /> Content Generator</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="trivia-subject" className="block text-sm font-bold uppercase tracking-wide text-slate-700 mb-2">Subject Area</label>
              <select id="trivia-subject" value={subject} onChange={event => { setSubject(event.target.value); setPreview(null); }}
                className="w-full min-h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 font-semibold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#0033A0]/10">
                {SUBJECTS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="trivia-section" className="block text-sm font-bold uppercase tracking-wide text-slate-700 mb-2">Audience</label>
              <select id="trivia-section" value={section} onChange={event => { setSection(event.target.value); setPreview(null); }}
                className="w-full min-h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 font-semibold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#0033A0]/10">
                {SECTIONS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </div>
          </div>
          <p className="text-xs text-slate-500">Primary broadcasts use age-appropriate questions; whole-school sets mix both difficulty levels.</p>
          <button onClick={handleGenerate} disabled={generating}
            className="w-full min-h-14 rounded-xl bg-[#0033A0] text-white font-bold text-lg hover:bg-[#002277] disabled:opacity-60 flex items-center justify-center gap-2">
            {generating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Lightbulb className="h-5 w-5" />} {generating ? 'Generating…' : 'Generate New Content'}
          </button>
        </section>

        {preview && (
          <section className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
            <h2 className="font-bold text-slate-900">Preview — {subject} · {sectionLabel(section)}</h2>
            <p className="flex items-start gap-3 text-slate-700"><Lightbulb className="h-5 w-5 shrink-0 text-amber-500 mt-0.5" />{preview.fact}</p>
            <p className="flex items-start gap-3 text-slate-600 italic"><Quote className="h-5 w-5 shrink-0 text-[#0033A0] mt-0.5" />{preview.quote}</p>
            <ol className="space-y-2 text-sm text-slate-700 list-decimal list-inside">
              {preview.questions.slice(0, 3).map((item, index) => <li key={index}>{item.q}</li>)}
            </ol>
            <p className="text-xs font-bold text-slate-500">…{preview.questions.length} questions in total. Students see shuffled options and are graded server-side.</p>
            <button onClick={handleBroadcast} disabled={broadcasting}
              className="w-full min-h-14 rounded-xl bg-emerald-600 text-white font-bold text-lg hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-2">
              {broadcasting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />} {broadcasting ? 'Broadcasting…' : `Broadcast to ${sectionLabel(section).toLowerCase()}`}
            </button>
          </section>
        )}

        <section className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6">
          <h2 className="font-bold text-slate-900 mb-3">Live broadcast</h2>
          {loadingBroadcast && <p className="text-sm text-slate-500">Loading…</p>}
          {!loadingBroadcast && !broadcast && <p className="text-sm text-slate-500">Nothing broadcast yet. Generate a set above and broadcast it.</p>}
          {!loadingBroadcast && broadcast && (
            <div className="space-y-1 text-sm text-slate-700">
              <p><span className="font-bold">Subject:</span> {broadcast.subject}</p>
              <p><span className="font-bold">Audience:</span> {sectionLabel(broadcast.section)}</p>
              <p><span className="font-bold">Published:</span> {new Date(broadcast.createdAt).toLocaleString()}</p>
              <p><span className="font-bold">Questions:</span> {broadcast.questionCount}</p>
              <p className="text-slate-500">{broadcast.fact}</p>
            </div>
          )}
        </section>

        {board && broadcast && board.broadcast.id === broadcast.id && (
          <section className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-bold text-slate-900 flex items-center gap-2"><Trophy className="h-5 w-5 text-amber-500" /> Participation &amp; results</h2>
              <button onClick={() => { void loadBoard(broadcast.id); }}
                className="text-xs font-bold text-[#0033A0] underline underline-offset-2">Refresh</button>
            </div>
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
                <p className="text-2xl font-black text-slate-900">{board.playedCount}<span className="text-base font-bold text-slate-400">/{board.audienceCount}</span></p>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Played</p>
              </div>
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3">
                <p className="text-2xl font-black text-amber-700">{board.perfectCount}</p>
                <p className="text-xs font-bold uppercase tracking-wide text-amber-600">Perfect 10/10</p>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
                <p className="text-2xl font-black text-slate-900">{board.notPlayed.length}</p>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Not played yet</p>
              </div>
            </div>
            {board.rows.length > 0 && (
              <ol className="space-y-1 text-sm text-slate-700">
                {board.rows.map((row, index) => (
                  <li key={row.studentId} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                    <span className="font-semibold">{index + 1}. {row.name} <span className="text-xs font-normal text-slate-500">· {row.className}</span></span>
                    <span className={`font-black ${row.score === row.total ? 'text-amber-600' : 'text-slate-900'}`}>{row.score}/{row.total}</span>
                  </li>
                ))}
              </ol>
            )}
            {board.rows.length === 0 && <p className="text-sm text-slate-500">No one has played this broadcast yet. Nudge your classes!</p>}
            {board.notPlayed.length > 0 && (
              <details className="text-sm text-slate-600">
                <summary className="cursor-pointer font-bold text-slate-700">Not played yet ({board.notPlayed.length})</summary>
                <ul className="mt-2 space-y-1">
                  {board.notPlayed.map(pupil => <li key={pupil.studentId}>{pupil.name} <span className="text-xs text-slate-400">· {pupil.className}</span></li>)}
                </ul>
              </details>
            )}
          </section>
        )}
      </div>
    );
  }

  return <div className="mx-auto max-w-3xl rounded-xl border bg-white p-6 text-slate-700">Daily trivia is available to students and teachers.</div>;
}
