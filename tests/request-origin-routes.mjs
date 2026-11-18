import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import ts from 'typescript';
import { requestOrigin } from './support/load-request-origin.mjs';

const admin = { user: { id: 'admin-1', role: 'ADMIN' } };
const blockedDb = new Proxy({}, { get: () => { throw Error('Database must not be touched'); } });
const routes = [
  ['src/app/api/students/create/route.ts', 'POST'],
  ['src/app/api/students/upload/route.ts', 'POST'],
  ['src/app/api/student-subject-offerings/route.ts', 'POST'],
  ['src/app/api/parents/route.ts', 'PATCH']
];

for (const [file, method] of routes) {
  test(`${file} rejects a cross-origin write before database access`, async () => {
    const source = fs.readFileSync(file, 'utf8');
    const js = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
    }).outputText;
    const mod = { exports: {} };
    const deps = {
      'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
      '@vercel/blob': { put: () => { throw Error('Blob storage must not be touched'); } },
      '@/auth': { auth: async () => admin },
      '@/lib/prisma': { prisma: blockedDb },
      '@/lib/permissions': { isSuperAdmin: () => true },
      '@/lib/class-teacher-access': { hasClassTeacherAssignment: () => { throw Error('DB access unexpected'); } },
      '@/lib/request-origin': requestOrigin
    };
    new Function('require', 'module', 'exports', js)(name => {
      if (Object.hasOwn(deps, name)) return deps[name];
      throw Error(`Unexpected dependency: ${name}`);
    }, mod, mod.exports);
    const req = new Request('https://internal.test/api/example', {
      method,
      headers: { 'content-type': 'application/json', origin: 'https://attacker.test', host: 'school.test', 'x-forwarded-host': 'attacker.test' },
      body: '{}'
    });
    const response = await mod.exports[method](req);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'Request origin not allowed');
  });
}
