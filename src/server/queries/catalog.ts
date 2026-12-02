import { prisma } from "@/lib/prisma";

// Plain alphabetical ("asc") treats a name's leading number as text, so
// "10. Process Management" sorts before "2. Travel" — numeric mode
// compares that run of digits as a number instead, giving the 1, 2,
// 3, ... order the names are actually numbered in.
function byNumberedName<T extends { name: string }>(a: T, b: T) {
  return a.name.localeCompare(b.name, undefined, { numeric: true });
}

export async function listCoursesWithUsage() {
  const courses = await prisma.course.findMany({
    include: { _count: { select: { students: true } } },
  });
  return courses.sort(byNumberedName);
}

// Plain course list — no enrollment count, for the teacher's own
// read-only Cursos page (just names/descriptions/material links, not an
// admin metric they have no use for).
export async function listCourses() {
  const courses = await prisma.course.findMany();
  return courses.sort(byNumberedName);
}

export async function listPlansWithUsage() {
  const plans = await prisma.plan.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { students: true } } },
  });
  return plans;
}
