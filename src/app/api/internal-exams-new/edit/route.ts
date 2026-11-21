import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { auth } from '@/auth';
import { isSameRequestOrigin } from '@/lib/request-origin';

export const dynamic = 'force-dynamic';
const error = (message: string, status = 400) => NextResponse.json({ success: false, error: message }, { status });
const clean = (value: unknown, max = 10000) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;

type DraftQuestion = { id?: string; bankId?: string; text: string; optionA: string; optionB: string; optionC: string; optionD: string; correctAnswer: string; explanation?: string | null };
type EditPayload = { id: string; classId?: string | null; title: string; description?: string | null; durationMinutes: number; totalMarks: number; passingMarks: number; startTime?: string | null; endTime?: string | null; shuffleQuestions: boolean; showResults: boolean; questions: DraftQuestion[] };

export async function PUT(req: Request) {
  try {
    const session = await auth();
    if (!session?.user || !['ADMIN', 'STAFF'].includes(session.user.role)) return error('Forbidden', 403);
    if (!isSameRequestOrigin(req)) return error('Request origin not allowed', 403);
    let data: EditPayload;
    try { data = await req.json(); } catch { return error('Invalid request'); }
    if (!data || typeof data !== 'object' || !clean(data.id, 150) || !clean(data.title, 300) ||
      (data.description != null && (typeof data.description !== 'string' || data.description.length > 5000)) ||
      !Number.isInteger(data.durationMinutes) || data.durationMinutes < 5 || data.durationMinutes > 300 ||
      !Number.isInteger(data.totalMarks) || !Number.isInteger(data.passingMarks) || data.passingMarks < 0 ||
      data.passingMarks > data.totalMarks || !Array.isArray(data.questions) || data.questions.length < 1 ||
      data.questions.length > 500 || data.totalMarks < data.questions.length ||
      typeof data.shuffleQuestions !== 'boolean' || typeof data.showResults !== 'boolean') return error('Check the exam details, marks and questions');
    if (data.classId !== undefined && data.classId !== null && !clean(data.classId, 150)) return error('Invalid class');
    if ((data.startTime != null && typeof data.startTime !== 'string') || (data.endTime != null && typeof data.endTime !== 'string')) return error('Check the exam schedule');
    const start = data.startTime ? new Date(data.startTime) : null;
    const end = data.endTime ? new Date(data.endTime) : null;
    if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime())) || (start && end && start >= end)) return error('Check the exam schedule');
    const questions: DraftQuestion[] = data.questions;
    if (questions.some(q => !q || (Boolean(q.id) === Boolean(q.bankId)) ||
      (q.id && !clean(q.id, 150)) || (q.bankId && !clean(q.bankId, 150)) ||
      !clean(q.text) || !clean(q.optionA) || !clean(q.optionB) || !clean(q.optionC) || !clean(q.optionD) ||
      !['A', 'B', 'C', 'D'].includes(q.correctAnswer) ||
      (q.explanation != null && (typeof q.explanation !== 'string' || q.explanation.length > 10000)))) return error('Check every question, answer and option');
    const ids = questions.filter(q => q.id).map(q => q.id!);
    const bankIds = questions.filter(q => q.bankId).map(q => q.bankId!);
    if (new Set(ids).size !== ids.length || new Set(bankIds).size !== bankIds.length) return error('Duplicate questions are not allowed');

    return await prisma.$transaction(async tx => {
      // The attempt-start endpoint takes this same lock before checking activity
      // and creating an attempt. This prevents a stale start racing an edit.
      await tx.$queryRaw`SELECT "id" FROM "InternalExamNew" WHERE "id" = ${data.id} FOR UPDATE`;
      const exam = await tx.internalExamNew.findUnique({
        where: { id: data.id }, include: { questions: true, _count: { select: { attempts: true } } }
      });
      if (!exam) return error('Exam not found', 404);
      if (exam.isActive || exam._count.attempts > 0) return error('Deactivate the exam first. Exams with student attempts cannot be edited.', 409);
      const targetClassId = data.classId === undefined ? exam.classId : (data.classId?.trim() || null);
      const classChanged = targetClassId !== exam.classId;
      if (classChanged && targetClassId && !(await tx.class.findUnique({ where: { id: targetClassId }, select: { id: true } }))) return error('Class not found');
      // A class change requires a fresh selection from that class's bank.
      // Existing snapshots remain untouched until the transaction commits.
      if (classChanged && ids.length > 0) return error('Choose new questions for the selected class');
      const old = new Map(exam.questions.map(q => [q.id, q]));
      if (ids.some(id => !old.has(id))) return error('A question does not belong to this exam');
      const banks = await tx.internalQuestionBank.findMany({ where: { id: { in: bankIds }, subjectId: exam.subjectId, isActive: true } });
      if (banks.length !== bankIds.length || banks.some(q => q.classId !== targetClassId)) return error('Some new questions are not available for this subject and class');
      const alreadySelected = new Set(ids.map(id => old.get(id)?.questionBankId).filter(Boolean));
      if (bankIds.some(id => alreadySelected.has(id))) return error('A selected question is already in the exam');
      const bankMap = new Map(banks.map(q => [q.id, q]));
      const sameSet = ids.length === exam.questions.length && bankIds.length === 0;
      const preserveMarks = sameSet && data.totalMarks === exam.totalMarks;

      await tx.internalExamNew.update({ where: { id: exam.id }, data: {
        title: data.title.trim(), description: data.description?.trim() || null, classId: targetClassId,
        durationMinutes: data.durationMinutes, totalMarks: data.totalMarks, passingMarks: data.passingMarks,
        startTime: start, endTime: end, shuffleQuestions: data.shuffleQuestions, showResults: data.showResults
      } });
      await tx.internalExamNewQuestion.deleteMany({ where: { examId: exam.id, id: { notIn: ids } } });
      for (const [index, q] of questions.entries()) {
        const marks = preserveMarks && q.id ? old.get(q.id)!.marks : Math.floor(data.totalMarks / questions.length) + (index < data.totalMarks % questions.length ? 1 : 0);
        const fields = { text: q.text.trim(), optionA: q.optionA.trim(), optionB: q.optionB.trim(),
          optionC: q.optionC.trim(), optionD: q.optionD.trim(), correctAnswer: q.correctAnswer,
          explanation: q.explanation?.trim() || null, marks, orderIndex: index + 1 };
        if (q.id) await tx.internalExamNewQuestion.update({ where: { id: q.id }, data: fields });
        else await tx.internalExamNewQuestion.create({ data: { ...fields, examId: exam.id,
          questionBankId: q.bankId!, imageUrl: bankMap.get(q.bankId!)!.imageUrl || null } });
      }
      return NextResponse.json({ success: true, data: { id: exam.id } });
    });
  } catch (e) {
    console.error('Edit internal exam error:', e instanceof Error ? e.name : 'unknown');
    return error('Could not save exam. Please try again.', 500);
  }
}
