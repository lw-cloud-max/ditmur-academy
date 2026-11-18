import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import fs from 'node:fs';
import { requestOrigin } from './support/load-request-origin.mjs';

const source = fs.readFileSync(new URL('../src/app/api/students/create/route.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const next = { NextResponse: { json: (body, init) => Response.json(body, init) } };
function loadRoute(session, prisma) {
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', javascript)(key => {
    if (key === 'next/server') return next;
    if (key === '@/lib/request-origin') return requestOrigin;
    if (key === '@/auth') return { auth: async () => session };
    if (key === '@/lib/prisma') return { prisma };
    if (key === '@/lib/permissions') return { isSuperAdmin: value => value?.user?.id === 'admin-1' && value?.user?.role === 'ADMIN' };
    if (key === '@/lib/class-teacher-access') return { hasClassTeacherAssignment: async (_classId, staffId) => prisma.assignedTeacherIds?.includes(staffId) || false };
    throw new Error(`Unexpected import: ${key}`);
  }, mod, mod.exports);
  return mod.exports;
}
const body = overrides => ({ firstName: 'Ada', lastName: 'Bello', otherNames: '', dob: '2015-02-10', gender: 'Female',
  classId: 'C1', parentFullName: 'Guardian Bello', parentEmail: 'family@example.com', parentPhone: '08012345678', ...overrides });
const request = value => new Request('https://ditmur.test/api/students/create', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value)
});
const teacher = { user: { id: 'teacher-1', role: 'STAFF', staffRole: 'TEACHER' } };
const superAdmin = { user: { id: 'admin-1', role: 'ADMIN' } };
function makePrisma({ assignedTeacherIds = ['teacher-1'], parents = [] } = {}) {
  const records = { parentCreates: [], studentCreates: [], parentUpdates: 0 };
  const tx = {
    parent: {
      findMany: async args => {
        const selected = args?.where?.id?.in ? parents.filter(parent => args.where.id.in.includes(parent.id)) : parents;
        return selected.map(parent => ({
          id: parent.id, fullName: parent.fullName, email: parent.email, phone: parent.phone,
          ...(args?.select?.students ? { students: parent.students || [] } : {})
        }));
      },
      create: async ({ data }) => { records.parentCreates.push(data); return { id: 'PN1', ...data }; },
      update: async () => { records.parentUpdates++; throw new Error('Parent records must never be changed by student creation'); }
    },
    student: {
      findMany: async () => [{ id: 'DIT/STU/001' }],
      create: async ({ data }) => { records.studentCreates.push(data); return { id: data.id }; }
    }
  };
  return { records, assignedTeacherIds, class: { findUnique: async () => ({ id: 'C1', name: 'Primary 1' }) },
    $transaction: async callback => callback(tx) };
}

test('teacher cannot add a student to a class without their assignment', async () => {
  let transactions = 0;
  const prisma = { assignedTeacherIds: ['teacher-2'], class: { findUnique: async () => ({ id: 'C1', name: 'Primary 1' }) },
    $transaction: async () => { transactions++; return {}; } };
  const route = loadRoute(teacher, prisma);
  const response = await route.POST(request(body({})));
  assert.equal(response.status, 403);
  assert.equal(transactions, 0);
});

test('each assigned co-teacher has the same ability to add a pupil to that class', async () => {
  const prisma = makePrisma({ assignedTeacherIds: ['teacher-1', 'teacher-2'] });
  const coTeacher = { user: { id: 'teacher-2', role: 'STAFF', staffRole: 'ACCOUNTANT_TEACHER' } };
  const response = await loadRoute(coTeacher, prisma).POST(request(body({ confirmedNewParent: true })));
  assert.equal(response.status, 201);
  assert.equal(prisma.records.studentCreates.length, 1);
});

test('an exact email-and-phone Parent match is previewed; nothing is created until selected', async () => {
  const prisma = makePrisma({ parents: [{ id: 'P1', fullName: 'Guardian Bello', email: 'FAMILY@example.com', phone: '+234 801 234 5678' }] });
  const response = await loadRoute(teacher, prisma).POST(request(body({})));
  const json = await response.json();
  assert.equal(response.status, 409);
  assert.equal(json.needsParentChoice, true);
  assert.equal(json.matches[0].id, 'P1');
  assert.equal(prisma.records.parentCreates.length, 0);
  assert.equal(prisma.records.studentCreates.length, 0);
});

test('a selected exact-match Parent is linked without changing their account or issuing passwords', async () => {
  const prisma = makePrisma({ parents: [{ id: 'P1', fullName: 'Guardian Bello', email: 'family@example.com', phone: '+234 801 234 5678' }] });
  const response = await loadRoute(teacher, prisma).POST(request(body({ parentId: 'P1', confirmedParentMatch: true })));
  const json = await response.json();
  assert.equal(response.status, 201);
  assert.equal(json.data.parentId, 'P1');
  assert.equal(json.data.loginIssued, false);
  assert.equal(prisma.records.parentCreates.length, 0);
  assert.equal(prisma.records.parentUpdates, 0);
  assert.equal(prisma.records.studentCreates[0].parentId, 'P1');
  assert.equal(prisma.records.studentCreates[0].password, null);
});

test('ambiguous Parent matches are blocked for class teachers without exposing candidate records', async () => {
  const prisma = makePrisma({ parents: [
    { id: 'P1', fullName: 'First Guardian', email: 'family@example.com', phone: '08012345678' },
    { id: 'P2', fullName: 'Second Guardian', email: 'family@example.com', phone: '+234 801 234 5678' }
  ] });
  const response = await loadRoute(teacher, prisma).POST(request(body({})));
  const json = await response.json();
  assert.equal(response.status, 409);
  assert.equal(json.needsParentChoice, undefined);
  assert.equal(json.matches, undefined);
  assert.match(json.error, /Only the super admin/);
  assert.equal(prisma.records.parentCreates.length, 0);
  assert.equal(prisma.records.parentUpdates, 0);
  assert.equal(prisma.records.studentCreates.length, 0);
});

test('only the super admin receives linked-sibling context for ambiguous Parent selection', async () => {
  const prisma = makePrisma({ parents: [
    { id: 'P1', fullName: 'First Guardian', email: 'family@example.com', phone: '08012345678', students: [{ id: 'S1', firstName: 'Lola', lastName: 'Bello', class: { name: 'Primary 2' } }] },
    { id: 'P2', fullName: 'Second Guardian', email: 'family@example.com', phone: '+234 801 234 5678', students: [] }
  ] });
  const response = await loadRoute(superAdmin, prisma).POST(request(body({})));
  const json = await response.json();
  assert.equal(response.status, 409);
  assert.equal(json.needsParentChoice, true);
  assert.equal(json.ambiguousMatches, true);
  assert.deepEqual(json.matches.map(match => match.id), ['P1', 'P2']);
  assert.equal(json.matches[0].students[0].class.name, 'Primary 2');
  assert.deepEqual(json.matches[1].students, []);
  assert.equal(prisma.records.parentUpdates, 0);
  assert.equal(prisma.records.studentCreates.length, 0);
});

test('a class teacher cannot bypass ambiguous matching by posting a candidate Parent ID', async () => {
  const prisma = makePrisma({ parents: [
    { id: 'P1', fullName: 'First Guardian', email: 'family@example.com', phone: '08012345678' },
    { id: 'P2', fullName: 'Second Guardian', email: 'family@example.com', phone: '+234 801 234 5678' }
  ] });
  const response = await loadRoute(teacher, prisma).POST(request(body({ parentId: 'P1', confirmedParentMatch: true })));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).matches, undefined);
  assert.equal(prisma.records.studentCreates.length, 0);
  assert.equal(prisma.records.parentUpdates, 0);
});

test('the super admin may select a matching Parent without merging or overwriting either record', async () => {
  const prisma = makePrisma({ parents: [
    { id: 'P1', fullName: 'First Guardian', email: 'family@example.com', phone: '08012345678' },
    { id: 'P2', fullName: 'Second Guardian', email: 'family@example.com', phone: '+234 801 234 5678' }
  ] });
  const response = await loadRoute(superAdmin, prisma).POST(request(body({ parentId: 'P2', confirmedParentMatch: true })));
  const json = await response.json();
  assert.equal(response.status, 201);
  assert.equal(json.data.parentId, 'P2');
  assert.equal(prisma.records.parentCreates.length, 0);
  assert.equal(prisma.records.parentUpdates, 0);
  assert.equal(prisma.records.studentCreates[0].parentId, 'P2');
});

test('new Parent creation requires explicit confirmation and leaves both logins unprovisioned', async () => {
  const prisma = makePrisma({ parents: [] });
  const route = loadRoute(teacher, prisma);
  const needsConfirm = await route.POST(request(body({})));
  assert.equal(needsConfirm.status, 409);
  assert.equal(prisma.records.parentCreates.length, 0);
  const response = await route.POST(request(body({ confirmedNewParent: true })));
  const json = await response.json();
  assert.equal(response.status, 201);
  assert.equal(json.data.studentId, 'DIT/STU/002');
  assert.equal(json.data.parentCreated, true);
  assert.equal(json.data.loginIssued, false);
  assert.equal(prisma.records.parentCreates[0].password, null);
  assert.equal(prisma.records.studentCreates[0].password, null);
  assert.equal('temporaryPassword' in json.data, false);
});
