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

const RELEASED_TERM = 'Term 2 - 2025';
const child = {
  id: 'stu-child', firstName: 'Chidi', lastName: 'Child', otherNames: '', dob: null, gender: null, imageUrl: null,
  classId: 'cls-1', parentId: 'par-1', status: 'ACTIVE',
  grades: [{ subjectId: 's1', total: 70, subject: { id: 's1', name: 'Maths' } }],
  skillRatings: [], reportComments: [],
  parent: { id: 'par-1', fullName: 'P Parent', email: 'p@example.com', phone: '1' }
};
const mate = { ...child, id: 'stu-mate', firstName: 'Mate', lastName: 'Classmate', parentId: 'par-2', grades: [{ subjectId: 's1', total: 90, subject: { id: 's1', name: 'Maths' } }] };
const offerings = [
  { studentId: 'stu-child', subjectId: 's1' },
  { studentId: 'stu-mate', subjectId: 's1' }
];

function makeDb({ approved = true } = {}) {
  const base = {
    reportRelease: {
      findFirst: async ({ where }) => (approved && where.approvedAt ? { term: RELEASED_TERM } : null),
      findUnique: async ({ where }) => (approved && where.classId_term.term === RELEASED_TERM ? { approvedAt: new Date() } : { approvedAt: null })
    },
    student: {
      findFirst: async ({ where }) => [child, mate].find(s => where.parentId ? s.parentId === where.parentId && s.classId === where.classId : s.id === where.id) || null,
      findUnique: async ({ where }) => [child, mate].find(s => s.id === where.id) || null,
      findMany: async ({ where }) => {
        const rows = where.parentId ? [child, mate].filter(s => s.parentId === where.parentId && s.classId === where.classId) : [child, mate];
        return rows.map(s => ({ ...s }));
      }
    },
    class: { findUnique: async () => ({ id: 'cls-1', name: 'Primary 1A', level: 'Primary', teacherId: null }) },
    subject: { findMany: async () => [{ id: 's1', name: 'Maths' }] },
    studentSubjectOffering: {
      findMany: async ({ where }) => (where.student?.parentId ? offerings.filter(o => o.studentId === child.id) : offerings)
    },
    classTeacher: { findUnique: async () => null }
  };
  return { ...base, $transaction: async cb => cb(base) };
}

const next = { NextResponse: { json: (body, init) => Response.json(body, init) } };
function apiFor(session, db) {
  return load('src/app/api/broadsheet/class/route.ts', {
    'next/server': next,
    '@/auth': { auth: async () => session },
    '@/lib/prisma': { prisma: db }
  });
}
const parentSession = { user: { id: 'par-1', role: 'PARENT' } };
const classRequest = query => new Request(`https://ditmur.test/api/broadsheet/class?${query}`, { method: 'GET' });

test('parent report-sheet link resolves the latest approved term and returns only their child', async () => {
  const api = apiFor(parentSession, makeDb());
  const response = await api.GET(classRequest('classId=cls-1&term=latest-approved'));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.data.term, RELEASED_TERM);
  assert.equal(json.data.students.length, 1);
  assert.equal(json.data.students[0].id, 'stu-child');
  const raw = JSON.stringify(json);
  assert.equal(raw.includes('Mate'), false); // no classmate names anywhere
  assert.equal(raw.includes('90'), false); // no classmate scores anywhere
  assert.equal(json.data.reportStatistics.totalStudents, 2); // aggregates only, for positions
});

test('parent gets awaiting-approval when the class has no released term yet', async () => {
  const api = apiFor(parentSession, makeDb({ approved: false }));
  const response = await api.GET(classRequest('classId=cls-1&term=latest-approved'));
  assert.equal(response.status, 403);
  const json = await response.json();
  assert.match(json.error, /awaiting approval/);
});

test('parent cannot open a class without their child, even with a guessed classId', async () => {
  const db = makeDb();
  db.student.findFirst = async () => null;
  const api = apiFor(parentSession, db);
  const response = await api.GET(classRequest('classId=cls-9&term=latest-approved'));
  assert.equal(response.status, 403);
});

test('family navigation points at report sheets and the broadsheet page blocks parents', () => {
  const dashboard = fs.readFileSync('src/app/dashboards/ParentDashboard.tsx', 'utf8');
  assert.match(dashboard, /href=\{`\/reportsheet\//);
  assert.equal(dashboard.includes('href="/broadsheet"'), false);
  const page = fs.readFileSync('src/app/broadsheet/page.tsx', 'utf8');
  assert.match(page, /role === 'PARENT'/);
  assert.match(page, /Report sheets only/);
  assert.match(page, /function BroadsheetWorkspace/);
  const reportPage = fs.readFileSync('src/app/reportsheet/[id]/page.tsx', 'utf8');
  assert.match(reportPage, /latest-approved/);
  const sidebar = fs.readFileSync('src/components/Sidebar.tsx', 'utf8');
  const parentMenu = sidebar.slice(sidebar.indexOf('// 3. PARENT MENU'), sidebar.indexOf('const accountantMenu'));
  assert.equal(parentMenu.includes('/broadsheet'), false);
  const ai = fs.readFileSync('src/app/api/ai/broadsheet/route.ts', 'utf8');
  assert.match(ai, /await auth\(\)/);
  assert.match(ai, /Unauthorized/);
});
