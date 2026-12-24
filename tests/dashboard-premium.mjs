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

const stats = load('src/lib/dashboard-stats.ts', {});
const NOW = new Date(2026, 7, 4, 10, 0, 0); // Tue 4 Aug 2026, 10:00 local
const at = (daysAgo, status) => ({ date: new Date(2026, 7, 4 - daysAgo, 9, 0, 0), status });

test('weekSeries covers seven days, counts LATE as attended, blanks unmarked days', () => {
  const rows = [at(0, 'PRESENT'), at(0, 'PRESENT'), at(0, 'ABSENT'), at(1, 'LATE'), at(1, 'PRESENT')];
  const week = stats.weekSeries(rows, NOW);
  assert.equal(week.length, 7);
  assert.equal(week[6].present, 2);
  assert.equal(week[6].absent, 1);
  assert.equal(Math.round(week[6].rate), 67); // 2 of 3 marked
  assert.equal(Math.round(week[5].rate), 100); // late + present both attended
  assert.equal(week[0].rate, null); // nothing marked that day
});

test('todaySnapshot reports headcounts and the attended rate', () => {
  const snap = stats.todaySnapshot([at(0, 'PRESENT'), at(0, 'LATE'), at(0, 'ABSENT'), at(0, 'ABSENT')], NOW);
  assert.deepEqual([snap.present, snap.late, snap.absent, snap.marked], [1, 1, 2, 4]);
  assert.equal(snap.rate, 50);
  assert.equal(stats.todaySnapshot([], NOW).rate, null);
});

test('levelBuckets groups by free-text level, largest first, with class counts', () => {
  const buckets = stats.levelBuckets([
    { class: { name: 'Primary 1A', level: 'Primary 1' } },
    { class: { name: 'Primary 1B', level: 'Primary 1' } },
    { class: { name: 'JSS 1A', level: 'JSS 1' } },
    { class: null }
  ]);
  assert.equal(buckets[0].level, 'Primary 1');
  assert.equal(buckets[0].students, 2);
  assert.equal(buckets[0].classes, 2);
  assert.equal(buckets[0].pct, 50);
  assert.equal(buckets[buckets.length - 1].level, 'Unassigned');
});

test('upcomingEvents drops the past and sorts soonest first', () => {
  const events = [
    { id: 'past', title: 'Old', date: new Date(2026, 6, 1) },
    { id: 'soon', title: 'Soon', date: new Date(2026, 7, 10) },
    { id: 'later', title: 'Later', date: new Date(2026, 9, 1) },
    { id: 'today', title: 'Today', date: new Date(2026, 7, 4, 8, 0, 0) }
  ];
  const upcoming = stats.upcomingEvents(events, NOW, 4);
  assert.deepEqual(upcoming.map(event => event.id), ['today', 'soon', 'later']);
  assert.equal(stats.upcomingEvents(events, NOW, 2).length, 2);
});

test('greeting follows the local hour', () => {
  assert.equal(stats.greeting(new Date(2026, 7, 4, 8)), 'Good morning');
  assert.equal(stats.greeting(new Date(2026, 7, 4, 14)), 'Good afternoon');
  assert.equal(stats.greeting(new Date(2026, 7, 4, 20)), 'Good evening');
});

test('greetingName never greets the user as "System"', () => {
  assert.equal(stats.greetingName('System Admin'), 'Admin');
  assert.equal(stats.greetingName('admin'), 'Admin');
  assert.equal(stats.greetingName('Adaeze Okafor'), 'Adaeze');
  assert.equal(stats.greetingName('  '), 'there');
  assert.equal(stats.greetingName(null), 'there');
});

function makeDb() {
  return {
    student: {
      count: async () => 120,
      findMany: async ({ select }) => select?.class
        ? [{ class: { name: 'Primary 1A', level: 'Primary 1' } }, { class: { name: 'Primary 1B', level: 'Primary 1' } }, { class: { name: 'JSS 1A', level: 'JSS 1' } }]
        : [{ firstName: 'Ada', lastName: 'New', createdAt: new Date() }]
    },
    class: { count: async () => 12 },
    staff: { count: async () => 9, findMany: async () => [{ firstName: 'T', lastName: 'New', createdAt: new Date() }] },
    academicTerm: { findMany: async () => [{ name: 'First Term', session: '2026/2027', createdAt: new Date() }] },
    invoice: { findMany: async () => [], aggregate: async () => ({ _sum: { amount: 5000 } }) },
    // The route reads the real clock, so mock rows are relative to today.
    attendance: { findMany: async () => {
      const t = new Date(); const today = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 9);
      return [{ date: today, status: 'PRESENT' }, { date: today, status: 'ABSENT' }];
    } },
    calendarEvent: { findMany: async () => {
      const t = new Date();
      return [
        { id: 'past', title: 'Old', date: new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1), type: 'GENERAL', description: null },
        { id: 'next', title: 'Sports day', date: new Date(t.getFullYear(), t.getMonth(), t.getDate() + 16), type: 'SPORT', description: null }
      ];
    } }
  };
}

const next = { NextResponse: { json: (body, init) => Response.json(body, init) } };
const dashboardRoute = (session, finance) => load('src/app/api/dashboard/route.ts', {
  'next/server': next,
  '@/auth': { auth: async () => session },
  '@/lib/prisma': { prisma: makeDb() },
  '@/lib/permissions': { canViewSchoolFinance: () => finance },
  '@/lib/dashboard-stats': stats
});

test('dashboard API adds attendance, levels and events without leaking finance', async () => {
  const response = await dashboardRoute({ user: { role: 'STAFF', id: 's1' } }, false).GET();
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.data.attendanceWeek.length, 7);
  assert.equal(json.data.attendanceToday.present, 1);
  assert.equal(json.data.studentsByLevel[0].level, 'Primary 1');
  assert.deepEqual(json.data.upcomingEvents.map(event => event.id), ['next']);
  assert.equal('totalRevenue' in json.data, false);
  const financeResponse = await dashboardRoute({ user: { role: 'ADMIN', id: 'admin-1' } }, true).GET();
  assert.equal((await financeResponse.json()).data.totalRevenue, 5000);
  const forbidden = await dashboardRoute({ user: { role: 'STUDENT', id: 'x' } }, false).GET();
  assert.equal(forbidden.status, 403);
});

test('shell keeps every menu destination and drops the dark gradient', () => {
  const sidebar = fs.readFileSync('src/components/Sidebar.tsx', 'utf8');
  for (const path of ['/admissions', '/students', '/parents', '/staff', '/classes', '/timetable', '/calendar',
    '/school-attendance', '/sms-notifications', '/email-center', '/behavior', '/question-bank', '/exam-practice',
    '/internal-exams-new', '/portfolio', '/video-meetings', '/broadsheet', '/assessment-format', '/entrance-exam',
    '/cbt', '/study-hub', '/lesson-notes', '/hall-of-fame', '/trivia', '/chat', '/messaging', '/payments',
    '/configuration', '/change-password', '/help', '/ai-tutor', '/my-exams', '/reportsheet/']) {
    assert.ok(sidebar.includes(path), `sidebar lost ${path}`);
  }
  for (const file of ['src/components/Sidebar.tsx', 'src/components/MobileNav.tsx', 'src/components/GroupedMenu.tsx']) {
    assert.equal(fs.readFileSync(file, 'utf8').includes('from-[#0A192F]'), false, `${file} still dark`);
  }
});

test('dashboards keep their links and show only real numbers', () => {
  const admin = fs.readFileSync('src/app/dashboards/AdminDashboard.tsx', 'utf8');
  assert.match(admin, /href="\/calendar"/);
  assert.match(admin, /Upcoming events/);
  assert.match(admin, /Quick actions/i);
  assert.match(admin, /href="\/admissions"/);
  assert.equal(admin.includes('+8.2'), false);
  const student = fs.readFileSync('src/app/dashboards/StudentDashboard.tsx', 'utf8');
  for (const href of ['/ai-tutor', '/timetable', '/study-hub', '/portfolio', '/cbt', '/my-exams/']) {
    assert.ok(student.includes(href), `student dashboard lost ${href}`);
  }
  const parent = fs.readFileSync('src/app/dashboards/ParentDashboard.tsx', 'utf8');
  for (const href of ['/payments', '/reportsheet/', '/calendar', '/chat']) {
    assert.ok(parent.includes(href), `parent dashboard lost ${href}`);
  }
  const header = fs.readFileSync('src/components/Header.tsx', 'utf8');
  assert.equal(header.includes('Bell'), false); // no decorative unread dot
});

test('polish fixes: no orphan revenue card, no fake sparkline, no violet, no emoji greeting', () => {
  const admin = fs.readFileSync('src/app/dashboards/AdminDashboard.tsx', 'utf8');
  assert.equal(admin.includes('👋'), false);
  assert.equal(admin.includes('tone="purple"'), false);
  assert.match(admin, /No paid invoices yet/);
  assert.match(admin, /View payments/);
  assert.match(admin, /greetingName\(/);
  const primitives = fs.readFileSync('src/components/ui/primitives.tsx', 'utf8');
  assert.match(primitives, /Number\.isFinite/); // sparkline drops null points instead of faking a line
  assert.equal(primitives.includes('violet'), false);
  const student = fs.readFileSync('src/app/dashboards/StudentDashboard.tsx', 'utf8');
  assert.equal(student.includes('👋'), false);
  assert.equal(student.includes('violet'), false);
});

test('header carries quick search and a back button with role-safe pages', () => {
  const header = fs.readFileSync('src/components/Header.tsx', 'utf8');
  assert.match(header, /<QuickSearch/);
  assert.match(header, /<BackButton/);
  const quick = fs.readFileSync('src/components/QuickSearch.tsx', 'utf8');
  assert.match(quick, /metaKey.*ctrlKey|ctrlKey.*metaKey/);
  assert.match(quick, /toLowerCase\(\) === 'k'/);
  assert.ok(quick.includes('/configuration'), 'search should offer Configuration to super admin');
  assert.ok(quick.includes('isSuperAdmin'), 'super-admin pages must stay gated in search');
  assert.ok(quick.includes('canSeeFinance'), 'finance pages must stay gated in search');
  assert.ok(quick.includes("['ADMIN', 'STAFF', 'TEACHER']"), 'people search limited to staff-side roles');
  const back = fs.readFileSync('src/components/BackButton.tsx', 'utf8');
  assert.match(back, /ArrowLeft/);
  assert.ok(back.includes("pathname === '/dashboard'"), 'back hides on the dashboard');
  assert.match(back, /event\.altKey/);
});

test('search API is staff-only, returns names only, and ignores tiny queries', async () => {
  const captured = {};
  const prisma = {
    student: { findMany: async args => { captured.student = args; return [{ id: 'DIT/STU/001', firstName: 'Ada', lastName: 'Okafor', class: { name: 'Primary 1A' } }]; } },
    staff: { findMany: async args => { captured.staff = args; return [{ id: 'STF-1', firstName: 'Adaeze', lastName: 'Bello', role: 'TEACHER' }]; } },
    class: { findMany: async () => [] }
  };
  const searchRoute = session => load('src/app/api/search/route.ts', {
    'next/server': next,
    '@/auth': { auth: async () => session },
    '@/lib/prisma': { prisma }
  });
  const request = q => new Request(`https://ditmur.test/api/search?q=${q}`);
  const student = await searchRoute({ user: { role: 'STUDENT', id: 's1' } }).GET(request('ada'));
  assert.equal(student.status, 403);
  const parent = await searchRoute({ user: { role: 'PARENT', id: 'p1' } }).GET(request('ada'));
  assert.equal(parent.status, 403);
  const response = await searchRoute({ user: { role: 'STAFF', id: 't1' } }).GET(request('ada'));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.data.students[0].label, 'Ada Okafor');
  assert.equal(json.data.students[0].sub, 'Primary 1A');
  assert.equal(json.data.staff[0].label, 'Adaeze Bello');
  assert.equal(JSON.stringify(json.data).includes('email'), false);
  assert.equal(captured.student.where.status, 'ACTIVE');
  assert.match(JSON.stringify(captured.student.where), /firstName/);
  const tiny = await searchRoute({ user: { role: 'ADMIN', id: 'admin-1' } }).GET(request('a'));
  assert.deepEqual((await tiny.json()).data, { students: [], staff: [], classes: [] });
});
