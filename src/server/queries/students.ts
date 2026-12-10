import { prisma } from "@/lib/prisma";

export async function listStudents() {
  return prisma.studentProfile.findMany({
    where: { user: { active: true } },
    include: {
      user: true,
      teacher: { include: { user: true } },
      course: true,
      plan: true,
      groupMembers: { include: { user: true } },
    },
    // Active students first, then paused, then canceled — StudentStatus is
    // declared in exactly that order (see schema.prisma), which Postgres
    // enums sort by natively. Most recently enrolled first within each
    // status group, same ordering as before this was added.
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
}

// Only ACTIVE students — a teacher shouldn't see (or have counted toward
// their roster) a student who's been paused or canceled; that's admin/
// coordinator territory (Alunos pausados/cancelados on the management
// dashboard) from here on.
export async function listStudentsForTeacher(
  teacherId: string,
  // The Meus Alunos list itself wants PAUSED ones visible too (lessons
  // just don't generate for them meanwhile) — every other caller (Agenda's
  // own "schedule a lesson" picker, etc.) keeps the ACTIVE-only default,
  // so a teacher can't book a one-off class for someone currently paused.
  { includePaused = false }: { includePaused?: boolean } = {}
) {
  return prisma.studentProfile.findMany({
    where: {
      teacherId,
      status: includePaused ? { in: ["ACTIVE", "PAUSED"] } : "ACTIVE",
      user: { active: true },
    },
    include: {
      user: true,
      teacher: { include: { user: true } },
      course: true,
      plan: true,
      groupMembers: { include: { user: true } },
    },
    orderBy: { user: { name: "asc" } },
  });
}

export async function getStudentDetail(studentId: string) {
  return prisma.studentProfile.findUnique({
    where: { id: studentId },
    include: {
      user: true,
      teacher: { include: { user: true } },
      course: true,
      plan: true,
      lessons: { orderBy: { scheduledAt: "asc" }, include: { rescheduledTo: true } },
      payments: { orderBy: { referenceMonth: "desc" } },
      levelHistory: { orderBy: { createdAt: "desc" } },
      groupMembers: { include: { user: true }, orderBy: { createdAt: "asc" } },
    },
  });
}

// Minimal lookup used only to resolve the billing-cycle window a monthly
// report should cover (see dueDateFor/resolveHistoricalAmount call sites in
// the report route) before fetching the full report data for that window —
// needed up front since the window itself depends on the student's dueDay.
export async function getStudentDueDayInfo(studentId: string) {
  return prisma.studentProfile.findUnique({
    where: { id: studentId },
    select: { dueDay: true, dueDayHistory: true },
  });
}

// Just enough to show a student as a chip on the Agenda (name) and trim
// the time-grid to roughly when they actually have class (lessonSchedule)
// — see computeStudentSlotRange.
export async function getStudentAgendaInfo(studentId: string) {
  const student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    select: { groupName: true, lessonSchedule: true, user: { select: { name: true } } },
  });
  if (!student) return null;
  return { name: student.groupName ?? student.user.name, lessonSchedule: student.lessonSchedule };
}

// Just enough to build one student's "Relatório Mensal de Aulas" PDF for a
// given period — the student/teacher names, their flat contracted lesson
// count (for "Aulas contratadas", independent of how many weekdays this
// particular period actually has), and every lesson scheduled within it
// (for the stat boxes and the "Detalhamento das aulas" table). The period
// is the billing cycle (previous due date through this one), not the
// calendar month — see the report route for how periodStart/periodEnd are
// resolved.
export async function getStudentMonthlyReportData(
  studentId: string,
  periodStart: Date,
  periodEnd: Date
) {
  return prisma.studentProfile.findUnique({
    where: { id: studentId },
    include: {
      user: true,
      teacher: { include: { user: true } },
      lessons: {
        where: { scheduledAt: { gte: periodStart, lte: periodEnd } },
        orderBy: { scheduledAt: "asc" },
        include: {
          // For the Observações column: a canceled lesson shows when its
          // reposição was (re)scheduled for, and a reposição lesson shows
          // which original canceled class it's replacing.
          rescheduledTo: { select: { scheduledAt: true } },
          rescheduledFrom: { select: { scheduledAt: true } },
        },
      },
    },
  });
}

export async function listActiveTeachersForSelect() {
  return prisma.teacherProfile.findMany({
    where: { user: { active: true } },
    include: { user: true },
    orderBy: { user: { name: "asc" } },
  });
}

function teacherIdsInHistory(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((e) =>
      e && typeof e === "object" && typeof (e as Record<string, unknown>).id === "string"
        ? ((e as Record<string, unknown>).id as string)
        : null
    )
    .filter((id): id is string => Boolean(id));
}

// Same as listActiveTeachersForSelect, but also includes any teacher this
// student's own teacherHistory already references even if that teacher's
// since gone inactive — otherwise TeacherAssignmentEditor's Select has no
// matching option for an already-chosen inactive teacher and renders that
// row blank (losing the name from a purely historical record, which
// should never happen — see the Allison Teacher bug this fixes). A plain
// new "Adicionar professor"/"Adicionar período" pick can technically also
// land on that same now-inactive teacher as a result; an admin choosing
// that on purpose is an edge case not worth a second, narrower list just
// to prevent it.
export async function listTeachersForSelect(teacherHistoryJson: unknown) {
  const active = await prisma.teacherProfile.findMany({
    where: { user: { active: true } },
    include: { user: true },
    orderBy: { user: { name: "asc" } },
  });

  const missingIds = teacherIdsInHistory(teacherHistoryJson).filter(
    (id) => !active.some((t) => t.id === id)
  );
  if (missingIds.length === 0) return active;

  const inactive = await prisma.teacherProfile.findMany({
    where: { id: { in: [...new Set(missingIds)] } },
    include: { user: true },
  });
  return [...active, ...inactive];
}

export async function listCoursesForSelect() {
  return prisma.course.findMany({ orderBy: { name: "asc" } });
}

export async function listPlansForSelect() {
  return prisma.plan.findMany({ where: { active: true }, orderBy: { name: "asc" } });
}
