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
const normalize = load('src/lib/normalize-email.ts', {});
const lib = load('src/lib/parent-signin-code.ts', { 'crypto': nodeCrypto, '@/lib/prisma': prismaProxy, '@/lib/normalize-email': normalize });
const mail = load('src/lib/resend-mail.ts', {});
const next = { NextResponse: { json: (body, init) => Response.json(body, init) } };
const route = () => load('src/app/api/parent-signin-code/route.ts', {
  'next/server': next,
  '@/lib/resend-mail': mail,
  '@/lib/parent-signin-code': lib,
  '@/lib/normalize-email': normalize
});
let capturedAuthConfig = null;
const loadAuth = () => load('src/auth.ts', {
  'next-auth': { default: config => { capturedAuthConfig = config; return { handlers: {}, signIn: async () => ({}), signOut: async () => {}, auth: async () => null }; } },
  'next-auth/providers/credentials': { default: options => ({ ...options, id: options.id || 'credentials' }) },
  'next-auth/providers/google': { default: options => ({ ...options, id: 'google' }) },
  '@/lib/prisma': prismaProxy,
  '@/lib/passwords': { checkPassword: async () => ({ valid: false }), hashPassword: async () => 'h', isKnownDemoPassword: () => true },
  '@/lib/email-account-lookup': { findUniqueStaffOrParentByEmail: async () => null },
  '@/lib/parent-signin-code': lib,
  '@/lib/normalize-email': normalize
});

function makeDb(parents) {
  const codes = [];
  return {
    codes,
    parent: {
      findMany: async ({ where, take }) => parents
        .filter(parent => (parent.email || '').toLowerCase() === String(where.email.equals).toLowerCase())
        .slice(0, take || 100)
        .map(parent => ({ ...parent }))
    },
    parentSigninCode: {
      create: async ({ data }) => { const row = { id: `code-${codes.length + 1}`, attempts: 0, consumedAt: null, ...data }; codes.push(row); return { ...row }; },
      findMany: async ({ where, take }) => {
        let rows = codes.filter(row => row.parentId === where.parentId);
        if (where.consumedAt === null) rows = rows.filter(row => row.consumedAt === null);
        if (where.expiresAt && where.expiresAt.gt) rows = rows.filter(row => new Date(row.expiresAt).getTime() > new Date(where.expiresAt.gt).getTime());
        if (where.codeHash) rows = rows.filter(row => row.codeHash === where.codeHash);
        rows = rows.slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        return rows.slice(0, take || 100).map(row => ({ ...row }));
      },
      update: async ({ where, data }) => { const row = codes.find(item => item.id === where.id); Object.assign(row, data); return { ...row }; }
    }
  };
}
const parentRow = (over = {}) => ({ id: 'parent-1', fullName: 'Ada Parent', email: 'parent@example.com', password: null, mustChangePassword: true, sessionVersion: 0, ...over });
const envNames = ['RESEND_API_KEY', 'EMAIL_FROM', 'EMAIL_REPLY_TO', 'RESEND_EMAILS_ENABLED'];
async function withEnv(values, run) {
  const previous = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
  for (const name of envNames) {
    if (typeof values[name] === 'string' && values[name]) process.env[name] = values[name];
    else delete process.env[name];
  }
  try { return await run(); }
  finally { for (const name of envNames) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name]; } }
}
const mailEnv = { RESEND_API_KEY: 'fake', EMAIL_FROM: 'Ditmur Academy <no-reply@updates.ditmuracademy.com>', EMAIL_REPLY_TO: 'ditmuracademy@gmail.com', RESEND_EMAILS_ENABLED: 'true' };
const codeRequest = (body, ip = '203.0.113.9') => new Request('https://ditmur.test/api/parent-signin-code', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body)
});

test('code request issues a six-digit code for exactly one matching parent only', async () => {
  db = makeDb([parentRow(), parentRow({ id: 'parent-2', email: 'same@example.com' }), parentRow({ id: 'parent-3', email: 'same@example.com' })]);
  const unique = await lib.requestParentSigninCode('Parent@Example.com');
  assert.equal(unique.sent, true);
  assert.match(unique.code, /^\d{6}$/);
  assert.equal(unique.parentId, 'parent-1');
  assert.equal(db.codes.length, 1);
  assert.equal((await lib.requestParentSigninCode('same@example.com')).sent, false);
  assert.equal((await lib.requestParentSigninCode('nobody@example.com')).sent, false);
  assert.equal(db.codes.length, 1);
});

test('cooldown and active-code caps limit repeat requests', async () => {
  db = makeDb([parentRow()]);
  const now = 1_000_000_000_000;
  const first = await lib.requestParentSigninCode('parent@example.com', now);
  assert.equal(first.sent, true);
  const cooled = await lib.requestParentSigninCode('parent@example.com', now + 30_000);
  assert.equal(cooled.reason, 'cooldown');
  const later = await lib.requestParentSigninCode('parent@example.com', now + 61_000);
  assert.equal(later.sent, true);
  const third = await lib.requestParentSigninCode('parent@example.com', now + 122_000);
  assert.equal(third.sent, true);
  const fourth = await lib.requestParentSigninCode('parent@example.com', now + 183_000);
  assert.equal(fourth.reason, 'too-many-active');
});

test('code verifies once, honours expiry, and locks after five wrong guesses', async () => {
  db = makeDb([parentRow()]);
  const now = 5_000_000_000_000;
  const issued = await lib.requestParentSigninCode('parent@example.com', now);
  const user = await lib.consumeParentSigninCode('parent@example.com', issued.code, now + 1000);
  assert.equal(user.id, 'parent-1');
  assert.equal(user.role, 'PARENT');
  assert.equal(user.mustChangePassword, false); // password-less household is not forced to change
  assert.equal(await lib.consumeParentSigninCode('parent@example.com', issued.code, now + 2000), null); // one-time

  db = makeDb([parentRow({ password: 'hash', mustChangePassword: true })]);
  const second = await lib.requestParentSigninCode('parent@example.com', now);
  const forced = await lib.consumeParentSigninCode('parent@example.com', second.code, now + 1000);
  assert.equal(forced.mustChangePassword, true); // temporary password rule survives code sign-in

  db = makeDb([parentRow()]);
  const third = await lib.requestParentSigninCode('parent@example.com', now);
  assert.equal(await lib.consumeParentSigninCode('parent@example.com', third.code, now + lib.PARENT_SIGNIN_CODE_TTL_MS + 1), null);

  db = makeDb([parentRow()]);
  const fourth = await lib.requestParentSigninCode('parent@example.com', now);
  for (const wrong of ['000000', '111111', '222222', '333333', '444444']) {
    assert.equal(await lib.consumeParentSigninCode('parent@example.com', wrong, now + 10), null);
  }
  assert.equal(await lib.consumeParentSigninCode('parent@example.com', fourth.code, now + 20), null); // locked
  assert.equal(await lib.consumeParentSigninCode('parent@example.com', 'abc123', now + 20), null);
  assert.equal(await lib.consumeParentSigninCode('parent@example.com', '12345', now + 20), null);
});

test('request endpoint stays silent about unknown addresses and never sends for them', () => withEnv(mailEnv, async () => {
  db = makeDb([parentRow()]);
  const originalFetch = global.fetch; const outgoing = [];
  global.fetch = async (url, options) => { outgoing.push({ url, headers: options.headers, body: JSON.parse(options.body) }); return Response.json({ id: 'code-mail' }); };
  try {
    const api = route();
    const unknown = await api.POST(codeRequest({ email: 'ghost@example.com' }));
    const unknownJson = await unknown.json();
    assert.equal(unknown.status, 200);
    assert.equal(outgoing.length, 0);
    const known = await api.POST(codeRequest({ email: 'parent@example.com' }));
    const knownJson = await known.json();
    assert.equal(known.status, 200);
    assert.equal(knownJson.message, unknownJson.message); // no enumeration
    assert.equal(outgoing.length, 1);
    assert.match(outgoing[0].body.text, /\d{6}/);
    assert.equal(outgoing[0].body.subject, 'Your Ditmur Academy sign-in code');
    assert.match(outgoing[0].headers['Idempotency-Key'], /^ditmur-parent-code-parent-1-/);
  } finally { global.fetch = originalFetch; }
}));

test('request endpoint is gated on Resend configuration and throttles bursts', () => withEnv({}, async () => {
  db = makeDb([parentRow()]);
  const originalFetch = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; return Response.json({ id: 'no' }); };
  try {
    const api = route();
    const gated = await api.POST(codeRequest({ email: 'parent@example.com' }));
    assert.equal(gated.status, 503);
    assert.equal(calls, 0);
  } finally { global.fetch = originalFetch; }
}));

test('request endpoint returns 429 after the per-ip burst budget', () => withEnv(mailEnv, async () => {
  db = makeDb([]);
  const originalFetch = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; return Response.json({ id: 'no' }); };
  try {
    const api = route();
    const statuses = [];
    for (let index = 0; index < 6; index++) {
      const response = await api.POST(codeRequest({ email: `burst-${index}@example.com` }, '198.51.100.7'));
      statuses.push(response.status);
      await response.json();
    }
    assert.deepEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200]);
    assert.equal(statuses[5], 429);
    assert.equal(calls, 0);
  } finally { global.fetch = originalFetch; }
}));

test('parent-code provider authorizes only a live matching code', async () => {
  db = makeDb([parentRow()]);
  loadAuth();
  const provider = capturedAuthConfig.providers.find(item => item.id === 'parent-code');
  assert.ok(provider);
  const now = 7_000_000_000_000;
  const issued = await lib.requestParentSigninCode('parent@example.com', now);
  const denied = await provider.authorize({ email: 'parent@example.com', code: '000000' });
  assert.equal(denied, null);
  const user = await provider.authorize({ email: 'parent@example.com', code: issued.code });
  assert.equal(user.id, 'parent-1');
  assert.equal(user.role, 'PARENT');
  assert.equal(await provider.authorize({ email: 'parent@example.com', code: issued.code }), null); // consumed
  assert.equal(await provider.authorize({ email: 'parent@example.com' }), null);
});

test('login form offers the code path and schema plus migration exist', () => {
  const form = fs.readFileSync('src/app/login/LoginForm.tsx', 'utf8');
  assert.match(form, /Email me a code instead/);
  assert.match(form, /signIn\('parent-code'/);
  assert.match(form, /pattern="\\d\{6\}"|pattern=\{?["'`]\\d\{6\}/);
  assert.match(form, /api\/parent-signin-code/);
  const schema = fs.readFileSync('prisma/schema.prisma', 'utf8');
  assert.match(schema, /model ParentSigninCode/);
  assert.match(schema, /signinCodes\s+ParentSigninCode\[\]/);
  const migrations = fs.readdirSync('prisma/migrations');
  assert.ok(migrations.some(name => name.includes('parent_signin_codes')));
});

test('route guard keeps the sign-in code endpoint public while other APIs stay locked', async () => {
  const proxyMod = load('src/proxy.ts', {
    'next/server': { NextResponse: { next: () => ({ kind: 'next' }), json: (body, init) => ({ kind: 'json', status: init?.status, body }), redirect: url => ({ kind: 'redirect', url: String(url) }) } },
    '@/auth': { auth: async () => null },
    '@/lib/prisma': { prisma: {} }
  });
  const requestFor = pathname => ({ nextUrl: { pathname }, method: 'POST', url: `https://ditmur.test${pathname}` });
  const code = await proxyMod.proxy(requestFor('/api/parent-signin-code'));
  assert.equal(code.kind, 'next');
  const loginPage = await proxyMod.proxy(requestFor('/login'));
  assert.equal(loginPage.kind, 'next');
  const locked = await proxyMod.proxy(requestFor('/api/students'));
  assert.equal(locked.kind, 'json');
  assert.equal(locked.status, 401);
  assert.match(locked.body.error, /Please sign in/);
});

test('login form releases the submit button after requesting a code', () => {
  const form = fs.readFileSync('src/app/login/LoginForm.tsx', 'utf8');
  // The code-request branch must clear the authenticating state in its finally,
  // otherwise the button stays disabled on "Authenticating…" forever.
  assert.match(form, /setCodeSending\(false\);[\s\S]{0,400}?setLoading\(false\);/);
  assert.match(form, /Enter the six-digit code from your email, then sign in\./);
});
