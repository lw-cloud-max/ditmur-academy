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
const noclass = { ...child, id: 'stu-noclass', classId: null };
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
      findFirst: async ({ where }) => [child, mate, noclass].find(s => where.parentId ? s.parentId === where.parentId && s.classId === where.classId : s.id === where.id) || null,
      findUnique: async ({ where }) => [child, mate, noclass].find(s => s.id === where.id) || null,
      findMany: async ({ where }) => {
        const all = [child, mate, noclass];
        const rows = where.parentId ? all.filter(s => s.parentId === where.parentId && (!where.classId || s.classId === where.classId))
          : where.id ? all.filter(s => s.id === where.id)
          : where.classId ? all.filter(s => s.classId === where.classId) : all;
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
  assert.match(page, /gateRole === 'PARENT'/);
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

const attendanceCalendar = {
  computeAttendanceSummary: ({ termStart, termEnd }) => ({ available: true, message: null, throughDate: termEnd,
    schoolDaysOpened: 10, presentDays: 9, absentDays: 1, unmarkedDays: 0, termStart }),
  dateKeyFromDate: d => d.toISOString().slice(0, 10),
  dateKeyInNigeria: () => '2026-08-04',
  dateKeyToUtcDate: k => new Date(`${k}T00:00:00Z`),
  nextDateKeyUtcStart: k => new Date(`${k}T00:00:00Z`),
  makeUnavailableAttendanceSummary: message => ({ available: false, message, throughDate: null,
    schoolDaysOpened: 0, presentDays: 0, absentDays: 0, unmarkedDays: 0 })
};
function attendanceDb({ released = true } = {}) {
  return {
    student: {
      findFirst: async ({ where }) => (where.parentId === 'par-1' && where.id === 'stu-child' ? { id: 'stu-child' } : null),
      findUnique: async ({ where }) => (where.id === 'stu-child' ? { id: 'stu-child', classId: 'cls-1', parentId: 'par-1' }
        : where.id === 'stu-noclass' ? { id: 'stu-noclass', classId: null, parentId: 'par-1' } : null)
    },
    reportRelease: { findFirst: async () => (released ? { term: RELEASED_TERM } : null) },
    academicTerm: { findMany: async () => [{ name: 'Term 2', session: '- 2025', startDate: new Date('2025-01-06T00:00:00Z'), endDate: new Date('2025-04-04T00:00:00Z') }] },
    calendarEvent: { findMany: async () => [] },
    attendance: { findMany: async () => [] }
  };
}
function attendanceApi(db) {
  return load('src/app/api/attendance/summary/route.ts', {
    'next/server': next,
    '@/auth': { auth: async () => parentSession },
    '@/lib/prisma': { prisma: db },
    '@/lib/attendance-calendar': attendanceCalendar
  });
}
const attendanceRequest = query => new Request(`https://ditmur.test/api/attendance/summary?${query}`, { method: 'GET' });

test('family link without classId still opens the sheet via studentId fallback', async () => {
  const api = apiFor(parentSession, makeDb());
  const response = await api.GET(classRequest('studentId=stu-child&term=latest-approved'));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.data.term, RELEASED_TERM);
  assert.equal(json.data.students[0].id, 'stu-child');
});

test('studentId fallback never crosses families or invents classes', async () => {
  const api = apiFor(parentSession, makeDb());
  const other = await api.GET(classRequest('studentId=stu-mate&term=latest-approved'));
  assert.equal(other.status, 403);
  const noClass = await api.GET(classRequest('studentId=stu-noclass&term=latest-approved'));
  assert.equal(noClass.status, 400);
  const noClassJson = await noClass.json();
  assert.match(noClassJson.error, /assigned to a class/);
});

test('attendance summary resolves the latest-approved sentinel to real term dates', async () => {
  const api = attendanceApi(attendanceDb());
  const response = await api.GET(attendanceRequest('studentId=stu-child&term=latest-approved'));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.data.available, true);
  assert.equal(json.data.message, null);
});

test('attendance summary before any release explains approval, not Configuration', async () => {
  const api = attendanceApi(attendanceDb({ released: false }));
  const response = await api.GET(attendanceRequest('studentId=stu-child&term=latest-approved'));
  const json = await response.json();
  assert.equal(json.data.available, false);
  assert.match(json.data.message, /approved/);
});

test('report sheet uses the resolved term everywhere and drops the classId guard', () => {
  const sheet = fs.readFileSync('src/components/ReportSheet.tsx', 'utf8');
  assert.equal(sheet.includes('Class is required to open a report.'), false);
  assert.match(sheet, /encodeURIComponent\(resolvedTerm\)/);
  assert.equal(sheet.includes('uppercase text-center">{term}</p>'), false);
  assert.match(sheet, /reportResumptionDate\(resolvedTerm \?\? term\)/);
  const students = fs.readFileSync('src/app/students/page.tsx', 'utf8');
  assert.match(students, /stu\.classId \? `\?classId=/);
  const page = fs.readFileSync('src/app/reportsheet/[id]/page.tsx', 'utf8');
  assert.match(page, /rawClassId !== 'null'/);
});

const studentSession = { user: { id: 'stu-child', role: 'STUDENT' } };

test('student report access stays limited to their own row', async () => {
  const response = await apiFor(studentSession, makeDb()).GET(classRequest('classId=cls-1&term=latest-approved'));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.data.students.length, 1);
  assert.equal(json.data.students[0].id, 'stu-child');
  const other = await apiFor(studentSession, makeDb()).GET(classRequest('classId=cls-9&term=latest-approved'));
  assert.equal(other.status, 403);
});

test('student navigation points at their own report sheet and broadsheet blocks students', () => {
  for (const f of ['src/components/Sidebar.tsx', 'src/components/MobileNav.tsx', 'src/components/MobileMenuPortal.tsx']) {
    const src = fs.readFileSync(f, 'utf8');
    assert.match(src, /My Results', icon: GraduationCap, path: session\?\.user\?\.id/);
    assert.equal(src.includes("My Results', icon: GraduationCap, path: '/broadsheet'"), false);
  }
  const grouped = fs.readFileSync('src/components/GroupedMenu.tsx', 'utf8');
  assert.match(grouped, /startsWith\('\/reportsheet'\)/);
  const page = fs.readFileSync('src/app/broadsheet/page.tsx', 'utf8');
  assert.match(page, /gateRole === 'PARENT' \|\| gateRole === 'STUDENT'/);
  assert.match(page, /Open my report sheet/);
});
