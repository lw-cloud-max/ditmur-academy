import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { sectionForLevel, SECTION_LABELS, type TriviaSection } from '@/lib/trivia';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };

type PupilRow = { id: string; firstName: string; lastName: string; class: { name: string; level: string } | null };

/**
 * Staff-only participation board for a broadcast (latest by default):
 * who played, best scores, perfect runs, and who has not played yet —
 * counted against the broadcast's own audience (its section).
 */
export async function GET(req: Request) {
  try {
    const session = await auth();
    const role = session?.user?.role;
    if (role !== 'STAFF' && role !== 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Only teachers and admins can see trivia results.' }, { status: 403, headers: noStore });
    }
    const broadcastId = new URL(req.url).searchParams.get('broadcastId')?.trim() || undefined;
    const broadcast = broadcastId
      ? await prisma.triviaBroadcast.findFirst({ where: { id: broadcastId } })
      : await prisma.triviaBroadcast.findFirst({ orderBy: { createdAt: 'desc' } });
    if (!broadcast) return NextResponse.json({ success: true, data: null }, { headers: noStore });

    const section = (broadcast.section ?? 'ALL') as TriviaSection;
    const pupils = await prisma.student.findMany({
      select: { id: true, firstName: true, lastName: true, class: { select: { name: true, level: true } } }
    });
    const audience = (pupils as PupilRow[]).filter(pupil =>
      section === 'ALL' ? true : sectionForLevel(pupil.class?.level ?? null) === section
    );
    const attempts = await prisma.triviaAttempt.findMany({
      where: { broadcastId: broadcast.id },
      select: { studentId: true, score: true, total: true, completedAt: true }
    });
    const bestByStudent = new Map<string, { score: number; total: number; completedAt: Date }>();
    for (const row of attempts) {
      const existing = bestByStudent.get(row.studentId);
      if (!existing || row.score > existing.score) bestByStudent.set(row.studentId, row);
    }
    const fullName = (pupil: PupilRow) => `${pupil.firstName} ${pupil.lastName}`.trim();
    const rows = audience
      .filter(pupil => bestByStudent.has(pupil.id))
      .map(pupil => {
        const attempt = bestByStudent.get(pupil.id)!;
        return {
          studentId: pupil.id, name: fullName(pupil), className: pupil.class?.name ?? 'No class',
          score: attempt.score, total: attempt.total, completedAt: attempt.completedAt.toISOString()
        };
      })
      .sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name));
    const notPlayed = audience
      .filter(pupil => !bestByStudent.has(pupil.id))
      .map(pupil => ({ studentId: pupil.id, name: fullName(pupil), className: pupil.class?.name ?? 'No class' }))
      .sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name));

    return NextResponse.json({ success: true, data: {
      broadcast: {
        id: broadcast.id, subject: broadcast.subject, section,
        sectionLabel: SECTION_LABELS[section], createdAt: broadcast.createdAt.toISOString()
      },
      audienceCount: audience.length,
      playedCount: rows.length,
      perfectCount: rows.filter(row => row.total > 0 && row.score === row.total).length,
      rows,
      notPlayed
    } }, { headers: noStore });
  } catch (error) {
    console.error('Trivia results load failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Could not load trivia results.' }, { status: 500, headers: noStore });
  }
}
