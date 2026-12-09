const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const mod={exports:{}};
new Function('require','module','exports',ts.transpileModule(fs.readFileSync('src/lib/report-display.ts','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(require,mod,mod.exports);
const {attendanceSessions,reportResumptionDate,finalGrade,reportComments}=mod.exports;
test('report sessions double daily totals without changing saved attendance',()=>{
 assert.equal(attendanceSessions(50),100);assert.equal(attendanceSessions(57),114);assert.equal(attendanceSessions(0),0);
 const src=fs.readFileSync('src/components/ReportSheet.tsx','utf8');
 for(const name of ['schoolDaysOpened','presentDays','absentDays']) assert.ok(src.includes(`attendanceSessions(attendanceSummary.${name})`));
 assert.doesNotMatch(src,/>Not Marked:</);
 assert.doesNotMatch(src,/Present \(including late\):/);
});
test('January 11 applies to First Term 2026-2027 only; other terms keep existing date',()=>{
 for(const term of ['First Term 2026-2027','First Term 2026/2027','First Term 2026–2027']) assert.equal(reportResumptionDate(term),'January 11, 2027');
 for(const term of ['Second Term 2026-2027','First Term 2027-2028','Term 1 - 2024']) assert.equal(reportResumptionDate(term),'2026-01-04');
});
test('bulk view uses shared reports and staff gate with bounded parallel attendance',()=>{
 const src=fs.readFileSync('src/app/reportsheet/bulk/[classId]/page.tsx','utf8');
 assert.match(src,/role === 'ADMIN'.*role === 'STAFF'/);assert.match(src,/if \(!canView\)/);
 assert.match(src,/Math.min\(4, report.students.length\)/);assert.match(src,/bulkAttendance=/);
 assert.match(src,/window\.print\(\)/);assert.match(src,/document.querySelectorAll\('\.bulk-report \.print-container'\)/);
 const report=fs.readFileSync('src/components/ReportSheet.tsx','utf8');
 assert.match(report,/student.imageUrl/);assert.match(report,/No photo/);assert.match(report,/bulk-report/);
});

test('overall final grade follows the printed A to F rating scale at each boundary',()=>{
 for(const [average,grade] of [[100,'A'],[75,'A'],[74.99,'B'],[65,'B'],[64.99,'C'],[55,'C'],[54.99,'D'],[45,'D'],[44.99,'E'],[40,'E'],[39.99,'F'],[0,'F']]) assert.equal(finalGrade(average),grade);
 const report=fs.readFileSync('src/components/ReportSheet.tsx','utf8');
 const broad=fs.readFileSync('src/app/broadsheet/page.tsx','utf8');
 assert.match(report,/finalGrade\(student\.average\)/); assert.doesNotMatch(report,/getRemark\(student\.average\)\[0\]/);
 assert.match(broad,/finalGrade\(selectedStudent\.average\)/);
});

test('default comments match overall grades and do not claim an ungraded student failed',()=>{
 const expected = [[80, /excellent/i], [70, /very good/i], [60, /good/i], [50, /fair/i], [42, /seek help/i], [25, /support/i]];
 for(const [average,pattern] of expected) {
   const comments=reportComments(average, 3); assert.match(comments.teacher,pattern); assert.ok(comments.head);
 }
 assert.match(reportComments(0,0).teacher,/no graded subjects/i);
 assert.match(reportComments(NaN,1).head,/not available/i);
 const src=fs.readFileSync('src/components/ReportSheet.tsx','utf8');
 assert.match(src,/reportComments\(student.average, student.subjectsTaken\)/);
 assert.match(src,/currentComments.teacher \?\? comments.teacher/); assert.match(src,/currentComments.head \?\? comments.head/);
 assert.match(src,/print:inline/); assert.match(src,/student.subjectsTaken \? finalGrade\(student.average\) : 'N\/A'/);
});
