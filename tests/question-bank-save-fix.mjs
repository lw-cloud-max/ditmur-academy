import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

function loadRoute(file, dependencies) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true
  } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    if (name in dependencies) return dependencies[name];
    throw Error(`Unexpected dependency: ${name}`);
  }, mod, mod.exports);
  return mod.exports;
}

const nextServer = { NextResponse: { json: (body, options) => Response.json(body, options) } };
const post = (route, body) => route.POST(new Request('https://school.test/api/question-bank', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
}));
const put = (route, body) => route.PUT(new Request('https://school.test/api/question-bank', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
}));

function bankFixture({ maxNumber = 7, createImpl } = {}) {
  const state = { created: null, bulk: null };
  const route = loadRoute('src/app/api/question-bank/route.ts', {
    'next/server': nextServer,
    '@/auth': { auth: async () => ({ user: { role: 'ADMIN', id: 'admin-1' } }) },
    '@/lib/prisma': { prisma: { examQuestionBank: {
      findFirst: async () => (maxNumber === null ? null : { questionNumber: maxNumber }),
      create: createImpl || (async input => { state.created = input.data; return { id: 'q-new', ...input.data }; }),
      createMany: async input => { state.bulk = input.data; return { count: input.data.length }; }
    } } }
  });
  return { route, state };
}

// The exact payload the fixed Add Question form sends: no questionNumber
// (the form has no such field), year null when blank.
const acceptancePayload = {
  text: 'What is the SI unit of force?',
  optionA: 'N', optionB: 'm/s', optionC: 'kg', optionD: 'J',
  correctAnswer: 'A', explanation: 'The SI unit of force is the newton (N).',
  topic: 'Units', difficulty: 'EASY',
  examType: 'JAMB', subject: 'Physics', year: null
};

test('manual Add Question saves without a questionNumber (blank year, next number assigned)', async () => {
  const { route, state } = bankFixture();
  const res = await post(route, acceptancePayload);
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(state.created.questionNumber, 8, 'next number after existing max 7');
  assert.equal(state.created.year, null);
  assert.equal(state.created.examType, 'JAMB');
  assert.equal(state.created.subject, 'Physics');
  assert.equal(state.created.correctAnswer, 'A');
  assert.equal(state.created.topic, 'Units');
  assert.equal(state.created.explanation, 'The SI unit of force is the newton (N).');
});

test('missing option returns a field-specific error naming Option B, not a generic message', async () => {
  const { route, state } = bankFixture();
  const res = await post(route, { ...acceptancePayload, optionB: '  ' });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.success, false);
  assert.equal(body.fields.optionB, 'Option B is required');
  assert.match(body.error, /Option B is required/);
  assert.doesNotMatch(body.error, /^Missing required fields$/);
  assert.equal(state.created, null, 'nothing was written');
});

test('invalid answer/year are named; year filled and title-case difficulty are accepted', async () => {
  const bad = bankFixture();
  const badRes = await post(bad.route, { ...acceptancePayload, correctAnswer: 'E', year: 'next year' });
  assert.equal(badRes.status, 400);
  const badBody = await badRes.json();
  assert.match(badBody.fields.correctAnswer, /A, B, C or D/);
  assert.match(badBody.fields.year, /Year/);

  const good = bankFixture({ maxNumber: null });
  const goodRes = await post(good.route, { ...acceptancePayload, year: '2024', difficulty: 'Easy', examType: 'jamb' });
  assert.equal(goodRes.status, 201);
  assert.equal(good.state.created.year, 2024);
  assert.equal(good.state.created.difficulty, 'EASY');
  assert.equal(good.state.created.examType, 'JAMB');
  assert.equal(good.state.created.questionNumber, 1, 'first question in an empty group is number 1');
});

test('an explicit duplicate questionNumber gets a named 409 instead of a generic failure', async () => {
  const { route } = bankFixture({ createImpl: async () => {
    const err = new Error('Unique constraint failed'); err.code = 'P2002'; throw err;
  } });
  const res = await post(route, { ...acceptancePayload, questionNumber: 8 });
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.match(body.fields.questionNumber, /already exists/);
});

test('bulk/AI import numbers per group and normalizes casing (the path AI generation uses)', async () => {
  const { route, state } = bankFixture();
  const res = await put(route, { questions: [
    { examType: 'JAMB', subject: 'Physics', text: 'Q1?', optionA: 'a', optionB: 'b', optionC: 'c', optionD: 'd', correctAnswer: 'b', difficulty: 'Easy' },
    { examType: 'JAMB', subject: 'Physics', text: 'Q2?', optionA: 'a', optionB: 'b', optionC: 'c', optionD: 'd', correctAnswer: 'C', difficulty: 'hard' },
    { examType: 'JAMB', subject: 'Physics', text: 'Broken?', optionA: 'a', correctAnswer: 'A' }
  ] });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.count, 2, 'incomplete row dropped instead of failing the batch');
  assert.deepEqual(state.bulk.map(q => q.questionNumber), [8, 9]);
  assert.deepEqual(state.bulk.map(q => q.correctAnswer), ['B', 'C']);
  assert.deepEqual(state.bulk.map(q => q.difficulty), ['EASY', 'HARD']);
});

test('student practice serves bank questions, hides answers, and reviews with the stored explanation', async () => {
  const bankRow = {
    id: 'bank-q1', examType: 'JAMB', subject: 'Physics', year: null, questionNumber: 8,
    text: 'What is the SI unit of force?', optionA: 'N', optionB: 'm/s', optionC: 'kg', optionD: 'J',
    correctAnswer: 'A', explanation: 'The SI unit of force is the newton (N).', topic: 'Units',
    difficulty: 'EASY', isActive: true, createdAt: new Date()
  };
  let savedAnswers = null;
  let sessionTotal = 0;
  const route = loadRoute('src/app/api/practice/route.ts', {
    'next/server': nextServer,
    '@/auth': { auth: async () => ({ user: { id: 'student-1', role: 'STUDENT' } }) },
    '@/lib/prisma': { prisma: {
      examQuestionBank: { findMany: async () => [bankRow] },
      practiceSession: {
        create: async input => { sessionTotal = input.data.totalQuestions; return { id: 'session-1' }; },
        findUnique: async () => ({ id: 'session-1', studentId: 'student-1', completed: false, examType: 'JAMB', subject: 'Physics', totalQuestions: sessionTotal }),
        update: async input => input.data
      },
      practiceAnswer: { createMany: async input => { savedAnswers = input.data; return { count: input.data.length }; } }
    } }
  });

  const startRes = await route.POST(new Request('https://school.test/api/practice', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ examType: 'JAMB', subject: 'Physics', numberOfQuestions: 5 })
  }));
  assert.equal(startRes.status, 201);
  const startBody = await startRes.json();
  const served = startBody.data.questions;
  assert.ok(served.some(q => q.id === 'bank-q1'), 'admin-saved bank question is served to the student');
  assert.ok(served.every(q => q.correctAnswer === undefined && q.explanation === undefined), 'answers/explanations stay hidden during practice');

  const submitRes = await route.PUT(new Request('https://school.test/api/practice', {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: 'session-1', answers: [{ questionId: 'bank-q1', selectedAnswer: 'A' }], timeTaken: 42 })
  }));
  assert.equal(submitRes.status, 200);
  assert.equal(savedAnswers.length, 1);
  assert.equal(savedAnswers[0].questionText, 'What is the SI unit of force?');
  assert.equal(savedAnswers[0].isCorrect, true);
  assert.equal(savedAnswers[0].explanation, 'The SI unit of force is the newton (N).', 'review shows the admin explanation');
});

test('frontend and practice wiring keep the fixed contract', () => {
  const page = fs.readFileSync('src/app/question-bank/page.tsx', 'utf8');
  assert.match(page, /Option B is required/, 'form names the missing field');
  assert.match(page, /noValidate/, 'custom validation runs instead of native bubbles');
  assert.match(page, /role="alert"/, 'errors render in an alert region');
  const bankRoute = fs.readFileSync('src/app/api/question-bank/route.ts', 'utf8');
  assert.doesNotMatch(bankRoute, /error: 'Missing required fields'/, 'generic message gone from the JAMB/WAEC/NECO bank API');
  const practiceRoute = fs.readFileSync('src/app/api/practice/route.ts', 'utf8');
  assert.match(practiceRoute, /getPracticeQuestions/, 'practice reads through the merged-pool helper');
  assert.match(practiceRoute, /prisma\.examQuestionBank\.findMany/, 'practice queries the question bank table');
});
