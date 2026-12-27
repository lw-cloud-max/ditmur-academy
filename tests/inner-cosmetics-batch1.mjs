import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const read = file => fs.readFileSync(file, 'utf8');

const PAGES = [
  { file: 'src/app/admissions/page.tsx', eyebrow: 'Admissions & People', title: 'New Admission', keep: ['submitForm', '/api/admissions', 'Student Details', 'Parent / Guardian Details'] },
  { file: 'src/app/classes/page.tsx', eyebrow: 'School Operations', title: 'Classes', keep: ['/api/classes/assign-teacher', 'Search classes by name', 'filteredClasses'] },
  { file: 'src/app/staff/page.tsx', eyebrow: 'Admissions & People', title: 'Staff Directory', keep: ['Add Staff Member', "setIsModalOpen(true)", '/api/credentials/reset', 'roleFilter'] },
  { file: 'src/app/students/page.tsx', eyebrow: 'Admissions & People', title: 'Students Directory', keep: ['/students/new', '/students/preserve-id', 'My Children', 'View Academic Results', 'canAddStudent'] },
  { file: 'src/app/calendar/page.tsx', eyebrow: 'School Operations', title: 'School Calendar', keep: ['Add Event', 'setIsModalOpen(true)', '/api/calendar', 'isReadOnly'] },
  { file: 'src/app/timetable/page.tsx', eyebrow: 'School Operations', title: 'Class Timetable', keep: ['Add Time Block', 'disabled={!selectedClass}', 'Viewing Schedule For', 'isReadOnly'] }
];

test('batch 1 pages use the shared PageHead with their group eyebrow and original title', () => {
  for (const page of PAGES) {
    const source = read(page.file);
    assert.ok(source.includes("import { PageHead } from '@/components/ui/primitives';"), `${page.file}: PageHead import missing`);
    assert.ok(source.includes(`eyebrow="${page.eyebrow}"`), `${page.file}: eyebrow missing`);
    assert.ok(source.includes(`title="${page.title}"`), `${page.file}: title changed`);
    assert.equal(source.includes('<h1'), false, `${page.file}: old hand-rolled h1 remains`);
    for (const needle of page.keep) {
      assert.ok(source.includes(needle), `${page.file}: lost ${needle}`);
    }
  }
});

test('batch 1 pages share the standard container and card panel language', () => {
  for (const page of PAGES) {
    const source = read(page.file);
    assert.ok(source.includes('animation-fade-in'), `${page.file}: fade-in container missing`);
    assert.ok(source.includes('rounded-card'), `${page.file}: card panels not standardized`);
    assert.ok(source.includes('shadow-card'), `${page.file}: card shadow not standardized`);
  }
});

test('role gates on batch 1 page actions are unchanged', () => {
  const staff = read('src/app/staff/page.tsx');
  assert.ok(staff.includes('isSuperAdmin &&'), 'staff add button lost its super-admin gate');
  const students = read('src/app/students/page.tsx');
  assert.ok(students.includes('isSuperAdmin && <Link href="/students/preserve-id"'), 'preserve-id super-admin gate lost');
  assert.ok(students.includes('canAddStudent &&'), 'add-student gate lost');
  const calendar = read('src/app/calendar/page.tsx');
  assert.ok(calendar.includes('!isReadOnly &&'), 'calendar read-only gate lost');
  const timetable = read('src/app/timetable/page.tsx');
  assert.ok(timetable.includes('!isReadOnly &&'), 'timetable read-only gate lost');
});
