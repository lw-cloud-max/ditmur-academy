import assert from 'node:assert/strict';
import test from 'node:test';
import { requestOrigin } from './support/load-request-origin.mjs';

const { isSameRequestOrigin } = requestOrigin;
const make = (url, headers) => new Request(url, { method: 'POST', headers });

test('accepts a same-origin browser request when Next.js uses an internal hostname', () => {
  const req = make('http://localhost:3000/api/example', {
    origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000', 'x-forwarded-host': '127.0.0.1:3000'
  });
  assert.equal(isSameRequestOrigin(req), true);
});

test('rejects cross-origin requests and does not trust a spoofed forwarded host', () => {
  const req = make('https://internal.test/api/example', {
    origin: 'https://attacker.test', host: 'school.test', 'x-forwarded-host': 'attacker.test'
  });
  assert.equal(isSameRequestOrigin(req), false);
  assert.equal(isSameRequestOrigin(make('http://localhost:3000/api/example', {
    origin: 'http://attacker.test', host: '127.0.0.1:3000'
  })), false);
});

test('checks protocol and port as well as the browser host', () => {
  assert.equal(isSameRequestOrigin(make('https://internal.test/api/example', {
    origin: 'http://school.test', host: 'school.test'
  })), false);
  assert.equal(isSameRequestOrigin(make('http://localhost:3000/api/example', {
    origin: 'http://127.0.0.1:3001', host: '127.0.0.1:3000'
  })), false);
  assert.equal(isSameRequestOrigin(make('https://internal.test/api/example', {
    origin: 'https://school.test', host: 'school.test:443'
  })), true);
});

test('rejects malformed, null, path-bearing, or credential-bearing origins and malformed hosts', () => {
  for (const origin of ['null', 'not-a-url', 'https://school.test/path', 'https://u:p@school.test', 'ftp://school.test']) {
    assert.equal(isSameRequestOrigin(make('https://internal.test/api/example', { origin, host: 'school.test' })), false, origin);
  }
  for (const host of ['school.test,attacker.test', 'user@school.test', 'school.test/path', '']) {
    assert.equal(isSameRequestOrigin(make('https://internal.test/api/example', { origin: 'https://school.test', host })), false, host);
  }
});

test('preserves absent-Origin compatibility and falls back to request URL only when Host is absent', () => {
  assert.equal(isSameRequestOrigin(make('https://school.test/api/example', {})), true);
  assert.equal(isSameRequestOrigin(make('https://school.test/api/example', { origin: 'https://school.test' })), true);
  assert.equal(isSameRequestOrigin(make('https://school.test/api/example', { origin: 'https://attacker.test' })), false);
});
