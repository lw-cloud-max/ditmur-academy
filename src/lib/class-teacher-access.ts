import { prisma } from '@/lib/prisma';

export async function hasClassTeacherAssignment(classId: string, staffId: string): Promise<boolean> {
  const assignment = await prisma.classTeacher.findUnique({
    where: { classId_staffId: { classId, staffId } },
    select: { classId: true }
  });
  return !!assignment;
}
