import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import fs from 'node:fs';
import { requestOrigin } from './support/load-request-origin.mjs';

const source = fs.readFileSync(new URL('../src/app/api/classes/assign-teacher/route.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const next = { NextResponse: { json: (body, init) => Response.json(body, init) } };
const admin = { user: { id: 'admin-1', role: 'ADMIN' } };
const unauthorized = { user: { id: 'teacher-1', role: 'STAFF', staffRole: 'TEACHER' } };
function loadRoute(session, prisma) {
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', javascript)(key => {
    if (key === 'next/server') return next;
    if (key === '@/lib/request-origin') return requestOrigin;
    if (key === '@/auth') return { auth: async () => session };
    if (key === '@/lib/prisma') return { prisma };
    if (key === '@/lib/permissions') return { isSuperAdmin: value => value?.user?.id === 'admin-1' && value?.user?.role === 'ADMIN' };
    throw new Error(`Unexpected import: ${key}`);
  }, mod, mod.exports);
  return mod.exports;
}
const request = body => new Request('https://ditmur.test/api/classes/assign-teacher', {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});
function fixture({ currentIds = [], eligibleIds = ['T1', 'T2'], classExists = true } = {}) {
  let assignedIds = [...currentIds];
  let leadTeacherId = currentIds[0] || null;
  const writes = [];
  const tx = {
    classTeacher: {
      findMany: async () => assignedIds.map(staffId => ({ staffId })),
      deleteMany: async ({ where }) => { writes.push(['deleteMany', where]); const count = assignedIds.length; assignedIds = []; return { count }; },
      createMany: async ({ data }) => { writes.push(['createMany', data]); assignedIds = data.map(item => item.staffId); return { count: data.length }; }
    },
    staff: { findMany: async ({ where }) => eligibleIds.filter(id => where.id.in.includes(id)).map(id => ({ id })) },
    class: {
      update: async ({ data }) => { writes.push(['class.update', data]); leadTeacherId = data.teacherId; return { id: 'C1', teacherId: leadTeacherId }; },
      findUnique: async () => ({ id: 'C1', teacherId: leadTeacherId, teacherAssignments: assignedIds.map(staffId => ({
        staffId, assignedAt: new Date('2026-01-01'), staff: { id: staffId, firstName: staffId, lastName: 'Teacher', role: 'TEACHER', status: eligibleIds.includes(staffId) ? 'ACTIVE' : 'INACTIVE' }
      })) })
    }
  };
  const prisma = {
    class: { findUnique: async () => classExists ? { id: 'C1' } : null },
    $transaction: async callback => callback(tx)
  };
  return { route: loadRoute(admin, prisma), writes, get assignedIds() { return assignedIds; }, get leadTeacherId() { return leadTeacherId; } };
}

test('super admin atomically assigns multiple active teachers with the same class permissions', async () => {
  const f = fixture({ currentIds: ['T1'], eligibleIds: ['T1', 'T2'] });
  const response = await f.route.PATCH(request({ classId: 'C1', teacherIds: ['T1', 'T2', 'T2'] }));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(f.assignedIds, ['T1', 'T2']);
  assert.deepEqual(body.data.teacherIds, ['T1', 'T2']);
  assert.equal(body.data.teachers.length, 2);
  assert.equal(f.leadTeacherId, 'T1');
  assert.equal(f.writes.filter(([kind]) => kind === 'deleteMany').length, 1);
});

test('same-origin browser requests work when Next.js uses an internal hostname', async () => {
  const f = fixture({ currentIds: ['T1'], eligibleIds: ['T1', 'T2'] });
  const req = new Request('http://localhost:3000/api/classes/assign-teacher', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' },
    body: JSON.stringify({ classId: 'C1', teacherIds: ['T1', 'T2'] })
  });
  assert.equal((await f.route.PATCH(req)).status, 200);
  assert.deepEqual(f.assignedIds, ['T1', 'T2']);
});

test('cross-origin assignments are rejected without writes, even with spoofed forwarded host', async () => {
  const f = fixture({ currentIds: ['T1'], eligibleIds: ['T1', 'T2'] });
  const req = new Request('https://internal.test/api/classes/assign-teacher', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', origin: 'https://attacker.test', host: 'school.test', 'x-forwarded-host': 'attacker.test' },
    body: JSON.stringify({ classId: 'C1', teacherIds: ['T1', 'T2'] })
  });
  assert.equal((await f.route.PATCH(req)).status, 403);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.assignedIds, ['T1']);
});

test('new assignments reject inactive/non-teaching staff before changing any rows', async () => {
  const f = fixture({ currentIds: ['T1'], eligibleIds: ['T1'] });
  const response = await f.route.PATCH(request({ classId: 'C1', teacherIds: ['T1', 'SUPPORT'] }));
  assert.equal(response.status, 400);
  assert.deepEqual(f.assignedIds, ['T1']);
  assert.deepEqual(f.writes, []);
});

test('a previously assigned inactive teacher can be kept, or removed by the super admin', async () => {
  const f = fixture({ currentIds: ['INACTIVE'], eligibleIds: [] });
  const keep = await f.route.PATCH(request({ classId: 'C1', teacherIds: ['INACTIVE'] }));
  assert.equal(keep.status, 200);
  assert.deepEqual(f.assignedIds, ['INACTIVE']);
  const clear = await f.route.PATCH(request({ classId: 'C1', teacherIds: [] }));
  assert.equal(clear.status, 200);
  assert.deepEqual(f.assignedIds, []);
  assert.equal(f.leadTeacherId, null);
});

test('class assignment requires super admin and a real class', async () => {
  let transactions = 0;
  const unauthorizedRoute = loadRoute(unauthorized, { class: { findUnique: async () => ({ id: 'C1' }) }, $transaction: async () => { transactions++; } });
  assert.equal((await unauthorizedRoute.PATCH(request({ classId: 'C1', teacherIds: ['T1'] }))).status, 403);
  assert.equal(transactions, 0);
  const absentClass = fixture({ classExists: false });
  assert.equal((await absentClass.route.PATCH(request({ classId: 'MISSING', teacherIds: ['T1'] }))).status, 404);
  assert.deepEqual(absentClass.writes, []);
});

test('migration backfills old class teacher IDs and the schema keeps the legacy mirror for compatibility', () => {
  const migration = fs.readFileSync(new URL('../prisma/migrations/20260825000000_class_teacher_assignments/migration.sql', import.meta.url), 'utf8');
  const migrationLock = fs.readFileSync(new URL('../prisma/migrations/migration_lock.toml', import.meta.url), 'utf8');
  const schema = fs.readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  const packageJson = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(migration, /INSERT INTO "ClassTeacher" \("classId", "staffId"\)\s+SELECT "id", "teacherId"\s+FROM "Class"\s+WHERE "teacherId" IS NOT NULL/);
  assert.match(migration, /ON CONFLICT \("classId", "staffId"\) DO NOTHING/);
  assert.doesNotMatch(migration, /DROP COLUMN|DELETE FROM "Class"/i);
  assert.match(schema, /teacherAssignments ClassTeacher\[\]/);
  assert.match(schema, /model ClassTeacher/);
  assert.match(migrationLock, /provider = "postgresql"/);
  assert.equal(packageJson.scripts.postinstall, 'prisma generate');
});
