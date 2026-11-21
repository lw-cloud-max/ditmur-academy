const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const editPath = 'src/app/api/internal-exams-new/edit/route.ts';
function load(prisma, role = 'STAFF', origin = true) {
  const js = ts.transpileModule(fs.readFileSync(editPath, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  const deps = { 'next/server': { NextResponse: { json: (data, opts) => Response.json(data, opts) } },
    '@/auth': { auth: async () => role ? { user: { id: 'staff', role } } : null },
    '@/lib/prisma': { prisma }, '@/lib/request-origin': { isSameRequestOrigin: () => origin } };
  new Function('require', 'module', 'exports', js)(name => { if (!(name in deps)) throw Error(name); return deps[name]; }, mod, mod.exports);
  return mod.exports;
}
const q = { id: 'q1', text: 'Question?', optionA: 'one', optionB: 'two', optionC: 'three', optionD: 'four', correctAnswer: 'A' };
const payload = () => ({ id: 'exam1', title: 'Exam', description: '', durationMinutes: 30, totalMarks: 30, passingMarks: 10, startTime: null, endTime: null, shuffleQuestions: false, showResults: false, questions: [{ ...q }] });
const req = body => new Request('https://school.test/api/internal-exams-new/edit', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
function fixture(overrides = {}, bankClass = 'c1') {
 const events = []; const exam = { id: 'exam1', subjectId: 'math', classId: 'c1', totalMarks: 30, isActive: false, _count: { attempts: 0 }, questions: [{ ...q, marks: 7, questionBankId: 'oldbank' }], ...overrides };
 const tx = {
   $queryRaw: async () => { events.push('lock'); return []; },
   internalExamNew: { findUnique: async () => { events.push('read'); return exam; }, update: async x => events.push(['exam', x]) },
   class: { findUnique: async ({ where }) => ['c1', 'c2'].includes(where.id) ? { id: where.id } : null },
   internalQuestionBank: { findMany: async ({ where }) => where.id.in.map(id => ({ id, imageUrl: 'image', classId: bankClass })) },
   internalExamNewQuestion: { deleteMany: async x => events.push(['delete', x]), update: async x => events.push(['update', x]), create: async x => events.push(['create', x]) }
 };
 return { prisma: { $transaction: async fn => fn(tx) }, events, exam };
}
test('edit requires staff and same origin', async () => {
 const f = fixture(); assert.equal((await load(f.prisma, 'STUDENT').PUT(req(payload()))).status, 403);
 assert.equal((await load(f.prisma, 'STAFF', false).PUT(req(payload()))).status, 403);
 assert.equal(f.events.length, 0);
});
test('active exams and exams with attempts are protected after acquiring the exam lock', async () => {
 for (const flags of [{ isActive: true }, { _count: { attempts: 1 } }]) {
  const f = fixture(flags), res = await load(f.prisma).PUT(req(payload()));
  assert.equal(res.status, 409); assert.deepEqual(f.events, ['lock', 'read']);
 }
});
test('editing a draft preserves question IDs and marks when the set and total do not change', async () => {
 const f=fixture(), p=payload(); p.questions[0].text = 'Updated?';
 assert.equal((await load(f.prisma).PUT(req(p))).status, 200);
 const update=f.events.find(e => Array.isArray(e) && e[0] === 'update')[1];
 assert.equal(update.where.id, 'q1'); assert.equal(update.data.text, 'Updated?'); assert.equal(update.data.marks, 7);
 assert.deepEqual(f.events.slice(0,2), ['lock','read']);
});
test('add and remove changes redistribute marks and keeps bank image', async () => {
 const f=fixture(), p=payload(); p.questions.push({ bankId: 'new', text: 'New?', optionA: '1', optionB: '2', optionC: '3', optionD: '4', correctAnswer: 'B' });
 assert.equal((await load(f.prisma).PUT(req(p))).status, 200);
 assert.equal(f.events.find(e => Array.isArray(e) && e[0] === 'update')[1].data.marks, 15);
 const created=f.events.find(e => Array.isArray(e) && e[0] === 'create')[1].data;
 assert.equal(created.marks,15); assert.equal(created.questionBankId,'new'); assert.equal(created.imageUrl,'image');
});
test('invalid and foreign questions never write', async () => {
 for (const mutate of [p=>{p.questions[0].id='other'}, p=>{p.questions[0].correctAnswer='Z'}, p=>{p.questions=[]}, p=>{p.questions.push({...p.questions[0]})}]) {
  const f=fixture(), p=payload(); mutate(p); const res=await load(f.prisma).PUT(req(p));
  assert.equal(res.status,400); assert.ok(!f.events.some(e=>Array.isArray(e)));
 }
});
test('labels rename Swimming for display while retaining storage key', () => {
 const report=fs.readFileSync('src/app/reportsheet/[id]/page.tsx','utf8');
 const ratings=fs.readFileSync('src/app/classes/[id]/page.tsx','utf8');
 assert.match(report,/>Position<\/th>/); assert.match(report,/skill === 'Swimming' \? 'Aerobics' : skill/);
 assert.match(ratings,/skill === 'Swimming' \? 'Aerobics' : skill/);
 assert.match(ratings,/handleSkillChange\(student.id, 'PHYSICAL', skill,/);
});
test('student attempt creation takes the same exam row lock before reading active state', () => {
 const take = fs.readFileSync('src/app/api/internal-exams-new/take/route.ts','utf8');
 const lock = take.indexOf('FOR SHARE'); const read = take.indexOf('tx.internalExamNew.findUnique');
 assert.ok(lock >= 0 && lock < read); assert.match(take,/tx\.internalExamAttempt\.createMany/);
});

test('editing an exam rejects new questions for another class or All Classes', async () => {
 for (const bankClass of ['c2', null]) {
  const f=fixture({}, bankClass), p=payload();
  p.questions.push({ bankId:'new', text:'New?', optionA:'1', optionB:'2', optionC:'3', optionD:'4', correctAnswer:'B' });
  assert.equal((await load(f.prisma).PUT(req(p))).status,400);
  assert.ok(!f.events.some(e => Array.isArray(e)));
 }
});

const newQuestion = () => ({ bankId:'new', text:'New?', optionA:'1', optionB:'2', optionC:'3', optionD:'4', correctAnswer:'B' });
test('changing class requires new questions and preserves old data on validation failure', async () => {
 const f=fixture({},'c2'), p=payload(); p.classId='c2';
 assert.equal((await load(f.prisma).PUT(req(p))).status,400);
 assert.ok(!f.events.some(e=>Array.isArray(e)));
});
test('changing a draft class replaces questions atomically using that class bank', async () => {
 const f=fixture({},'c2'), p=payload(); p.classId='c2'; p.questions=[newQuestion()];
 assert.equal((await load(f.prisma).PUT(req(p))).status,200);
 assert.equal(f.events.find(e=>Array.isArray(e) && e[0]==='exam')[1].data.classId,'c2');
 assert.deepEqual(f.events.find(e=>Array.isArray(e) && e[0]==='delete')[1].where.id.notIn,[]);
 assert.equal(f.events.find(e=>Array.isArray(e) && e[0]==='create')[1].data.questionBankId,'new');
});
test('invalid class and mismatched bank question are blocked without writes', async () => {
 for (const [newClass,bankClass] of [['missing','missing'],['c2','c1']]) {
  const f=fixture({},bankClass), p=payload(); p.classId=newClass; p.questions=[newQuestion()];
  assert.equal((await load(f.prisma).PUT(req(p))).status,400);
  assert.ok(!f.events.some(e=>Array.isArray(e)));
 }
});
test('changing to All Classes uses shared questions only', async () => {
 const f=fixture({},null), p=payload(); p.classId=null; p.questions=[newQuestion()];
 assert.equal((await load(f.prisma).PUT(req(p))).status,200);
 assert.equal(f.events.find(e=>Array.isArray(e) && e[0]==='exam')[1].data.classId,null);
});
test('class selector warns before clearing the unsaved question selection', () => {
 const page=fs.readFileSync('src/app/internal-exams-new/[id]/edit/page.tsx','utf8');
 assert.match(page,/window\.confirm\('Changing the class clears/);
 assert.match(page,/class: selected \|\| null, questions: \[\]/);
 assert.match(page,/classId: exam\.class\?\.id \|\| null/);
});
