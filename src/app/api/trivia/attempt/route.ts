import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { gradeTrivia, TRIVIA_QUESTION_COUNT, type TriviaQuestion } from '@/lib/trivia';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };

/** Students submit their picks; grading happens here so answers never ship to browsers. */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (session?.user?.role !== 'STUDENT') {
      return NextResponse.json({ success: false, error: 'Only students can attempt the trivia challenge.' }, { status: 403, headers: noStore });
    }
    const body = (await req.json()) as Record<string, unknown>;
    const broadcastId = typeof body.broadcastId === 'string' ? body.broadcastId.trim() : '';
    if (!broadcastId) return NextResponse.json({ success: false, error: 'No active trivia broadcast.' }, { status: 400, headers: noStore });
    const broadcast = await prisma.triviaBroadcast.findUnique({ where: { id: broadcastId }, select: { id: true, questions: true } });
    if (!broadcast) return NextResponse.json({ success: false, error: 'No active trivia broadcast.' }, { status: 404, headers: noStore });
    const questions = broadcast.questions as TriviaQuestion[];
    if (questions.length !== TRIVIA_QUESTION_COUNT) {
      return NextResponse.json({ success: false, error: 'This broadcast is malformed. Ask a teacher to rebroadcast.' }, { status: 500, headers: noStore });
    }
    const score = gradeTrivia(questions, body.answers);
    if (score === null) return NextResponse.json({ success: false, error: 'Answer every question before submitting.' }, { status: 400, headers: noStore });

    const existing = await prisma.triviaAttempt.findUnique({
      where: { studentId_broadcastId: { studentId: session.user.id, broadcastId } }, select: { score: true }
    });
    const best = Math.max(score, existing?.score ?? 0);
    await prisma.triviaAttempt.upsert({
      where: { studentId_broadcastId: { studentId: session.user.id, broadcastId } },
      create: { studentId: session.user.id, broadcastId, score, total: questions.length },
      update: existing && existing.score >= score ? {} : { score, total: questions.length, completedAt: new Date() }
    });
    return NextResponse.json({ success: true, data: { score, total: questions.length, best, perfect: score === questions.length } }, { headers: noStore });
  } catch (error) {
    console.error('Trivia attempt failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Could not record your attempt. Try again.' }, { status: 500, headers: noStore });
  }
}
