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

const lib = load('src/lib/newsletter-attachment.ts', { 'node:crypto': nodeCrypto });
const mail = load('src/lib/resend-mail.ts', {});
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
const next = { NextResponse: { json: (body, init) => Response.json(body, init) } };
function route(file, session, prisma = {}) {
  return load(file, {
    'crypto': nodeCrypto,
    'next/server': next,
    '@/auth': { auth: async () => session },
    '@/lib/prisma': { prisma },
    '@/lib/permissions': { isSuperAdmin: value => value?.user?.id === 'admin-1' && value?.user?.role === 'ADMIN' },
    '@/lib/resend-mail': mail,
    '@/lib/send-lock': { newsletterLockId: ids => ids.length ? `newsletter:${[...ids].sort().join(',')}` : 'newsletter:all', acquireNewsletterSendLock: async () => ({ acquired: true }), releaseNewsletterSendLock: async () => {}, getActiveNewsletterLock: async () => null },
    '@/lib/newsletter-attachment': lib
  });
}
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
const admin = { user: { id: 'admin-1', role: 'ADMIN' } };
const newsletterRequest = body => new Request('https://ditmur.test/api/email/newsletter', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});
const testRequest = body => new Request('https://ditmur.test/api/email/test', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});

const pdfBytes = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(128, 7)]);
const pngBytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(128, 7)]);
const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(128, 7)]);
const attach = (filename, bytes) => ({ filename, content: bytes.toString('base64') });

test('attachment parser accepts only pdf png jpg payloads whose bytes match the name', () => {
  assert.deepEqual(lib.parseNewsletterAttachment(attach('letter.pdf', pdfBytes)), attach('letter.pdf', pdfBytes));
  assert.deepEqual(lib.parseNewsletterAttachment(attach('photo.PNG', pngBytes)), { filename: 'photo.PNG', content: pngBytes.toString('base64') });
  assert.deepEqual(lib.parseNewsletterAttachment(attach('scan.jpeg', jpegBytes)), { filename: 'scan.jpeg', content: jpegBytes.toString('base64') });
  assert.equal(lib.parseNewsletterAttachment(attach('letter.png', pdfBytes)), null);
  assert.equal(lib.parseNewsletterAttachment(attach('letter.pdf', pngBytes)), null);
  assert.equal(lib.parseNewsletterAttachment(attach('notes.txt', pdfBytes)), null);
  assert.equal(lib.parseNewsletterAttachment(attach('../evil.pdf', pdfBytes)), null);
  assert.equal(lib.parseNewsletterAttachment({ filename: 'letter.pdf', content: 'ABC' }), null);
  assert.equal(lib.parseNewsletterAttachment({ filename: 'letter.pdf', content: '' }), null);
  assert.equal(lib.parseNewsletterAttachment({ filename: 'letter.pdf', content: 'not base64!!' }), null);
  assert.equal(lib.parseNewsletterAttachment(null), null);
  assert.equal(lib.parseNewsletterAttachment([attach('letter.pdf', pdfBytes)]), null);
  const tooBig = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2 * 1024 * 1024, 7)]);
  assert.equal(lib.parseNewsletterAttachment(attach('big.pdf', tooBig)), null);
  const exactlyMax = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2 * 1024 * 1024 - 9, 7)]);
  assert.ok(lib.parseNewsletterAttachment(attach('max.pdf', exactlyMax)));
});

test('audience fingerprint ignores order and case but tracks audience and secret', () => {
  const a = lib.newsletterAudienceFingerprint(['One@Example.com', 'two@example.com'], 's');
  const b = lib.newsletterAudienceFingerprint(['two@example.com', 'one@example.com'], 's');
  assert.equal(a, b);
  assert.notEqual(a, lib.newsletterAudienceFingerprint(['one@example.com', 'two@example.com', 'three@example.com'], 's'));
  assert.notEqual(a, lib.newsletterAudienceFingerprint(['One@Example.com', 'two@example.com'], 'other'));
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('recipient idempotency keys are stable per campaign and unique per recipient', () => {
  const key = lib.recipientIdempotencyKey('campaign-000001', 'Parent@Example.com');
  assert.equal(key, lib.recipientIdempotencyKey('campaign-000001', 'parent@example.com'));
  assert.notEqual(key, lib.recipientIdempotencyKey('campaign-000001', 'other@example.com'));
  assert.notEqual(key, lib.recipientIdempotencyKey('campaign-000002', 'parent@example.com'));
  assert.ok(key.startsWith('newsletter-campaign-000001-'));
});

test('newsletter preview exposes an audience check code without revealing addresses', () => withEnv(baseEnv, async () => {
  const prisma = { class: { findMany: async () => [] }, newsletterSendLock: lockStub(), parent: { findMany: async () => [{ email: 'Parent@Example.com' }, { email: 'two@example.com' }, { email: null }] } };
  const api = route('src/app/api/email/newsletter/route.ts', admin, prisma);
  const response = await api.GET(new Request('https://ditmur.test/api/email/newsletter'));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.data.audienceFingerprint, lib.newsletterAudienceFingerprint(['Parent@Example.com', 'two@example.com'], 'audience-secret'));
  assert.equal(JSON.stringify(json.data).includes('Parent@Example.com'), false);
}));

test('newsletter preview returns a null check code when AUTH_SECRET is missing', () => withEnv({ ...baseEnv, AUTH_SECRET: '' }, async () => {
  const prisma = { class: { findMany: async () => [] }, newsletterSendLock: lockStub(), parent: { findMany: async () => [{ email: 'parent@example.com' }] } };
  const api = route('src/app/api/email/newsletter/route.ts', admin, prisma);
  const json = await (await api.GET(new Request('https://ditmur.test/api/email/newsletter'))).json();
  assert.equal(json.data.audienceFingerprint, null);
}));

test('attachment newsletter reconfirms the fingerprint then sends one email per recipient', () => withEnv(baseEnv, async () => {
  const emails = ['one@example.com', 'two@example.com', 'three@example.com', 'four@example.com', 'five@example.com', 'six@example.com', 'seven@example.com'];
  const prisma = { class: { findMany: async () => [] }, newsletterSendLock: lockStub(), parent: { findMany: async () => emails.map(email => ({ email })) } };
  const originalFetch = global.fetch; const outgoing = [];
  global.fetch = async (url, options) => { outgoing.push({ url, headers: options.headers, body: JSON.parse(options.body) }); return Response.json({ id: `id-${outgoing.length}` }); };
  try {
    const api = route('src/app/api/email/newsletter/route.ts', admin, prisma);
    const payload = { subject: 'Term update', text: 'See attached letter.', expectedRecipientCount: 7, campaignId: 'campaign-000042', consent: true, confirmed: true, attachment: attach('letter.pdf', pdfBytes) };
    const unconfirmed = await api.POST(newsletterRequest(payload));
    assert.equal(unconfirmed.status, 409);
    assert.equal(outgoing.length, 0);
    const fingerprint = lib.newsletterAudienceFingerprint(emails, 'audience-secret');
    const response = await api.POST(newsletterRequest({ ...payload, expectedAudienceFingerprint: fingerprint }));
    const json = await response.json();
    assert.equal(response.status, 200);
    assert.equal(json.data.accepted, 7);
    assert.equal(json.data.withAttachment, true);
    assert.equal(outgoing.length, 7);
    assert.ok(outgoing.every(item => item.url === 'https://api.resend.com/emails'));
    assert.ok(outgoing.every(item => item.body.to.length === 1 && item.body.attachments.length === 1));
    assert.equal(outgoing[0].body.attachments[0].filename, 'letter.pdf');
    assert.equal(outgoing[0].body.attachments[0].content, pdfBytes.toString('base64'));
    const keys = outgoing.map(item => item.headers['Idempotency-Key']).sort();
    const expected = emails.map(email => lib.recipientIdempotencyKey('campaign-000042', email)).sort();
    assert.deepEqual(keys, expected);
  } finally { global.fetch = originalFetch; }
}));

test('attachment newsletter rejects malformed attachments before any send', () => withEnv(baseEnv, async () => {
  const prisma = { class: { findMany: async () => [] }, newsletterSendLock: lockStub(), parent: { findMany: async () => [{ email: 'one@example.com' }] } };
  const originalFetch = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; return Response.json({ id: 'no' }); };
  try {
    const api = route('src/app/api/email/newsletter/route.ts', admin, prisma);
    const response = await api.POST(newsletterRequest({ subject: 'Term update', text: 'Hello', expectedRecipientCount: 1, campaignId: 'campaign-000043', consent: true, confirmed: true, attachment: attach('letter.pdf', pngBytes) }));
    assert.equal(response.status, 400);
    assert.equal(calls, 0);
  } finally { global.fetch = originalFetch; }
}));

test('partial attachment failure stops the campaign and reports accepted progress', () => withEnv(baseEnv, async () => {
  const emails = ['one@example.com', 'two@example.com', 'three@example.com', 'four@example.com', 'five@example.com', 'six@example.com'];
  const prisma = { class: { findMany: async () => [] }, newsletterSendLock: lockStub(), parent: { findMany: async () => emails.map(email => ({ email })) } };
  const originalFetch = global.fetch; let calls = 0;
  global.fetch = async () => {
    calls++;
    if (calls === 6) return Response.json({ message: 'rejected' }, { status: 400 });
    return Response.json({ id: `id-${calls}` });
  };
  try {
    const api = route('src/app/api/email/newsletter/route.ts', admin, prisma);
    const fingerprint = lib.newsletterAudienceFingerprint(emails, 'audience-secret');
    const response = await api.POST(newsletterRequest({ subject: 'Term update', text: 'See attached.', expectedRecipientCount: 6, campaignId: 'campaign-000044', consent: true, confirmed: true, attachment: attach('letter.pdf', pdfBytes), expectedAudienceFingerprint: fingerprint }));
    const json = await response.json();
    assert.equal(response.status, 502);
    assert.equal(json.partial, true);
    assert.equal(json.accepted, 5);
    assert.equal(json.total, 6);
    assert.equal(calls, 6);
    assert.match(json.error, /recipient 6 of 6/);
  } finally { global.fetch = originalFetch; }
}));

test('newsletter without attachment still uses a single Resend batch and no attachments', () => withEnv(baseEnv, async () => {
  const prisma = { class: { findMany: async () => [] }, newsletterSendLock: lockStub(), parent: { findMany: async () => [{ email: 'one@example.com' }, { email: 'two@example.com' }] } };
  const originalFetch = global.fetch; const outgoing = [];
  global.fetch = async (url, options) => { outgoing.push({ url, body: JSON.parse(options.body) }); return Response.json({ data: [{ id: 'a' }, { id: 'b' }] }); };
  try {
    const api = route('src/app/api/email/newsletter/route.ts', admin, prisma);
    const response = await api.POST(newsletterRequest({ subject: 'Term update', text: 'Hello', expectedRecipientCount: 2, campaignId: 'campaign-000045', consent: true, confirmed: true }));
    const json = await response.json();
    assert.equal(response.status, 200);
    assert.equal(outgoing.length, 1);
    assert.equal(outgoing[0].url, 'https://api.resend.com/emails/batch');
    assert.ok(outgoing[0].body.every(item => item.attachments === undefined));
    assert.equal(json.data.withAttachment, undefined);
  } finally { global.fetch = originalFetch; }
}));

test('test email can carry one validated attachment to the single consented inbox', () => withEnv(baseEnv, async () => {
  const originalFetch = global.fetch; const outgoing = [];
  global.fetch = async (url, options) => { outgoing.push({ url, body: JSON.parse(options.body) }); return Response.json({ id: 'test-id' }); };
  try {
    const api = route('src/app/api/email/test/route.ts', admin);
    const bad = await api.POST(testRequest({ to: 'owner@example.com', consent: true, confirmed: true, attachment: attach('letter.exe', pdfBytes) }));
    assert.equal(bad.status, 400);
    assert.equal(outgoing.length, 0);
    const response = await api.POST(testRequest({ to: 'owner@example.com', consent: true, confirmed: true, attachment: attach('sample.png', pngBytes) }));
    const json = await response.json();
    assert.equal(response.status, 200);
    assert.equal(outgoing.length, 1);
    assert.equal(outgoing[0].url, 'https://api.resend.com/emails');
    assert.deepEqual(outgoing[0].body.to, ['owner@example.com']);
    assert.equal(outgoing[0].body.attachments[0].filename, 'sample.png');
    assert.equal(json.data.status, 'ACCEPTED');
  } finally { global.fetch = originalFetch; }
}));

test('email center UI offers attachment pickers and passes the audience check code', () => {
  const page = fs.readFileSync('src/app/email-center/page.tsx', 'utf8');
  assert.match(page, /type="file"/);
  assert.match(page, /accept="\.pdf,\.png,\.jpg,\.jpeg/);
  assert.match(page, /expectedAudienceFingerprint/);
  assert.match(page, /2 MB/);
  assert.match(page, /one recipient at a time/);
});
