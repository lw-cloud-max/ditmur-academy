import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { isSuperAdmin } from "@/lib/permissions";

const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };
const teacherRoles = ['TEACHER', 'ACCOUNTANT_TEACHER'];
const teacherSummary = { id: true, firstName: true, lastName: true, role: true, status: true } as const;

export async function PATCH(req: Request) {
  try {
    if (!isSuperAdmin(await auth())) {
      return NextResponse.json({ success: false, error: 'Super admin required' }, { status: 403, headers: noStore });
    }
    const origin = req.headers.get('origin');
    if (origin && new URL(origin).host !== new URL(req.url).host) {
      return NextResponse.json({ success: false, error: 'Request origin not allowed' }, { status: 403, headers: noStore });
    }
    const raw: unknown = await req.json();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return NextResponse.json({ success: false, error: 'Invalid teacher assignment' }, { status: 400, headers: noStore });
    }
    const body = raw as Record<string, unknown>;
    const classId = typeof body.classId === 'string' ? body.classId.trim() : '';
    const inputTeacherIds = Object.hasOwn(body, 'teacherIds')
      ? body.teacherIds
      : (typeof body.teacherId === 'string' ? [body.teacherId] : null); // Backward-compatible single-teacher client.
    if (!classId || classId.length > 150 || !Array.isArray(inputTeacherIds) || inputTeacherIds.length > 50 ||
        inputTeacherIds.some(id => typeof id !== 'string' || !id.trim() || id.trim().length > 150)) {
      return NextResponse.json({ success: false, error: 'Choose a class and provide a valid list of teachers (an empty list clears all assignments).' }, { status: 400, headers: noStore });
    }
    const teacherIds = Array.from(new Set(inputTeacherIds.map(id => (id as string).trim())));
    const schoolClass = await prisma.class.findUnique({ where: { id: classId }, select: { id: true } });
    if (!schoolClass) return NextResponse.json({ success: false, error: 'Class not found' }, { status: 404, headers: noStore });

    const result = await prisma.$transaction(async tx => {
      const currentAssignments = await tx.classTeacher.findMany({ where: { classId }, select: { staffId: true } });
      const alreadyAssigned = new Set(currentAssignments.map((assignment: { staffId: string }) => assignment.staffId));
      const eligibleTeachers = teacherIds.length
        ? await tx.staff.findMany({
            where: { id: { in: teacherIds }, status: 'ACTIVE', role: { in: teacherRoles } },
            select: { id: true }
          })
        : [];
      const eligibleIds = new Set(eligibleTeachers.map((teacher: { id: string }) => teacher.id));
      const invalidIds = teacherIds.filter(id => !eligibleIds.has(id) && !alreadyAssigned.has(id));
      if (invalidIds.length) return { ok: false as const };

      await tx.classTeacher.deleteMany({ where: { classId } });
      if (teacherIds.length) {
        await tx.classTeacher.createMany({
          data: teacherIds.map(staffId => ({ classId, staffId }))
        });
      }
      await tx.class.update({ where: { id: classId }, data: { teacherId: teacherIds[0] || null } });
      const updatedClass = await tx.class.findUnique({
        where: { id: classId },
        include: {
          teacher: { select: teacherSummary },
          teacherAssignments: {
            select: { staffId: true, assignedAt: true, staff: { select: teacherSummary } },
            orderBy: { assignedAt: 'asc' }
          }
        }
      });
      return { ok: true as const, data: updatedClass };
    });

    if (!result.ok) {
      return NextResponse.json({ success: false, error: 'New assignments must be active teachers. Existing inactive assignments may be kept or removed.' }, { status: 400, headers: noStore });
    }
    const assignments = result.data?.teacherAssignments || [];
    return NextResponse.json({ success: true, data: {
      ...result.data,
      teacherIds: assignments.map(assignment => assignment.staffId),
      teachers: assignments.map(assignment => assignment.staff)
    } }, { headers: noStore });
  } catch (error) {
    console.error('Assign class teachers error:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Failed to save class teacher assignments' }, { status: 500, headers: noStore });
  }
}
