import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const read = file => fs.readFileSync(file, 'utf8');

test('attendance register saves Present in one tap, per pupil and whole class', () => {
  const page = read('src/app/school-attendance/page.tsx');
  assert.ok(page.includes('handleQuickPresent'), 'one-tap present handler missing');
  assert.ok(page.includes('handleMarkAllPresent'), 'mark-all handler missing');
  assert.ok(page.includes('Mark all present'), 'mark-all button missing');
  assert.ok(page.includes('saveAttendanceRows'), 'shared save helper missing');
  assert.match(page, /aria-label=\{`Mark \$\{student\.firstName\}/);
  assert.ok(page.includes('One tap saves as Present'), 'one-tap affordance hint missing');
  // Existing bulk flow is preserved, not replaced.
  assert.ok(page.includes('Save Register'), 'bulk save button lost');
  assert.ok(page.includes('handleMarkAttendance'), 'Absent/Late selection lost');
  assert.ok(page.includes('presentCount'), 'live counts lost');
  // Quick saves go through the same attendance API + behavior points path.
  const helper = page.slice(page.indexOf('saveAttendanceRows'), page.indexOf('handleQuickPresent'));
  assert.ok(helper.includes("fetch('/api/attendance'"), 'helper must post to attendance API');
  assert.ok(helper.includes("fetch('/api/behavior/auto'"), 'helper must keep behavior points');
});

test('all three student exam pages show one question at a time with prev/next and a top timer', () => {
  const takeNew = read('src/app/my-exams/[id]/take/page.tsx');
  const takeLegacy = read('src/app/cbt/[id]/page.tsx');
  const takeInternal = read('src/app/cbt/internal/[id]/page.tsx');
  for (const [name, page] of [['my-exams take', takeNew], ['legacy cbt', takeLegacy], ['internal cbt', takeInternal]]) {
    assert.ok(page.includes('currentIndex'), `${name}: paging state missing`);
    assert.ok(page.includes('ChevronLeft') && page.includes('ChevronRight'), `${name}: prev/next icons missing`);
    assert.ok(page.includes('aria-label="Previous question"'), `${name}: previous button missing`);
    assert.ok(page.includes('aria-label="Next question"'), `${name}: next button missing`);
    assert.match(page, /Question \{safeIndex \+ 1\} of \{totalQuestions\}/, `${name}: question counter missing`);
    assert.ok(page.includes('sticky top-0'), `${name}: timer header must stick to the top`);
    assert.ok(page.includes('Clock'), `${name}: timer missing`);
  }
  // The old render-every-question lists are gone.
  assert.equal(takeNew.includes('sitting.questions.map'), false, 'new take page still lists all questions');
  assert.equal(takeLegacy.includes('sections.map'), false, 'legacy cbt still lists all questions');
  assert.equal(takeInternal.includes('questions.map((q, index)'), false, 'internal cbt still lists all questions');
  // Timer stays unmistakable on the new take page, and submit flows survive.
  assert.ok(takeNew.includes('tabular-nums'), 'new take timer should not jitter');
  assert.ok(takeNew.includes('Submit your exam now?'), 'new take confirm lost');
  assert.ok(takeLegacy.includes('Are you sure you want to submit your exam?'), 'legacy confirm lost');
  assert.ok(takeInternal.includes('Are you sure you want to submit your exam?'), 'internal confirm lost');
  // Auto-submit on timeout is preserved everywhere.
  assert.ok(takeLegacy.includes('handleSubmitExam(true)'), 'legacy auto-submit lost');
  assert.ok(takeNew.includes('submit(true)'), 'new take auto-submit lost');
});
