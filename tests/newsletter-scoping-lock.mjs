import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import fs from 'node:fs';
import * as nodeCrypto from 'node:crypto';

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

let db = null;
const prismaProxy = { get prisma() { return db; } };
function lockStub() {
  const rows = [];
  return {
    findUnique: async ({ where }) => rows.find(row => row.id === where.id) || null,
    create: async ({ data }) => {
      if (rows.some(row => row.id === data.id)) { const error = new Error('Unique constraint failed'); error.code = 'P2002'; throw error; }
      rows.push({ ...data }); return { ...data };
    },
    delete: async ({ where }) => { const index = rows.findIndex(row => row.id === where.id); if (index >= 0) rows.splice(index, 1); return {}; },
    deleteMany: async ({ where }) => { const before = rows.length; const keep = rows.filter(row => !(row.id === where.id && row.campaignId === where.campaignId)); rows.length = 0; rows.push(...keep); return { count: before - keep.length }; },
    rows
  };
}
const sendLockLib = load('src/lib/send-lock.ts', { '@/lib/prisma': prismaProxy });
const attachmentLib = load('src/lib/newsletter-attachment.ts', { 'node:crypto': nodeCrypto });
const mail = load('src/lib/resend-mail.ts', {});
const next = { NextResponse: { json: (body, init) => Response.json(body, init) } };
const route = () => load('src/app/api/email/newsletter/route.ts', {
  'next/server': next,
  '@/auth': { auth: async () => admin },
  '@/lib/prisma': prismaProxy,
  '@/lib/permissions': { isSuperAdmin: value => value?.user?.id === 'admin-1' && value?.user?.role === 'ADMIN' },
  '@/lib/resend-mail': mail,
  '@/lib/newsletter-attachment': attachmentLib,
  '@/lib/send-lock': sendLockLib
});
const admin = { user: { id: 'admin-1', role: 'ADMIN' } };
const envNames = ['RESEND_API_KEY', 'EMAIL_FROM', 'EMAIL_REPLY_TO', 'RESEND_EMAILS_ENABLED', 'RESEND_NEWSLETTER_ENABLED', 'AUTH_SECRET'];
async function withEnv(values, run) {
  const previous = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
  for (const name of envNames) {
    if (typeof values[name] === 'string' && values[name]) process.env[name] = values[name];
    else delete process.env[name];
  }
  try { return await run(); }
  finally { for (const name of envNames) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name]; } }
}
const baseEnv = { RESEND_API_KEY: 'fake-resend-key', EMAIL_FROM: 'Ditmur Academy <newsletter@updates.ditmuracademy.com>',
  EMAIL_REPLY_TO: 'ditmuracademy@gmail.com', RESEND_EMAILS_ENABLED: 'true', RESEND_NEWSLETTER_ENABLED: 'true', AUTH_SECRET: 'audience-secret' };

const classes = [
  { id: 'cls-p1', name: 'Primary 1A', level: 'Primary' },
  { id: 'cls-p2', name: 'Primary 2A', level: 'Primary' },
  { id: 'cls-j1', name: 'JSS 1A', level: 'Secondary' }
];
const parents = [
  { email: 'primary@example.com', students: [{ status: 'ACTIVE', classId: 'cls-p1' }] },
  { email: 'primary2@example.com', students: [{ status: 'ACTIVE', classId: 'cls-p2' }] },
  { email: 'secondary@example.com', students: [{ status: 'ACTIVE', classId: 'cls-j1' }] },
  { email: 'alumni@example.com', students: [{ status: 'GRADUATED', classId: 'cls-p1' }] }
];
function makeDb(lock = lockStub()) {
  return {
    lock,
    newsletterSendLock: lock,
    class: { findMany: async () => classes.map(item => ({ ...item })) },
    parent: {
      findMany: async ({ where }) => {
        const some = where.students.some;
        return parents.filter(parent => parent.students.some(student =>
          student.status === some.status && (!some.classId || some.classId.in.includes(student.classId))));
      }
    }
  };
}
const getRequest = query => new Request(`https://ditmur.test/api/email/newsletter${query}`, { method: 'GET' });
const postRequest = body => new Request('https://ditmur.test/api/email/newsletter', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});
const basePost = over => ({ subject: 'Term news', text: 'Hello families', expectedRecipientCount: 3, campaignId: 'campaign-000100', consent: true, confirmed: true, ...over });

test('preview lists classes and scopes the audience to selected classes', () => withEnv(baseEnv, async () => {
  db = makeDb();
  const api = route();
  const whole = await (await api.GET(getRequest(''))).json();
  assert.equal(whole.data.uniqueRecipients, 3); // active parents only, alumni excluded
  assert.deepEqual(whole.data.classes.map(item => item.id), ['cls-p1', 'cls-p2', 'cls-j1']);
  assert.equal(whole.data.activeSendLock, null);
  const primary = await (await api.GET(getRequest('?classIds=cls-p1,cls-p2'))).json();
  assert.equal(primary.data.uniqueRecipients, 2);
  assert.deepEqual(primary.data.scopeClassIds, ['cls-p1', 'cls-p2']);
  const secondary = await (await api.GET(getRequest('?classIds=cls-j1'))).json();
  assert.equal(secondary.data.uniqueRecipients, 1);
  assert.deepEqual(secondary.data.sampleMaskedRecipients, ['s***@example.com']);
}));

test('preview reports an in-flight send lock for the same scope only', () => withEnv(baseEnv, async () => {
  const lock = lockStub();
  db = makeDb(lock);
  lock.rows.push({ id: 'newsletter:all', campaignId: 'campaign-000099', startedAt: new Date(Date.now() - 60_000), expiresAt: new Date(Date.now() + 60_000) });
  const api = route();
  const blocked = await (await api.GET(getRequest(''))).json();
  assert.equal(blocked.data.activeSendLock.campaignId, 'campaign-000099');
  const other = await (await api.GET(getRequest('?classIds=cls-p1'))).json();
  assert.equal(other.data.activeSendLock, null);
}));

test('scoped send delivers only to the selected classes and reports the scope', () => withEnv(baseEnv, async () => {
  db = makeDb();
  const originalFetch = global.fetch; const outgoing = [];
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    outgoing.push({ url, body });
    return Response.json({ data: body.map((item, index) => ({ id: `id-${index}` })) });
  };
  try {
    const api = route();
    const mismatch = await api.POST(postRequest(basePost({ classIds: ['cls-j1'], expectedRecipientCount: 9 })));
    assert.equal(mismatch.status, 409);
    assert.equal(outgoing.length, 0);
    const response = await api.POST(postRequest(basePost({ classIds: ['cls-j1'], expectedRecipientCount: 1 })));
    const json = await response.json();
    assert.equal(response.status, 200);
    assert.equal(json.data.accepted, 1);
    assert.deepEqual(json.data.scopeClassIds, ['cls-j1']);
    assert.deepEqual(outgoing[0].body[0].to, ['secondary@example.com']);
    const unknown = await api.POST(postRequest(basePost({ classIds: ['cls-ghost'], expectedRecipientCount: 1 })));
    assert.equal(unknown.status, 409);
  } finally { global.fetch = originalFetch; }
}));

test('an in-flight lock blocks a second send for the same audience from any device', () => withEnv(baseEnv, async () => {
  const lock = lockStub();
  db = makeDb(lock);
  lock.rows.push({ id: 'newsletter:all', campaignId: 'campaign-000098', startedAt: new Date(Date.now() - 30_000), expiresAt: new Date(Date.now() + 30 * 60_000) });
  const originalFetch = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; return Response.json({ data: [{ id: 'x' }] }); };
  try {
    const api = route();
    const response = await api.POST(postRequest(basePost()));
    const json = await response.json();
    assert.equal(response.status, 409);
    assert.equal(json.data.lock.campaignId, 'campaign-000098');
    assert.match(json.error, /already in progress/);
    assert.equal(calls, 0);
    assert.equal(lock.rows.length, 1); // the other session's lock is untouched
  } finally { global.fetch = originalFetch; }
}));

test('lock is taken per scope, released after success and after partial failure', () => withEnv(baseEnv, async () => {
  const lock = lockStub();
  db = makeDb(lock);
  lock.rows.push({ id: 'newsletter:all', campaignId: 'campaign-000097', startedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) });
  const originalFetch = global.fetch; const outgoing = [];
  global.fetch = async (url, options) => { outgoing.push(url); return Response.json({ data: [{ id: 'scoped' }] }); };
  try {
    const api = route();
    // A different scope is not blocked by the whole-school lock.
    const scoped = await api.POST(postRequest(basePost({ classIds: ['cls-p1'], expectedRecipientCount: 1 })));
    assert.equal(scoped.status, 200);
    assert.ok(lock.rows.some(row => row.id === 'newsletter:all')); // whole-school lock still held by the other campaign
    assert.equal(lock.rows.filter(row => row.id.startsWith('newsletter:cls-p1')).length, 0); // released after finish
    // Whole-school send now fails on the existing lock, then succeeds once it expires.
    lock.rows[0].expiresAt = new Date(Date.now() - 1);
    const released = await api.POST(postRequest(basePost()));
    assert.equal(released.status, 200);
    assert.equal(lock.rows.length, 0);
    // Partial failure also releases the lock so a retry can proceed.
    const emails = ['primary@example.com', 'primary2@example.com', 'secondary@example.com'];
    const fingerprint = attachmentLib.newsletterAudienceFingerprint(emails, 'audience-secret');
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(64, 7)]);
    global.fetch = async (url, options) => {
      const body = JSON.parse(options.body);
      return body.to[0] === 'primary2@example.com'
        ? Response.json({ message: 'nope' }, { status: 400 })
        : Response.json({ id: 'ok' });
    };
    const partial = await api.POST(postRequest(basePost({
      campaignId: 'campaign-000101',
      attachment: { filename: 'letter.pdf', content: pdf.toString('base64') },
      expectedAudienceFingerprint: fingerprint
    })));
    const partialJson = await partial.json();
    assert.equal(partial.status, 502);
    assert.equal(partialJson.partial, true);
    // Sequential send stops at the first refusal, so exactly the recipients
    // before it were accepted — and the resume offset points past them.
    assert.equal(partialJson.accepted, 1);
    assert.equal(partialJson.data.resumeFrom, 1);
    assert.equal(lock.rows.length, 0);
  } finally { global.fetch = originalFetch; }
}));

test('email center UI exposes the class scope picker and lock warning', () => {
  const page = fs.readFileSync('src/app/email-center/page.tsx', 'utf8');
  assert.match(page, /Audience scope/);
  assert.match(page, /classIds=/);
  assert.match(page, /activeSendLock/);
  assert.match(page, /Clear selection \(send to whole school\)/);
  assert.match(page, /classIds: selectedClassIds/);
  const schema = fs.readFileSync('prisma/schema.prisma', 'utf8');
  assert.match(schema, /model NewsletterSendLock/);
  const migrations = fs.readdirSync('prisma/migrations');
  assert.ok(migrations.some(name => name.includes('newsletter_send_lock')));
});
