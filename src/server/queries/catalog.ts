import { prisma } from "@/lib/prisma";

export async function listCoursesWithUsage() {
  const courses = await prisma.course.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { students: true } } },
  });
  return courses;
}

// Plain course list — no enrollment count, for the teacher's own
// read-only Cursos page (just names/descriptions/material links, not an
// admin metric they have no use for).
export async function listCourses() {
  return prisma.course.findMany({ orderBy: { name: "asc" } });
}

export async function listPlansWithUsage() {
  const plans = await prisma.plan.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { students: true } } },
  });
  return plans;
}
