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

test('public stats endpoint returns aggregate counts only, no auth import', async () => {
  const calls = [];
  const prisma = {
    student: { count: async args => { calls.push(['student', args]); return 286; } },
    staff: { count: async args => { calls.push(['staff', args]); return 20; } },
    class: { count: async args => { calls.push(['class', args]); return 16; } }
  };
  // No '@/auth' dep is offered: if the route ever imports it, this throws.
  const route = load('src/app/api/public-stats/route.ts', {
    'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
    '@/lib/prisma': { prisma }
  });
  const response = await route.GET();
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(json.data, { students: 286, staff: 20, classes: 16 });
  assert.equal(JSON.stringify(json.data).includes('email'), false);
  assert.equal(calls.find(([name]) => name === 'student')[1].where.status, 'ACTIVE');
  assert.equal(calls.find(([name]) => name === 'staff')[1].where.status, 'ACTIVE');
});

test('landing keeps every existing link, contact detail and section', () => {
  const page = fs.readFileSync('src/app/page.tsx', 'utf8');
  for (const href of ['/apply', '/login', '/privacy', '/terms', '/programs/creche', '/programs/primary',
    '/programs/secondary', 'https://wa.me/2349018009872', 'mailto:ditmuracademy@gmail.com',
    'tel:+2348038164705', 'tel:+2349069937111', '#about', '#programs', '#admissions', '#school-life', '#contact']) {
    assert.ok(page.includes(`href="${href}"`) || page.includes(`href='${href}'`) || page.includes(`'${href}'`), `landing lost ${href}`);
  }
  for (const text of ['Cultivating', 'Government-approved', 'BECE centre', 'WAEC centre', 'Since 2014',
    'Nurturing Young Minds Since 2014', '11, Adeshina Close', '08038164705', '09069937111',
    'WhatsApp: 09018009872', 'ditmuracademy@gmail.com', 'Mon - Fri: 7:30 AM - 3:30 PM',
    'Early Years', 'Primary School', 'Secondary School', 'Strong Academics', 'Character Building', 'Safe & Secure',
    'Give Your Child the Best Start', 'Ask About Admissions']) {
    assert.ok(page.includes(text), `landing lost copy: ${text}`);
  }
  for (const id of ['id="programs"', 'id="admissions"', 'id="about"', 'id="school-life"', 'id="contact"']) {
    assert.ok(page.includes(id), `landing lost section ${id}`);
  }
});

test('landing adds the wow layer: sticky nav, live stats/events, steps, gallery, testimonials', () => {
  const page = fs.readFileSync('src/app/page.tsx', 'utf8');
  assert.match(page, /sticky top-0/);
  assert.ok(page.includes('id="events"'), 'events section missing');
  assert.ok(page.includes('id="gallery"'), 'gallery section missing');
  assert.ok(page.includes("fetch('/api/public-stats'"), 'stats band must fetch live counts');
  assert.ok(page.includes("fetch('/api/calendar'"), 'events section must fetch the real calendar');
  assert.ok(page.includes('Admissions Open'), 'hero admissions chip missing');
  assert.ok(page.includes('ADMISSION_STEPS'), 'admissions steps missing');
  assert.match(page, /Make an enquiry/);
  assert.match(page, /Entrance assessment/);
  assert.match(page, /Modern Digital Learning/);
  assert.match(page, /placeholder testimonials/);
  assert.ok(page.includes('/images/primary/classroom-lesson-wide.webp'), 'gallery photo missing');
  assert.ok(page.includes('/images/secondary/laboratory.webp'), 'gallery photo missing');
  assert.equal(page.includes('href="#" className="text-blue-300'), false, 'dead footer links remain');
  // Reduced motion is respected by the count-up and reveal animations.
  assert.match(page, /prefers-reduced-motion/);
  assert.match(page, /requestAnimationFrame/);
});

test('proxy lets the landing read public-stats and calendar GETs, nothing more', async () => {
  const nextServer = {
    NextResponse: {
      next: () => ({ kind: 'next' }),
      json: (body, init) => ({ kind: 'json', body, status: init?.status }),
      redirect: url => ({ kind: 'redirect', url: String(url) })
    }
  };
  const proxy = load('src/proxy.ts', {
    'next/server': nextServer,
    '@/auth': { auth: async () => null },
    '@/lib/prisma': { prisma: {} }
  });
  const request = (pathname, method = 'GET') => ({ nextUrl: { pathname }, method, url: `https://ditmur.test${pathname}` });
  assert.equal((await proxy.proxy(request('/api/public-stats'))).kind, 'next');
  assert.equal((await proxy.proxy(request('/api/calendar'))).kind, 'next');
  const post = await proxy.proxy(request('/api/calendar', 'POST'));
  assert.deepEqual([post.kind, post.status], ['json', 401]);
  const del = await proxy.proxy(request('/api/calendar', 'DELETE'));
  assert.deepEqual([del.kind, del.status], ['json', 401]);
  const other = await proxy.proxy(request('/api/dashboard'));
  assert.deepEqual([other.kind, other.status], ['json', 401]);
  assert.equal((await proxy.proxy(request('/'))).kind, 'next');
});

test('stats band degrades to words instead of dashes when the API is down', () => {
  const page = fs.readFileSync('src/app/page.tsx', 'utf8');
  assert.ok(page.includes('statsFailed'), 'graceful fallback missing');
  assert.ok(page.includes("'Our pupils'"), 'fallback copy missing');
});
