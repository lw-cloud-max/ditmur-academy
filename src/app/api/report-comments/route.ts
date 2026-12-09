import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { isSameRequestOrigin } from '@/lib/request-origin';

export const dynamic = 'force-dynamic';
class CommentConflict extends Error {}
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };
const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status, headers: noStore });

export async function PUT(req: Request) {
  try {
    const session = await auth();
    if (!session?.user || !['STAFF', 'ADMIN'].includes(session.user.role)) return fail('Teachers and admins only', 403);
    if (!isSameRequestOrigin(req)) return fail('Invalid request origin', 403);
    let body: unknown;
    try { body = await req.json(); } catch { return fail('Invalid request', 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Invalid request', 400);
    const { classId, studentId, term, teacherComment, headComment, expectedTeacherComment, expectedHeadComment } = body as Record<string, unknown>;
    const validId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 150 && v.trim() === v;
    const validComment = (v: unknown): v is string | null => v === null || (typeof v === 'string' && v.length <= 500);
    if (!validId(classId) || !validId(studentId) || typeof term !== 'string' || term.trim().length < 3 || term.trim().length > 120 ||
      !validComment(teacherComment) || !validComment(headComment) || !validComment(expectedTeacherComment) || !validComment(expectedHeadComment)) return fail('Invalid class, student, term or comments (maximum 500 characters)', 400);
    const cleanTerm = term.trim();
    const result = await prisma.$transaction(async tx => {
      if (session.user.role === 'STAFF') {
        const assignment = await tx.classTeacher.findUnique({ where: { classId_staffId: { classId, staffId: session.user.id } }, select: { classId: true } });
        if (!assignment) return { error: 'Only assigned class teachers and admins can save comments', status: 403 } as const;
      }
      const student = await tx.student.findFirst({ where: { id: studentId, classId, status: 'ACTIVE' }, select: { id: true } });
      if (!student) return { error: 'Student is not active in this class', status: 400 } as const;
      // Lock/upsert the approval row first, serializing against approvals. No
      // draft comments remain visible under the prior class-term approval.
      await tx.reportRelease.upsert({ where: { classId_term: { classId, term: cleanTerm } },
        update: { approvedAt: null, approvedBy: null }, create: { classId, term: cleanTerm } });
      const existing = await tx.reportComment.findUnique({ where: { studentId_term: { studentId, term: cleanTerm } },
        select: { teacherComment: true, headComment: true } });
      if ((existing?.teacherComment ?? null) !== expectedTeacherComment || (existing?.headComment ?? null) !== expectedHeadComment) {
        throw new CommentConflict('Comments changed since this report was opened. Refresh and try again.');
      }
      await tx.reportComment.upsert({ where: { studentId_term: { studentId, term: cleanTerm } },
        update: { teacherComment, headComment }, create: { studentId, term: cleanTerm, teacherComment, headComment } });
      return { success: true } as const;
    });
    if (result.error) return fail(result.error, result.status);
    return NextResponse.json({ success: true, message: 'Comments saved. A super admin must approve this class and term again.' }, { headers: noStore });
  } catch (error) {
    if (error instanceof CommentConflict) return fail(error.message, 409);
    console.error('Save report comments error:', error instanceof Error ? error.name : 'unknown');
    return fail('Could not save comments. Please try again.', 500);
  }
}
