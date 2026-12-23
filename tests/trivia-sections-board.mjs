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

test('sectionForLevel maps free-text class levels to sections', () => {
  assert.equal(triviaLib.sectionForLevel('Primary 3'), 'PRIMARY');
  assert.equal(triviaLib.sectionForLevel('primary 1'), 'PRIMARY');
  assert.equal(triviaLib.sectionForLevel('Nursery 2'), 'PRIMARY');
  assert.equal(triviaLib.sectionForLevel('JSS 2'), 'SECONDARY');
  assert.equal(triviaLib.sectionForLevel('SS 3'), 'SECONDARY');
  assert.equal(triviaLib.sectionForLevel('Creche'), 'EARLY');
  assert.equal(triviaLib.sectionForLevel(''), 'UNKNOWN');
  assert.equal(triviaLib.sectionForLevel(null), 'UNKNOWN');
});

test('bank pools are section-specific and whole-school sets mix 5/5', () => {
  for (const subject of ['Science', 'History', 'Literature', 'Mathematics', 'Geography']) {
    const primary = triviaLib.bankPool(subject, 'PRIMARY');
    const secondary = triviaLib.bankPool(subject, 'SECONDARY');
    assert.equal(primary.length, 12);
    assert.equal(secondary.length, 12);
    const primarySet = new Set(primary.map(item => item.q));
    const secondarySet = new Set(secondary.map(item => item.q));
    assert.equal(primarySet.size, 12);
    for (const question of primarySet) assert.equal(secondarySet.has(question), false);
    const primaryOnly = triviaLib.sampleBankQuestions(subject, 'PRIMARY');
    assert.equal(primaryOnly.length, 10);
    assert.ok(primaryOnly.every(item => primarySet.has(item.q)));
    const secondaryOnly = triviaLib.sampleBankQuestions(subject, 'SECONDARY');
    assert.ok(secondaryOnly.every(item => secondarySet.has(item.q)));
    const mixed = triviaLib.sampleBankQuestions(subject, 'ALL');
    assert.equal(mixed.length, 10);
    assert.equal(mixed.filter(item => primarySet.has(item.q)).length, 5);
    assert.equal(mixed.filter(item => secondarySet.has(item.q)).length, 5);
  }
});

test('AI prompt is tuned to the audience section', () => {
  assert.match(triviaLib.buildTriviaPrompt('Science', 'PRIMARY'), /6-11/);
  assert.match(triviaLib.buildTriviaPrompt('Science', 'SECONDARY'), /11-17/);
  assert.match(triviaLib.buildTriviaPrompt('Science', 'ALL'), /whole school/i);
});

function makeDb() {
  const broadcasts = [];
  const attemptRows = [];
  const students = [
    { id: 'stu-p', firstName: 'Pria', lastName: 'Primary', class: { name: 'Primary 3A', level: 'Primary 3' } },
    { id: 'stu-s', firstName: 'Sek', lastName: 'Secondary', class: { name: 'JSS 2A', level: 'JSS 2' } },
    { id: 'stu-c', firstName: 'Cre', lastName: 'Creche', class: { name: 'Creche', level: 'Creche' } },
    { id: 'stu-n', firstName: 'No', lastName: 'Class', class: null }
  ];
  return {
    broadcasts, attemptRows, students,
    prisma: {
      student: {
        findUnique: async ({ where }) => students.find(row => row.id === where.id) || null,
        findMany: async () => students
      },
      triviaBroadcast: {
        findFirst: async (args = {}) => {
          let rows = [...broadcasts];
          if (args.where?.OR) rows = rows.filter(row => args.where.OR.some(clause => row.section === clause.section));
          if (args.where?.id) rows = rows.filter(row => row.id === args.where.id);
          if (args.orderBy?.createdAt === 'desc') rows.sort((a, b) => b.createdAt - a.createdAt);
          return rows[0] || null;
        },
        create: async ({ data }) => {
          const row = { ...data, id: `bc-${broadcasts.length + 1}`, createdAt: new Date(Date.now() + broadcasts.length * 1000) };
          broadcasts.push(row);
          return row;
        }
      },
      triviaAttempt: {
        findUnique: async ({ where }) => attemptRows.find(row => row.studentId === where.studentId_broadcastId.studentId && row.broadcastId === where.studentId_broadcastId.broadcastId) || null,
        findMany: async ({ where }) => attemptRows.filter(row => row.broadcastId === where.broadcastId),
        upsert: async ({ create }) => { attemptRows.push({ ...create }); return create; }
      }
    }
  };
}

const route = (file, session, db) => load(file, {
  'next/server': next, '@/auth': { auth: async () => session }, '@/lib/prisma': { prisma: db }, '@/lib/trivia': triviaLib
});
const post = (url, body) => new Request(`https://ditmur.test${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const teacher = { user: { id: 'staff-1', role: 'STAFF' } };
const pupil = id => ({ user: { id, role: 'STUDENT' } });
const publish = (db, section, subject = 'Science') => route('src/app/api/trivia/route.ts', teacher, db.prisma)
  .POST(post('/api/trivia', { subject, section, fact: 'Fact', quote: 'Quote', questions: QUESTIONS }));

test('publishing stores the audience section and rejects unknown ones', async () => {
  const db = makeDb();
  const primary = await publish(db, 'PRIMARY');
  const primaryJson = await primary.json();
  assert.equal(primary.status, 200);
  assert.equal(db.broadcasts[0].section, 'PRIMARY');
  assert.match(primaryJson.message, /primary section/);
  const omitted = await publish(db, '');
  assert.equal(omitted.status, 200);
  assert.equal(db.broadcasts[1].section, 'ALL');
  const bogus = await publish(db, 'MIDDLE');
  assert.equal(bogus.status, 400);
});

test('pupils only see broadcasts aimed at their section', async () => {
  const db = makeDb();
  await publish(db, 'PRIMARY');   // bc-1
  await publish(db, 'SECONDARY'); // bc-2, newer
  const primaryPupil = await route('src/app/api/trivia/route.ts', pupil('stu-p'), db.prisma).GET(new Request('https://ditmur.test/api/trivia'));
  assert.equal((await primaryPupil.json()).data.id, 'bc-1');
  const secondaryPupil = await route('src/app/api/trivia/route.ts', pupil('stu-s'), db.prisma).GET(new Request('https://ditmur.test/api/trivia'));
  assert.equal((await secondaryPupil.json()).data.id, 'bc-2');
  const creche = await route('src/app/api/trivia/route.ts', pupil('stu-c'), db.prisma).GET(new Request('https://ditmur.test/api/trivia'));
  assert.equal((await creche.json()).data, null);
  const staff = await route('src/app/api/trivia/route.ts', teacher, db.prisma).GET(new Request('https://ditmur.test/api/trivia'));
  assert.equal((await staff.json()).data.id, 'bc-2');
  await publish(db, 'ALL'); // bc-3 reaches everyone, including early years
  const crecheAfterAll = await route('src/app/api/trivia/route.ts', pupil('stu-c'), db.prisma).GET(new Request('https://ditmur.test/api/trivia'));
  assert.equal((await crecheAfterAll.json()).data.id, 'bc-3');
});

test('results board is staff-only and counts each broadcast’s own audience', async () => {
  const db = makeDb();
  await publish(db, 'SECONDARY');
  db.attemptRows.push({ studentId: 'stu-s', broadcastId: 'bc-1', score: 10, total: 10, completedAt: new Date() });
  const forbidden = await route('src/app/api/trivia/results/route.ts', pupil('stu-s'), db.prisma).GET(new Request('https://ditmur.test/api/trivia/results'));
  assert.equal(forbidden.status, 403);
  const board = await route('src/app/api/trivia/results/route.ts', teacher, db.prisma).GET(new Request('https://ditmur.test/api/trivia/results?broadcastId=bc-1'));
  const json = await board.json();
  assert.equal(json.data.audienceCount, 1);
  assert.equal(json.data.playedCount, 1);
  assert.equal(json.data.perfectCount, 1);
  assert.equal(json.data.rows[0].name, 'Sek Secondary');
  assert.equal(json.data.notPlayed.length, 0);

  await publish(db, 'PRIMARY'); // bc-2, nobody played
  const primaryBoard = await route('src/app/api/trivia/results/route.ts', teacher, db.prisma).GET(new Request('https://ditmur.test/api/trivia/results?broadcastId=bc-2'));
  const primaryJson = await primaryBoard.json();
  assert.equal(primaryJson.data.audienceCount, 1);
  assert.equal(primaryJson.data.playedCount, 0);
  assert.equal(primaryJson.data.notPlayed[0].name, 'Pria Primary');

  await publish(db, 'ALL'); // bc-3 audience is every pupil
  const allBoard = await route('src/app/api/trivia/results/route.ts', teacher, db.prisma).GET(new Request('https://ditmur.test/api/trivia/results?broadcastId=bc-3'));
  assert.equal((await allBoard.json()).data.audienceCount, 4);
});

test('results default to the latest broadcast and rank scores descending', async () => {
  const db = makeDb();
  await publish(db, 'ALL'); // bc-1
  await publish(db, 'ALL'); // bc-2, latest
  db.attemptRows.push({ studentId: 'stu-p', broadcastId: 'bc-2', score: 6, total: 10, completedAt: new Date() });
  db.attemptRows.push({ studentId: 'stu-s', broadcastId: 'bc-2', score: 9, total: 10, completedAt: new Date() });
  db.attemptRows.push({ studentId: 'stu-s', broadcastId: 'bc-1', score: 2, total: 10, completedAt: new Date() });
  const response = await route('src/app/api/trivia/results/route.ts', teacher, db.prisma).GET(new Request('https://ditmur.test/api/trivia/results'));
  const json = await response.json();
  assert.equal(json.data.broadcast.id, 'bc-2');
  assert.deepEqual(json.data.rows.map(row => row.score), [9, 6]);
  assert.equal(json.data.playedCount, 2);
  assert.equal(json.data.notPlayed.length, 2);
});

test('teacher UI exposes the audience selector and participation board', () => {
  const page = fs.readFileSync('src/app/trivia/page.tsx', 'utf8');
  assert.match(page, /id="trivia-section"/);
  assert.match(page, /fetch\(`\/api\/trivia\/results/);
  assert.match(page, /Not played yet/);
  assert.match(page, /Broadcast to \$\{sectionLabel\(section\)/);
  assert.match(page, /Perfect 10\/10/);
});
