const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, deps = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  const mod = { exports: {} };
  new Function('require','module','exports',js)(name => {
    if (Object.hasOwn(deps, name)) return deps[name];
    throw Error('Unexpected dependency ' + name);
  }, mod, mod.exports);
  return mod.exports;
}
const permissions = load('src/lib/permissions.ts');
const requestOrigin = load('src/lib/request-origin.ts');
const next = { NextResponse: {
  json: (body, opts) => Response.json(body, opts),
  next: () => new Response('allowed'),
  redirect: url => new Response(null, { status: 307, headers: { location: String(url) } })
} };
const admin = { user: { id: 'admin-1', role: 'ADMIN', mustChangePassword: false } };
const teacher = { user: { id: 'STF-T', role: 'STAFF', staffRole: 'TEACHER', mustChangePassword: false, sessionVersion: 1 } };
const combined = { user: { id: 'STF-A', role: 'STAFF', staffRole: 'ACCOUNTANT_TEACHER', mustChangePassword: false, sessionVersion: 2 } };
const req = (path, method, data) => new Request('https://school.test' + path, {
  method, ...(data ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : {})
});
function route(path, session, prisma = {}) {
  return load(path, { 'next/server': next, '@/lib/prisma': { prisma }, '@/auth': { auth: async () => session },
    '@/lib/permissions': permissions, '@/lib/request-origin': requestOrigin });
}

test('teacher AND accountant-teacher cannot create classes, events, promote students, or assign teachers', async () => {
  for (const session of [teacher, combined]) {
    assert.equal((await route('src/app/api/classes/route.ts', session).POST(req('/api/classes','POST',{name:'Grade 3',level:'Primary'}))).status, 403);
    assert.equal((await route('src/app/api/classes/route.ts', session).DELETE(req('/api/classes?id=any','DELETE'))).status, 403);
    assert.equal((await route('src/app/api/calendar/route.ts', session).POST(req('/api/calendar','POST',{title:'Event',date:'2026-10-01'}))).status, 403);
    assert.equal((await route('src/app/api/calendar/route.ts', session).DELETE(req('/api/calendar?id=any','DELETE'))).status, 403);
    assert.equal((await route('src/app/api/students/promote/route.ts', session).POST(req('/api/students/promote','POST',{studentIds:['S1'],targetClassId:'C1'}))).status, 403);
    assert.equal((await route('src/app/api/classes/assign-teacher/route.ts', session).PATCH(req('/api/classes/assign-teacher','PATCH',{classId:'C1',teacherId:'STF-T'}))).status, 403);
  }
});

test('super admin can assign an active dual-role teacher using the legacy single-teacher payload', async () => {
  let assignedIds = [];
  let leadTeacherId = null;
  const tx = {
    classTeacher: {
      findMany: async () => [],
      deleteMany: async () => ({ count: 0 }),
      createMany: async ({ data }) => { assignedIds = data.map(item => item.staffId); return { count: data.length }; }
    },
    staff: { findMany: async () => [{ id: 'STF-A' }] },
    class: {
      update: async ({ data }) => { leadTeacherId = data.teacherId; return { id: 'C1' }; },
      findUnique: async () => ({ id: 'C1', teacherId: leadTeacherId,
        teacherAssignments: [{ staffId: 'STF-A', staff: { id: 'STF-A', firstName: 'Ada', lastName: 'Accountant', role: 'ACCOUNTANT_TEACHER', status: 'ACTIVE' } }] })
    }
  };
  const prisma = { class: { findUnique: async () => ({ id: 'C1' }) }, $transaction: async callback => callback(tx) };
  const out = await route('src/app/api/classes/assign-teacher/route.ts', admin, prisma)
    .PATCH(req('/api/classes/assign-teacher','PATCH',{classId:'C1',teacherId:'STF-A'}));
  assert.equal(out.status, 200);
  const body = await out.json();
  assert.equal(body.data.teacherId, 'STF-A');
  assert.deepEqual(body.data.teacherIds, ['STF-A']);
  assert.deepEqual(assignedIds, ['STF-A']);
});

test('super admin can give multiple active teachers equal assignment to one class', async () => {
  let assignedIds = ['STF-T'];
  let leadTeacherId = 'STF-T';
  const tx = {
    classTeacher: {
      findMany: async () => [{ staffId: 'STF-T' }],
      deleteMany: async () => ({ count: assignedIds.length }),
      createMany: async ({ data }) => { assignedIds = data.map(item => item.staffId); return { count: data.length }; }
    },
    staff: { findMany: async () => [{ id: 'STF-T' }, { id: 'STF-A' }] },
    class: {
      update: async ({ data }) => { leadTeacherId = data.teacherId; return { id: 'C1' }; },
      findUnique: async () => ({ id: 'C1', teacherId: leadTeacherId,
        teacherAssignments: assignedIds.map(staffId => ({ staffId, staff: { id: staffId, firstName: staffId, lastName: 'Teacher', role: 'TEACHER', status: 'ACTIVE' } })) })
    }
  };
  const prisma = { class: { findUnique: async () => ({ id: 'C1' }) }, $transaction: async callback => callback(tx) };
  const out = await route('src/app/api/classes/assign-teacher/route.ts', admin, prisma)
    .PATCH(req('/api/classes/assign-teacher','PATCH',{classId:'C1',teacherIds:['STF-T','STF-A']}));
  assert.equal(out.status, 200);
  const body = await out.json();
  assert.deepEqual(body.data.teacherIds, ['STF-T','STF-A']);
  assert.deepEqual(assignedIds, ['STF-T','STF-A']);
  assert.equal(leadTeacherId, 'STF-T');
});

test('teachers can still read the calendar and classes', async () => {
  const events = await route('src/app/api/calendar/route.ts', teacher,
    { calendarEvent: { findMany: async () => [] } }).GET();
  assert.equal(events.status, 200);
  const classes = await route('src/app/api/classes/route.ts', combined,
    { class: { findMany: async () => [] }, student: { groupBy: async () => [] } }).GET();
  assert.equal(classes.status, 200);
});

test('configuration and assessment-format pages are denied to teachers but teaching and finance remain for the designated accountant', async () => {
  const proxy = load('src/proxy.ts', { 'next/server': next, '@/auth': { auth: async () => combined },
    '@/lib/prisma': { prisma: { staff: { findUnique: async () => ({ status: 'ACTIVE', role: 'ACCOUNTANT_TEACHER', sessionVersion: 2 }) } } }
  }).proxy;
  const request = path => ({ nextUrl: { pathname: path }, url: 'https://school.test' + path, method: 'GET' });
  for (const path of ['/configuration', '/assessment-format']) {
    const out = await proxy(request(path));
    assert.equal(out.status, 307);
    assert.match(out.headers.get('location'), /access-denied/);
  }
  assert.equal((await proxy(request('/lesson-notes'))).status, 200);
  assert.equal((await proxy(request('/payments'))).status, 200);
});
