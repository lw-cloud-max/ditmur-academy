import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const read = file => fs.readFileSync(file, 'utf8');
const EYE = 'eyebrow="Learning & Assessment"';

test('learning list pages use PageHead with original titles and actions', () => {
  const cases = [
    { file: 'src/app/question-bank/page.tsx', title: 'JAMB, WAEC & NECO Question Bank', keep: ['Select Exam Type', 'subjectsByExam', 'Manage past questions for exam practice'] },
    { file: 'src/app/internal-question-bank/page.tsx', title: 'Internal Exam Question Bank', keep: ['Bulk Upload', 'Add Question', 'setIsBulkUploading(true)', 'setIsAdding(true)', 'Total Questions'] },
    { file: 'src/app/internal-exams-new/page.tsx', title: 'Internal Exams', keep: ['href="/internal-question-bank"', 'href="/internal-exams-new/create"', 'How to create an exam'] },
    { file: 'src/app/internal-exams/page.tsx', title: 'Internal Exams (CBT)', keep: ['Create Internal Exam', "activeTab === 'exams'", 'Live Exams', 'Global Question Bank'] },
    { file: 'src/app/lesson-notes/page.tsx', title: 'Lesson Notes', keep: ['Generate complete lesson note', 'Only teachers and admins can manage lesson notes', 'setForm'] },
    { file: 'src/app/entrance-exam/page.tsx', title: 'Entrance Exams (CBT)', keep: ['Create New Exam', 'setIsModalOpen(true)', 'No entrance exams configured'] }
  ];
  for (const { file, title, keep } of cases) {
    const source = read(file);
    assert.ok(source.includes("import { PageHead } from '@/components/ui/primitives';"), `${file}: PageHead import missing`);
    assert.ok(source.includes(EYE), `${file}: eyebrow missing`);
    assert.ok(source.includes(`title="${title}"`), `${file}: title changed`);
    assert.equal(source.includes('<h1'), false, `${file}: old h1 remains`);
    assert.ok(source.includes('rounded-card'), `${file}: panels not standardized`);
    for (const needle of keep) assert.ok(source.includes(needle), `${file}: lost ${needle}`);
  }
});

test('student-facing exam pages keep their centered hero with the brand tile', () => {
  const myExams = read('src/app/my-exams/page.tsx');
  assert.ok(myExams.includes('from-brand-800 to-brand-600'), 'my-exams tile gradient not branded');
  assert.ok(myExams.includes('ring-gold-400/30'), 'my-exams gold ring missing');
  assert.ok(myExams.includes('>My Exams</h1>'), 'my-exams title lost');
  assert.ok(myExams.includes('Take your scheduled internal exams'), 'my-exams subtitle lost');
  assert.ok(myExams.includes('Start Exam'), 'my-exams instructions lost');
  const practice = read('src/app/exam-practice/page.tsx');
  assert.ok(practice.includes('from-brand-800 to-brand-600'), 'practice tile gradient not branded');
  assert.ok(practice.includes('ring-gold-400/30'), 'practice gold ring missing');
  assert.ok(practice.includes('JAMB, WAEC & NECO CBT Practice'), 'practice title lost');
  assert.ok(practice.includes('Configure Practice'), 'practice config lost');
  assert.ok((practice.match(/animation-fade-in/g) || []).length >= 4, 'practice views lost fade-in roots');
});
