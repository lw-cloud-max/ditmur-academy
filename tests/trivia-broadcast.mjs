import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import fs from 'node:fs';

function load(file, deps) {
  const source = fs.readFileSync(file, 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', js)(name => {
    if (name in deps) return deps[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, mod, mod.exports);
  return mod.exports;
}

const next = { NextResponse: { json: (body, init) => Response.json(body, init) } };
const triviaLib = load('src/lib/trivia.ts', {});
const QUESTIONS = triviaLib.sampleBankQuestions('Science');

test('bank sampler yields ten valid unique questions for every subject', () => {
  for (const subject of ['Science', 'History', 'Literature', 'Mathematics', 'Geography']) {
    const questions = triviaLib.sampleBankQuestions(subject);
    assert.equal(questions.length, 10);
    assert.equal(new Set(questions.map(item => item.q)).size, 10);
    for (const item of questions) {
      assert.equal(item.options.length, 4);
      assert.ok(item.answer >= 0 && item.answer <= 3);
    }
  }
});

test('validator rejects malformed AI output and accepts a clean set', () => {
  const good = { fact: 'F', quote: 'Q', questions: QUESTIONS };
  assert.ok(triviaLib.validateTriviaContent(good));
  assert.equal(triviaLib.validateTriviaContent({ ...good, questions: QUESTIONS.slice(0, 9) }), null);
  assert.equal(triviaLib.validateTriviaContent({ ...good, fact: '' }), null);
  const badOptions = { ...good, questions: QUESTIONS.map(item => ({ ...item, options: item.options.slice(0, 3) })) };
  assert.equal(triviaLib.validateTriviaContent(badOptions), null);
  const badAnswer = { ...good, questions: QUESTIONS.map(item => ({ ...item, answer: 4 })) };
  assert.equal(triviaLib.validateTriviaContent(badAnswer), null);
  assert.equal(triviaLib.validateTriviaContent('nope'), null);
});

test('grading happens against stored answers and strips them from clients', () => {
  assert.equal(triviaLib.gradeTrivia(QUESTIONS, QUESTIONS.map(item => item.answer)), 10);
  assert.equal(triviaLib.gradeTrivia(QUESTIONS, QUESTIONS.map(() => 0)) >= 0, true);
  assert.equal(triviaLib.gradeTrivia(QUESTIONS, [1, 2]), null);
  const stripped = triviaLib.stripAnswers(QUESTIONS);
  assert.equal('answer' in stripped[0], false);
});

function makeDb() {
  const broadcasts = [{ id: 'bc-1', subject: 'Science', fact: 'Live fact', quote: 'Live quote', questions: QUESTIONS, createdAt: new Date() }];
  const attemptRows = [];
  return {
    broadcasts, attemptRows,
    prisma: {
      triviaBroadcast: {
        findFirst: async () => broadcasts[0] || null,
        findUnique: async ({ where }) => broadcasts.find(row => row.id === where.id) || null,
        create: async ({ data }) => { const row = { ...data, id: 'bc-new', createdAt: new Date() }; broadcasts.unshift(row); return row; }
      },
      student: { findUnique: async () => null },
      triviaAttempt: {
        findUnique: async ({ where }) => attemptRows.find(row => row.studentId === where.studentId_broadcastId.studentId && row.broadcastId === where.studentId_broadcastId.broadcastId) || null,
        upsert: async ({ where, create, update }) => {
          const key = where.studentId_broadcastId;
          const existing = attemptRows.find(row => row.studentId === key.studentId && row.broadcastId === key.broadcastId);
          if (existing) { Object.assign(existing, update || {}); return existing; }
          attemptRows.push({ ...create });
          return create;
        }
      }
    }
  };
}
const triviaRoute = (session, db) => load('src/app/api/trivia/route.ts', {
  'next/server': next, '@/auth': { auth: async () => session }, '@/lib/prisma': { prisma: db }, '@/lib/trivia': triviaLib
});
const attemptRoute = (session, db) => load('src/app/api/trivia/attempt/route.ts', {
  'next/server': next, '@/auth': { auth: async () => session }, '@/lib/prisma': { prisma: db }, '@/lib/trivia': triviaLib
});
const post = (url, body) => new Request(`https://ditmur.test${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const teacher = { user: { id: 'staff-1', role: 'STAFF' } };
const student = { user: { id: 'stu-1', role: 'STUDENT' } };

test('broadcast persists for staff and is forbidden for everyone else', async () => {
  const db = makeDb();
  const payload = { subject: 'Science', fact: 'New fact', quote: 'New quote', questions: QUESTIONS };
  const created = await triviaRoute(teacher, db.prisma).POST(post('/api/trivia', payload));
  const createdJson = await created.json();
  assert.equal(created.status, 200);
  assert.equal(db.broadcasts[0].fact, 'New fact');
  assert.equal(db.broadcasts[0].createdById, 'staff-1');
  assert.match(createdJson.message, /live/i);
  const forbidden = await triviaRoute(student, db.prisma).POST(post('/api/trivia', payload));
  assert.equal(forbidden.status, 403);
  const malformed = await triviaRoute(teacher, db.prisma).POST(post('/api/trivia', { ...payload, questions: QUESTIONS.slice(0, 4) }));
  assert.equal(malformed.status, 400);
});

test('students receive the live broadcast with answers stripped', async () => {
  const db = makeDb();
  const response = await triviaRoute(student, db.prisma).GET(new Request('https://ditmur.test/api/trivia'));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.data.subject, 'Science');
  assert.equal(json.data.questions.length, 10);
  assert.equal('answer' in json.data.questions[0], false);
  assert.equal(JSON.stringify(json.data).includes('"answer"'), false);
});

test('attempts are graded server-side and keep the best score', async () => {
  const db = makeDb();
  const perfect = await attemptRoute(student, db.prisma).POST(post('/api/trivia/attempt', { broadcastId: 'bc-1', answers: QUESTIONS.map(item => item.answer) }));
  const perfectJson = await perfect.json();
  assert.equal(perfect.status, 200);
  assert.equal(perfectJson.data.score, 10);
  assert.equal(perfectJson.data.perfect, true);
  const worse = await attemptRoute(student, db.prisma).POST(post('/api/trivia/attempt', { broadcastId: 'bc-1', answers: QUESTIONS.map((item, i) => (i === 0 ? (item.answer + 1) % 4 : item.answer)) }));
  const worseJson = await worse.json();
  assert.equal(worseJson.data.score, 9);
  assert.equal(worseJson.data.best, 10);
  const short = await attemptRoute(student, db.prisma).POST(post('/api/trivia/attempt', { broadcastId: 'bc-1', answers: [1] }));
  assert.equal(short.status, 400);
  const notStudent = await attemptRoute(teacher, db.prisma).POST(post('/api/trivia/attempt', { broadcastId: 'bc-1', answers: QUESTIONS.map(item => item.answer) }));
  assert.equal(notStudent.status, 403);
});

test('generation falls back to the bank with a full question set when AI is off', async () => {
  const ai = load('src/app/api/ai/trivia/route.ts', {
    'next/server': next,
    '@/lib/ai-config': { createOpenAIClient: () => null, getAIModel: () => 'model', isAIConfigured: () => false },
    '@/lib/trivia': triviaLib
  });
  const response = await ai.POST(post('/api/ai/trivia', { subject: 'Geography' }));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.source, 'bank');
  assert.equal(json.data.questions.length, 10);
  assert.ok(json.data.fact.length > 10);
  const badSubject = await ai.POST(post('/api/ai/trivia', { subject: 'Astrology' }));
  assert.equal(badSubject.status, 400);
});

test('trivia page is wired to the broadcast APIs, not a hardcoded quiz', () => {
  const page = fs.readFileSync('src/app/trivia/page.tsx', 'utf8');
  assert.equal(page.includes('Mock AI Generated Quiz Questions'), false);
  assert.equal(page.includes('What is the capital of Nigeria?'), false);
  assert.match(page, /fetch\('\/api\/trivia'/);
  assert.match(page, /fetch\('\/api\/trivia\/attempt'/);
  assert.match(page, /fetch\('\/api\/ai\/trivia'/);
  assert.match(page, /No trivia broadcast yet/);
});
