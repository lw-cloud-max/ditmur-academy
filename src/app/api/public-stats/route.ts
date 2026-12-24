import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Aggregate school numbers for the public landing page stats band.
 * Counts only — no names, emails or any personal data — so it is safe
 * to serve without authentication.
 */
export async function GET() {
  try {
    const [students, staff, classes] = await Promise.all([
      prisma.student.count({ where: { status: 'ACTIVE' } }),
      prisma.staff.count({ where: { status: 'ACTIVE' } }),
      prisma.class.count()
    ]);
    return NextResponse.json(
      { success: true, data: { students, staff, classes } },
      { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } }
    );
  } catch (error) {
    console.error('Public stats failed:', error);
    return NextResponse.json({ success: false, error: 'Unavailable' }, { status: 500 });
  }
}
