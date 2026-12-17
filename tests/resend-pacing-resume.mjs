import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import fs from 'node:fs';
import nodeCrypto from 'node:crypto';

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

const normalize = load('src/lib/normalize-email.ts', {});
const mail = load('src/lib/resend-mail.ts', {});
const attachmentLib = load('src/lib/newsletter-attachment.ts', { 'node:crypto': nodeCrypto });
const next = { NextResponse: { json: (body, init) => Response.json(body, init) } };

test('maskEmail keeps shape without exposing the address', () => {
  assert.equal(normalize.maskEmail('Chidi.Parent@example.com'), 'c***@example.com');
  assert.equal(normalize.maskEmail('nodomain'), 'unknown');
});

test('resend mail retries a 429 once and then succeeds', async () => {
  let calls = 0;
  const previous = global.fetch;
  global.fetch = async () => {
    calls += 1;
    if (calls === 1) return new Response(JSON.stringify({ message: 'slow down' }), { status: 429, headers: { 'retry-after': '0' } });
    return Response.json({ id: 'email-1' });
  };
  try {
    process.env.RESEND_API_KEY = 'fake';
    const result = await mail.sendResendEmail({ from: 'a@b.co', to: ['c@d.co'], subject: 's', text: 't' }, 'key-1');
    assert.equal(result.success, true);
    assert.equal(result.status, 'ACCEPTED');
    assert.equal(calls, 2);
  } finally { global.fetch = previous; delete process.env.RESEND_API_KEY; }
});

test('resend mail gives up after the retry budget with a rate-limit message', async () => {
  let calls = 0;
  const previous = global.fetch;
  global.fetch = async () => { calls += 1; return new Response(JSON.stringify({ message: 'slow down' }), { status: 429, headers: { 'retry-after': '0' } }); };
  try {
    process.env.RESEND_API_KEY = 'fake';
    const result = await mail.sendResendEmail({ from: 'a@b.co', to: ['c@d.co'], subject: 's', text: 't' });
    assert.equal(result.success, false);
    assert.equal(result.status, 'FAILED');
    assert.match(result.error, /rate-limited/i);
    assert.equal(calls, 3); // original + two retries
  } finally { global.fetch = previous; delete process.env.RESEND_API_KEY; }
});

const envNames = ['RESEND_API_KEY', 'EMAIL_FROM', 'EMAIL_REPLY_TO', 'RESEND_EMAILS_ENABLED', 'RESEND_NEWSLETTER_ENABLED', 'AUTH_SECRET', 'RESEND_PACE_MS', 'RESEND_SEND_BUDGET_MS'];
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
  EMAIL_REPLY_TO: 'ditmuracademy@gmail.com', RESEND_EMAILS_ENABLED: 'true', RESEND_NEWSLETTER_ENABLED: 'true',
  AUTH_SECRET: 'audience-secret', RESEND_PACE_MS: '0' };

function recorder(delayMs = 5) {
  const state = { calls: [], inFlight: 0, maxInFlight: 0, failAt: -1 };
  state.fetch = async (url, options) => {
    state.inFlight += 1;
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    await new Promise(resolve => setTimeout(resolve, delayMs));
    state.inFlight -= 1;
    const body = JSON.parse(options.body);
    state.calls.push(body.to[0]);
    if (state.failAt === state.calls.length - 1) {
      return new Response(JSON.stringify({ message: 'nope' }), { status: 403 });
    }
    return Response.json({ id: `id-${state.calls.length}` });
  };
  return state;
}
function newsletterRoute(prisma, state) {
  const previous = global.fetch;
  global.fetch = state.fetch;
  const api = load('src/app/api/email/newsletter/route.ts', {
    crypto: nodeCrypto,
    'next/server': next,
    '@/auth': { auth: async () => ({ user: { id: 'admin-1', role: 'ADMIN' } }) },
    '@/lib/prisma': { prisma },
    '@/lib/permissions': { isSuperAdmin: value => value?.user?.id === 'admin-1' && value?.user?.role === 'ADMIN' },
    '@/lib/resend-mail': mail,
    '@/lib/send-lock': { newsletterLockId: ids => (ids.length ? `newsletter:${[...ids].sort().join(',')}` : 'newsletter:all'), acquireNewsletterSendLock: async () => ({ acquired: true }), releaseNewsletterSendLock: async () => {}, getActiveNewsletterLock: async () => null },
    '@/lib/newsletter-attachment': attachmentLib
  });
  return { api, restore: () => { global.fetch = previous; } };
}
const audiencePrisma = emails => ({
  parent: { findMany: async () => emails.map(email => ({ email })) },
  class: { findMany: async () => [] }
});
const attachment = { filename: 'report.pdf', content: Buffer.from('%PDF-1.4 test').toString('base64') };
const postBody = (emails, extra = {}) => JSON.stringify({ subject: 'News', text: 'Hello', expectedRecipientCount: emails.length,
  campaignId: 'campaign-pace-1', consent: true, confirmed: true, classIds: [],
  attachment, expectedAudienceFingerprint: null, ...extra });

test('attachment sends are sequential and ordered, never a parallel burst', async () => {
  const emails = ['zeta@x.com', 'alpha@x.com', 'mike@x.com', 'beta@x.com'];
  const state = recorder();
  const { api, restore } = newsletterRoute(audiencePrisma(emails), state);
  try {
    await withEnv(baseEnv, async () => {
      const fingerprint = attachmentLib.newsletterAudienceFingerprint([...emails].sort((a, b) => a.localeCompare(b)), 'audience-secret');
      const response = await api.POST(new Request('https://ditmur.test/api/email/newsletter', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: postBody(emails, { expectedAudienceFingerprint: fingerprint }) }));
      const json = await response.json();
      assert.equal(response.status, 200);
      assert.equal(json.data.accepted, 4);
      assert.equal(state.maxInFlight, 1);
      assert.deepEqual(state.calls, [...emails].sort((a, b) => a.localeCompare(b)));
    });
  } finally { restore(); }
});

test('budget-stopped attachment sends resume by offset until complete', async () => {
  const emails = ['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com'];
  const state = recorder(300); // each send outlasts the 250ms budget floor
  const { api, restore } = newsletterRoute(audiencePrisma(emails), state);
  try {
    await withEnv({ ...baseEnv, RESEND_SEND_BUDGET_MS: '100' }, async () => {
      const fingerprint = attachmentLib.newsletterAudienceFingerprint(emails, 'audience-secret');
      const request = extra => new Request('https://ditmur.test/api/email/newsletter', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: postBody(emails, { expectedAudienceFingerprint: fingerprint, ...extra }) });
      const one = await (await api.POST(request({}))).json();
      assert.equal(one.resume, true);
      assert.equal(one.accepted, 1);
      const two = await (await api.POST(request({ resumeFrom: one.data.resumeFrom }))).json();
      assert.equal(two.resume, true);
      assert.equal(two.accepted, 2);
      const three = await (await api.POST(request({ resumeFrom: two.data.resumeFrom }))).json();
      assert.equal(three.resume, true);
      assert.equal(three.accepted, 3);
      const four = await (await api.POST(request({ resumeFrom: three.data.resumeFrom }))).json();
      assert.equal(four.resume, undefined);
      assert.equal(four.data.accepted, 4);
      assert.deepEqual(state.calls, emails); // each recipient sent exactly once
    });
  } finally { restore(); }
});

test('a refused recipient stops the send and reports a resume offset', async () => {
  const emails = ['a@x.com', 'b@x.com', 'c@x.com'];
  const state = recorder();
  state.failAt = 2;
  const { api, restore } = newsletterRoute(audiencePrisma(emails), state);
  try {
    await withEnv(baseEnv, async () => {
      const fingerprint = attachmentLib.newsletterAudienceFingerprint(emails, 'audience-secret');
      const response = await api.POST(new Request('https://ditmur.test/api/email/newsletter', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: postBody(emails, { expectedAudienceFingerprint: fingerprint }) }));
      const json = await response.json();
      assert.equal(response.status, 502);
      assert.equal(json.accepted, 2);
      assert.equal(json.data.resumeFrom, 2);
      assert.match(json.error, /stopped at recipient 3 of 3/);
    });
  } finally { restore(); }
});

test('parent code route logs masked diagnostics and honours a dedicated codes sender', async () => {
  const warnings = [];
  const previousWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.join(' ')); };
  const sends = [];
  const route = load('src/app/api/parent-signin-code/route.ts', {
    'next/server': next,
    '@/lib/normalize-email': normalize,
    '@/lib/resend-mail': {
      getResendMailConfig: () => ({ configured: true, testEnabled: true, newsletterEnabled: true, from: 'Ditmur <newsletter@updates.ditmuracademy.com>', fromCodes: 'Ditmur <codes@ditmuracademy.com>', replyTo: 'r@x.com', reason: '' }),
      sendResendEmail: async (payload) => { sends.push(payload); return { success: true, status: 'ACCEPTED', id: 'e1' }; }
    },
    '@/lib/parent-signin-code': {
      allowParentSigninCodeRequest: () => true,
      requestParentSigninCode: async () => ({ sent: false, reason: 'no-match' })
    }
  });
  try {
    const response = await route.POST(new Request('https://ditmur.test/api/parent-signin-code', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'Chidi.Parent@example.com' }) }));
    const json = await response.json();
    assert.equal(response.status, 200); // generic by design
    assert.match(json.message, /six-digit sign-in code/);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /no-match/);
    assert.match(warnings[0], /c\*\*\*@example\.com/);
    assert.equal(warnings[0].includes('chidi.parent@example.com'), false);
  } finally { console.warn = previousWarn; }

  const sentRoute = load('src/app/api/parent-signin-code/route.ts', {
    'next/server': next,
    '@/lib/normalize-email': normalize,
    '@/lib/resend-mail': {
      getResendMailConfig: () => ({ configured: true, testEnabled: true, newsletterEnabled: true, from: 'Ditmur <newsletter@updates.ditmuracademy.com>', fromCodes: 'Ditmur <codes@ditmuracademy.com>', replyTo: 'r@x.com', reason: '' }),
      sendResendEmail: async (payload) => { sends.push(payload); return { success: true, status: 'ACCEPTED', id: 'e2' }; }
    },
    '@/lib/parent-signin-code': {
      allowParentSigninCodeRequest: () => true,
      requestParentSigninCode: async () => ({ sent: true, reason: 'sent', code: '123456', parentId: 'par-1', email: 'solo@example.com' })
    }
  });
  await sentRoute.POST(new Request('https://ditmur.test/api/parent-signin-code', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'solo@example.com' }) }));
  assert.equal(sends.length, 1);
  assert.match(sends[0].from, /codes@ditmuracademy\.com/);
});
