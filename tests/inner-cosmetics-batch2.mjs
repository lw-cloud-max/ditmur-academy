import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const read = file => fs.readFileSync(file, 'utf8');

test('parents page uses PageHead and keeps its super-admin tools and gates', () => {
  const page = read('src/app/parents/page.tsx');
  assert.ok(page.includes("import { PageHead } from '@/components/ui/primitives';"), 'PageHead import missing');
  assert.ok(page.includes('eyebrow="Admissions & People"'), 'eyebrow missing');
  assert.ok(page.includes('title="Parents Directory"'), 'title changed');
  assert.ok(page.includes('href="/parent-reconciliation"'), 'roster preview link lost');
  assert.ok(page.includes('href="/parent-households"'), 'households link lost');
  assert.ok(page.includes('isSuperAdmin &&'), 'super-admin gate lost');
  assert.ok(page.includes('Preview Excel parent roster (no changes)'), 'roster label changed');
  assert.ok(page.includes('Search by parent name, email, phone, or student name...'), 'search changed');
  assert.ok(page.includes("fetch('/api/parents'"), 'data fetch lost');
  assert.ok(page.includes('rounded-card') && page.includes('shadow-card'), 'panels not standardized');
  assert.equal(page.includes('<h1'), false, 'old h1 remains');
});

test('student detail keeps its profile layout with brand cover and card language', () => {
  const page = read('src/app/students/[id]/page.tsx');
  assert.ok(page.includes('animation-fade-in'), 'fade-in container missing');
  assert.ok(page.includes('from-brand-800 via-brand-700 to-brand-600'), 'brand cover missing');
  assert.equal(page.includes('to-indigo-600'), false, 'indigo cover remains');
  assert.ok(page.includes('href="/students"'), 'back link lost');
  assert.ok(page.includes('Back to Directory'), 'back label lost');
  // Photo upload permission gate and parent details are untouched.
  assert.ok(page.includes('canUploadImage'), 'upload gate lost');
  assert.ok(page.includes('handleImageUpload'), 'upload handler lost');
  for (const label of ['Academic Information', 'Parent / Guardian', 'Full Name', 'Phone', 'Email', 'Enrollment Date']) {
    assert.ok(page.includes(label), `lost section label ${label}`);
  }
  assert.ok((page.match(/rounded-card/g) || []).length >= 3, 'info cards not standardized');
});

test('payments page uses Finance PageHead and keeps read-only and bank-transfer flows', () => {
  const page = read('src/app/payments/page.tsx');
  assert.ok(page.includes("import { PageHead } from '@/components/ui/primitives';"), 'PageHead import missing');
  assert.ok(page.includes('eyebrow="Finance"'), 'Finance eyebrow missing');
  assert.ok(page.includes('title="Payments & Fees"'), 'title changed');
  assert.ok(page.includes('Create New Invoice'), 'create invoice action lost');
  assert.ok(page.includes('setIsModalOpen(true)'), 'invoice modal trigger lost');
  assert.ok(page.includes('!isReadOnly &&'), 'read-only gate lost');
  assert.ok(page.includes('invoices and pay by school bank transfer'), 'parent subtitle changed');
  assert.ok(page.includes('Pay by bank transfer'), 'bank transfer section lost');
  assert.ok(page.includes('Copy school account number'), 'copy-account action lost');
  assert.ok(page.includes('Total Revenue Collected'), 'staff stat label changed');
  assert.ok(page.includes('Outstanding Balance'), 'parent stat label changed');
  assert.ok(page.includes('rounded-card') && page.includes('shadow-card'), 'panels not standardized');
  assert.equal(page.includes('<h1'), false, 'old h1 remains');
});
