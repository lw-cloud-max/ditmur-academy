import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { auth } from '@/auth';

export const dynamic = 'force-dynamic';

/**
 * Quick-search people index for the header search bar.
 * Staff-side roles only (ADMIN / STAFF / TEACHER). Students and parents
 * get page-only search in the client, so this route never runs for them.
 * Returns display names and links only — never emails, phone numbers or
 * any other contact detail — capped at five rows per category.
 */
const PEOPLE_ROLES = ['ADMIN', 'STAFF', 'TEACHER'];

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user || !PEOPLE_ROLES.includes(session.user.role)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    const query = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 60);
    if (query.length < 2) {
      return NextResponse.json({ success: true, data: { students: [], staff: [], classes: [] } });
    }
    const tokens = query.split(/\s+/).filter(token => token.length >= 2).slice(0, 4);
    const nameMatch = (fields: string[]) => ({
      AND: tokens.map(token => ({
        OR: fields.map(field => ({ [field]: { contains: token, mode: 'insensitive' as const } }))
      }))
    });
    const [students, staff, classes] = await Promise.all([
      prisma.student.findMany({
        where: { status: 'ACTIVE', ...nameMatch(['firstName', 'lastName', 'id']) },
        orderBy: { firstName: 'asc' }, take: 5,
        select: { id: true, firstName: true, lastName: true, class: { select: { name: true } } }
      }),
      prisma.staff.findMany({
        where: { status: 'ACTIVE', ...nameMatch(['firstName', 'lastName', 'id']) },
        orderBy: { firstName: 'asc' }, take: 5,
        select: { id: true, firstName: true, lastName: true, role: true }
      }),
      prisma.class.findMany({
        where: { OR: [
          { name: { contains: query, mode: 'insensitive' } },
          { level: { contains: query, mode: 'insensitive' } }
        ] },
        orderBy: { name: 'asc' }, take: 5,
        select: { id: true, name: true, level: true }
      })
    ]);
    return NextResponse.json({ success: true, data: {
      students: students.map(student => ({
        id: student.id, label: `${student.firstName} ${student.lastName}`,
        sub: student.class?.name || 'No class assigned'
      })),
      staff: staff.map(member => ({
        id: member.id, label: `${member.firstName} ${member.lastName}`,
        sub: member.role || 'Staff'
      })),
      classes: classes.map(cls => ({ id: cls.id, label: cls.name, sub: cls.level || 'Class' }))
    } });
  } catch (error) {
    console.error('Quick search failed:', error);
    return NextResponse.json({ success: false, error: 'Search failed' }, { status: 500 });
  }
}
