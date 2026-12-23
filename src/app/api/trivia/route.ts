import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { sectionForLevel, stripAnswers, validateTriviaContent, TRIVIA_SECTIONS, TRIVIA_SUBJECTS, SECTION_LABELS, type TriviaQuestion, type TriviaSection, type PupilSection } from '@/lib/trivia';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };

/** Latest broadcast the caller may see, with answers stripped. */
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
    const isStudent = session.user.role === 'STUDENT';
    let pupilSection: PupilSection = 'UNKNOWN';
    if (isStudent) {
      const pupil = await prisma.student.findUnique({
        where: { id: session.user.id },
        select: { class: { select: { level: true } } }
      });
      pupilSection = sectionForLevel(pupil?.class?.level ?? null);
    }
    const broadcast = await prisma.triviaBroadcast.findFirst({
      orderBy: { createdAt: 'desc' },
      // Pupils only see whole-school broadcasts or ones aimed at their section.
      // Early-years/unknown levels never match a section-scoped broadcast.
      where: isStudent ? { OR: [{ section: 'ALL' }, { section: pupilSection }] } : undefined
    });
    if (!broadcast) return NextResponse.json({ success: true, data: null }, { headers: noStore });
    const questions = broadcast.questions as TriviaQuestion[];
    let attempt: { score: number; total: number; completedAt: string } | null = null;
    if (isStudent) {
      const row = await prisma.triviaAttempt.findUnique({
        where: { studentId_broadcastId: { studentId: session.user.id, broadcastId: broadcast.id } },
        select: { score: true, total: true, completedAt: true }
      });
      if (row) attempt = { score: row.score, total: row.total, completedAt: row.completedAt.toISOString() };
    }
    return NextResponse.json({ success: true, data: {
      id: broadcast.id, subject: broadcast.subject, section: broadcast.section, fact: broadcast.fact, quote: broadcast.quote,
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
    const rawSection = typeof body.section === 'string' ? body.section.trim() : '';
    const section: TriviaSection = rawSection === '' ? 'ALL' : rawSection as TriviaSection;
    if (!TRIVIA_SECTIONS.includes(section)) {
      return NextResponse.json({ success: false, error: 'Choose who the broadcast is for: whole school, primary or secondary.' }, { status: 400, headers: noStore });
    }
    const content = validateTriviaContent(body);
    if (!content) {
      return NextResponse.json({ success: false, error: 'The trivia set is incomplete or malformed. Generate a fresh set and try again.' }, { status: 400, headers: noStore });
    }
    const created = await prisma.triviaBroadcast.create({
      data: { subject, section, fact: content.fact, quote: content.quote, questions: content.questions, createdById: session?.user?.id ?? null }
    });
    return NextResponse.json({ success: true, data: { id: created.id, createdAt: created.createdAt.toISOString() },
      message: `Trivia broadcast is live for ${SECTION_LABELS[section]} now.` }, { headers: noStore });
  } catch (error) {
    console.error('Trivia broadcast failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Could not broadcast trivia. Try again.' }, { status: 500, headers: noStore });
  }
}
