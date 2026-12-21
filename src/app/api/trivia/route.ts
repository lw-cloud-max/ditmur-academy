import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { stripAnswers, validateTriviaContent, TRIVIA_SUBJECTS, type TriviaQuestion } from '@/lib/trivia';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };

/** Latest broadcast with answers stripped; includes the caller's best attempt. */
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
    const broadcast = await prisma.triviaBroadcast.findFirst({ orderBy: { createdAt: 'desc' } });
    if (!broadcast) return NextResponse.json({ success: true, data: null }, { headers: noStore });
    const questions = broadcast.questions as TriviaQuestion[];
    let attempt: { score: number; total: number; completedAt: string } | null = null;
    if (session.user.role === 'STUDENT') {
      const row = await prisma.triviaAttempt.findUnique({
        where: { studentId_broadcastId: { studentId: session.user.id, broadcastId: broadcast.id } },
        select: { score: true, total: true, completedAt: true }
      });
      if (row) attempt = { score: row.score, total: row.total, completedAt: row.completedAt.toISOString() };
    }
    return NextResponse.json({ success: true, data: {
      id: broadcast.id, subject: broadcast.subject, fact: broadcast.fact, quote: broadcast.quote,
      questions: stripAnswers(questions), questionCount: questions.length,
      createdAt: broadcast.createdAt.toISOString(), attempt
    } }, { headers: noStore });
  } catch (error) {
    console.error('Trivia load failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Could not load today’s trivia.' }, { status: 500, headers: noStore });
  }
}

/** Staff publish a generated trivia set; it becomes the live challenge immediately. */
export async function POST(req: Request) {
  try {
    const session = await auth();
    const role = session?.user?.role;
    if (role !== 'STAFF' && role !== 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Only teachers and admins can broadcast trivia.' }, { status: 403, headers: noStore });
    }
    const body = (await req.json()) as Record<string, unknown>;
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    if (!TRIVIA_SUBJECTS.includes(subject as typeof TRIVIA_SUBJECTS[number])) {
      return NextResponse.json({ success: false, error: 'Choose one of the listed subject areas.' }, { status: 400, headers: noStore });
    }
    const content = validateTriviaContent(body);
    if (!content) {
      return NextResponse.json({ success: false, error: 'The trivia set is incomplete or malformed. Generate a fresh set and try again.' }, { status: 400, headers: noStore });
    }
    const created = await prisma.triviaBroadcast.create({
      data: { subject, fact: content.fact, quote: content.quote, questions: content.questions, createdById: session?.user?.id ?? null }
    });
    return NextResponse.json({ success: true, data: { id: created.id, createdAt: created.createdAt.toISOString() },
      message: 'Trivia broadcast is live for all students now.' }, { headers: noStore });
  } catch (error) {
    console.error('Trivia broadcast failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Could not broadcast trivia. Try again.' }, { status: 500, headers: noStore });
  }
}
