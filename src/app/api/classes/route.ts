import { NextResponse } from "next/server";
import type { Prisma } from '@prisma/client';
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { isSuperAdmin } from "@/lib/permissions";

export const dynamic = 'force-dynamic';

const teacherSummary = { id: true, firstName: true, lastName: true, role: true, status: true } as const;
type TeacherSummary = { id: string; firstName: string; lastName: string; role: string; status: string };
type ClassTeacherSummary = Prisma.ClassGetPayload<true> & {
  teacher?: TeacherSummary | null;
  teacherAssignments?: { staffId: string; assignedAt: Date; staff: TeacherSummary }[];
  teacherIds: string[];
  teachers: TeacherSummary[];
  _count?: { students: number };
};

export async function GET(req: Request) {
  try {
    const includeTeacher = !!req?.url && new URL(req.url).searchParams.get('includeTeacher') === '1';
    if (includeTeacher) {
      const session = await auth();
      if (!session?.user || !['ADMIN', 'STAFF'].includes(session.user.role)) {
        return NextResponse.json({ success: false, error: 'Staff access required' }, { status: 403 });
      }
    }

    let classes: ClassTeacherSummary[];
    if (includeTeacher) {
      const detailedClasses = await prisma.class.findMany({
        include: {
          // Legacy lead-teacher fields remain in the response for older clients.
          teacher: { select: teacherSummary },
          teacherAssignments: {
            select: { staffId: true, assignedAt: true, staff: { select: teacherSummary } },
            orderBy: { assignedAt: 'asc' }
          }
        },
        orderBy: { name: 'asc' }
      });
      classes = detailedClasses.map(schoolClass => {
        const assignments = schoolClass.teacherAssignments;
        return {
          ...schoolClass,
          teacherIds: assignments.length ? assignments.map(assignment => assignment.staffId) : (schoolClass.teacherId ? [schoolClass.teacherId] : []),
          teachers: assignments.length ? assignments.map(assignment => assignment.staff) : (schoolClass.teacher ? [schoolClass.teacher] : [])
        };
      });
    } else {
      const basicClasses = await prisma.class.findMany({ orderBy: { name: 'asc' } });
      classes = basicClasses.map(schoolClass => ({
        ...schoolClass,
        teacherIds: schoolClass.teacherId ? [schoolClass.teacherId] : [],
        teachers: []
      }));
    }

    // To prevent Vercel caching issues with aggregate count sub-queries,
    // fetch the counts manually and attach them.
    const classIds = classes.map(schoolClass => schoolClass.id);
    const studentCounts = await prisma.student.groupBy({
      by: ['classId'],
      where: { classId: { in: classIds }, status: 'ACTIVE' },
      _count: { id: true }
    });

    const countMap: Record<string, number> = {};
    studentCounts.forEach(sc => {
      if (sc.classId) countMap[sc.classId] = sc._count.id;
    });

    const sanitizedClasses = classes.map(schoolClass => ({
      ...schoolClass,
      _count: { students: countMap[schoolClass.id] || 0 }
    }));

    return NextResponse.json({ success: true, data: sanitizedClasses });
  } catch (error: unknown) {
    console.error('GET Classes Error:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Failed to fetch classes' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    if (!isSuperAdmin(await auth())) return NextResponse.json({ success: false, error: 'Super admin required' }, { status: 403 });
    const body = await req.json();
    const { name, level } = body;

    const newClass = await prisma.class.create({
      data: { name, level }
    });

    return NextResponse.json({ success: true, data: newClass }, { status: 201 });
  } catch {
    return NextResponse.json({ success: false, error: "Failed to create class. It may already exist." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    if (!isSuperAdmin(await auth())) return NextResponse.json({ success: false, error: 'Super admin required' }, { status: 403 });
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) return NextResponse.json({ success: false, error: "ID required" }, { status: 400 });

    await prisma.class.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: false, error: "Failed to delete class. It may have students attached." }, { status: 500 });
  }
}
