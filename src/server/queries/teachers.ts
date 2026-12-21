import { prisma } from "@/lib/prisma";
import { startOfMonth, endOfMonth, subMonths, format } from "date-fns";
import { brazilDateTime, brazilToday, endOfBrazilDay, toBrazilDateString } from "@/lib/timezone";
import { resolveHistoricalAmount, pickLatestOverlap } from "@/server/billing";
import { getOwnChargeAmountsForMonth } from "@/server/student-charges";
import { reschedulableStatuses } from "@/lib/validation/lesson";
import { teacherOrderIndex } from "@/lib/teacher-order";
import type { TeacherPayMode, LessonStatus, StudentStatus } from "@prisma/client";

type TeacherHistoryEntry = {
  id: string;
  from?: string;
  until?: string;
  rate?: number;
  mode?: TeacherPayMode;
  monthlyAmount?: number;
  percentage?: number;
};

function parseTeacherHistory(value: unknown): TeacherHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (e): e is Record<string, unknown> & { id: string } =>
        typeof e === "object" && e !== null && typeof (e as Record<string, unknown>).id === "string"
    )
    .map((e) => ({
      id: e.id as string,
      from: typeof e.from === "string" && e.from ? e.from : undefined,
      until: typeof e.until === "string" && e.until ? e.until : undefined,
      rate: typeof e.rate === "number" ? e.rate : undefined,
      mode: e.mode === "MONTHLY" ? "MONTHLY" : e.mode === "PERCENTAGE" ? "PERCENTAGE" : undefined,
      monthlyAmount: typeof e.monthlyAmount === "number" ? e.monthlyAmount : undefined,
      percentage: typeof e.percentage === "number" ? e.percentage : undefined,
    }));
}

type TeacherAssignment = {
  // Whether this student is actually assigned to this teacher during this
  // month at all — false means "irrelevant to this teacher's payroll",
  // distinct from an assignment that resolves to a 0 rate/amount.
  assigned: boolean;
  mode: TeacherPayMode;
  rate: number;
  monthlyAmount: number;
  // Only set (and only meaningful) when mode is PERCENTAGE — the configured
  // percentage itself, for display; monthlyAmount already carries the
  // resolved R$ figure it works out to for this month.
  percentage: number;
  // The matched teacherHistory entry's own vigência bounds, if any —
  // narrower than the calendar month when a student switched teachers
  // mid-month. Undefined means this assignment isn't bounded by an
  // explicit history entry (the "current teacher, nothing on record"
  // fallback). Not used by the Contratado split (resolveContractedSplit
  // works from realized attendance counts, not date windows) — kept here
  // purely for display/debugging context about which history entry matched.
  windowFrom?: Date;
  windowUntil?: Date;
};

// Resolves how a teacher is paid for a specific student/group in a given
// month — hourly (rate × hours given), a flat monthly amount, or a
// percentage of that month's own StudentCharge amount (both of the latter
// unaffected by how many classes actually happen) — from the student's
// teacherHistory entry for that teacher covering the month, if one was
// configured; else the student's current flat
// teacherPayRate/teacherPayMode/teacherMonthlyAmount/teacherPercentage, for
// a still-current assignment that's never had a change recorded; the
// teacher's own flat hourlyRate is the last-resort fallback for HOURLY, so
// payroll for a student nobody has configured a rate for yet keeps working
// exactly as it did before this feature existed. chargeOwnAmount is the
// student's own active-charge amount for this month (payerName: null;
// see getOwnChargeAmountsForMonth), pre-resolved by the caller since this
// function stays synchronous — 0 when there's no active charge that month.
// The earliest dated "from" across any of the given already-parsed entry
// lists (teacherHistory, lessonSchedule, ...) — null when nothing in any
// of them carries an explicit "from" at all. Used as the enrollment floor
// below, now that there's no single dedicated startDate field to read
// instead — a student's real start is whatever the earliest thing actually
// on record about them says it is.
function earliestFromDate(...lists: { from?: string }[][]): Date | null {
  let earliest: Date | null = null;
  for (const list of lists) {
    for (const e of list) {
      if (!e.from) continue;
      const from = new Date(e.from);
      if (!earliest || from < earliest) earliest = from;
    }
  }
  return earliest;
}

function resolveTeacherAssignment(
  student: {
    teacherId: string | null;
    teacherHistory: unknown;
    teacherPayRate: unknown;
    teacherPayMode: TeacherPayMode;
    teacherMonthlyAmount: unknown;
    teacherPercentage: unknown;
    lessonSchedule: unknown;
  },
  teacherId: string,
  referenceMonth: Date,
  fallbackHourlyRate: number,
  chargeOwnAmount: number
): TeacherAssignment {
  const monthStart = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth(), 1);
  const monthEnd = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth() + 1, 0);

  const entries = parseTeacherHistory(student.teacherHistory);
  const match = pickLatestOverlap(entries, (e) => {
    if (e.id !== teacherId) return false;
    const from = e.from ? new Date(e.from) : null;
    const until = e.until ? new Date(e.until) : null;
    if (from && from > monthEnd) return false;
    if (until && until < monthStart) return false;
    return true;
  });

  // The matched entry's own vigência bounds, if any — see windowFrom/
  // windowUntil on TeacherAssignment above.
  const windowFrom = match?.from ? new Date(match.from) : undefined;
  const windowUntil = match?.until ? new Date(match.until) : undefined;

  if (match?.mode === "MONTHLY") {
    return {
      assigned: true,
      mode: "MONTHLY",
      rate: 0,
      monthlyAmount: match.monthlyAmount ?? 0,
      percentage: 0,
      windowFrom,
      windowUntil,
    };
  }
  if (match?.mode === "PERCENTAGE") {
    const percentage = match.percentage ?? 0;
    return {
      assigned: true,
      mode: "PERCENTAGE",
      rate: 0,
      monthlyAmount: (chargeOwnAmount * percentage) / 100,
      percentage,
      windowFrom,
      windowUntil,
    };
  }
  if (match && typeof match.rate === "number" && match.rate > 0) {
    return {
      assigned: true,
      mode: "HOURLY",
      rate: match.rate,
      monthlyAmount: 0,
      percentage: 0,
      windowFrom,
      windowUntil,
    };
  }
  // Before falling back to "whoever the student's teacher is right now"
  // below, check whether some OTHER teacher's history entry already
  // explicitly claims this month — if the history is complete (e.g.
  // Teacher A from Jan–Jun, Teacher B from Aug onward), a gap month like
  // July should still fall through to "current teacher" since nobody
  // explicitly covers it, but a month a different teacher's entry
  // genuinely covers (January, in that example) must never also be
  // credited to the current teacher — that's double-counting the same
  // student/month across two teachers, not an assignment gap.
  const coveredByAnotherTeacher = entries.some((e) => {
    if (e.id === teacherId) return false;
    const from = e.from ? new Date(e.from) : null;
    const until = e.until ? new Date(e.until) : null;
    if (from && from > monthEnd) return false;
    if (until && until < monthStart) return false;
    return true;
  });
  // The "current teacher" fallback below only makes sense when this
  // teacher's relationship with the student has NEVER had any history
  // logged at all — "a still-current assignment that's never had a
  // change recorded" per its own original intent. If even one entry
  // names this teacherId, their relationship IS tracked explicitly, so a
  // month none of those entries cover means exactly what the history
  // says: not yet started, or — just as often — already ended (an
  // entry with an "until" in the past, the student's raw teacherId
  // column just never got cleared when they were canceled/reassigned).
  // Either way that's a real "not assigned," not a silent gap to paper
  // over by trusting a stale current-teacher field.
  const hasHistoryForThisTeacher = entries.some((e) => e.id === teacherId);
  // A student can't have had a teacher assignment before they even
  // enrolled — but only for this "current teacher, nothing explicit on
  // record" fallback. An EXPLICIT history entry (handled above, via
  // match) is real, dated fact regardless of this, so it's never gated by
  // it — e.g. a returning student with an earlier, separately-dated
  // teacherHistory entry (confirmed by real lessons generated back then)
  // must still resolve correctly for that earlier period. There's no
  // dedicated "enrollment date" field anymore, so the floor is whatever
  // the earliest dated thing on this student's own record says — any
  // teacherHistory entry's own "from" (any teacher, not just this one —
  // a student's very first teacher assignment is as good an enrollment
  // signal as any) or the schedule's own earliest "from". No dated signal
  // at all means nothing to gate against, so the fallback applies to
  // every month.
  const scheduleEntries = parseLessonScheduleEntries(student.lessonSchedule);
  const earliestKnownFrom = earliestFromDate(entries, scheduleEntries);
  const enrolledByThisMonth =
    !earliestKnownFrom ||
    monthEnd >= new Date(earliestKnownFrom.getFullYear(), earliestKnownFrom.getMonth(), 1);
  if (
    !coveredByAnotherTeacher &&
    !hasHistoryForThisTeacher &&
    enrolledByThisMonth &&
    student.teacherId === teacherId
  ) {
    if (student.teacherPayMode === "MONTHLY") {
      return {
        assigned: true,
        mode: "MONTHLY",
        rate: 0,
        monthlyAmount: Number(student.teacherMonthlyAmount),
        percentage: 0,
      };
    }
    if (student.teacherPayMode === "PERCENTAGE") {
      const percentage = Number(student.teacherPercentage);
      return {
        assigned: true,
        mode: "PERCENTAGE",
        rate: 0,
        monthlyAmount: (chargeOwnAmount * percentage) / 100,
        percentage,
      };
    }
    const rate = Number(student.teacherPayRate) > 0 ? Number(student.teacherPayRate) : fallbackHourlyRate;
    return { assigned: true, mode: "HOURLY", rate, monthlyAmount: 0, percentage: 0 };
  }
  // A history entry named this teacher for the month but had no usable
  // rate/mode of its own — still a real assignment, just priced at
  // fallback, same as the pre-MONTHLY-mode behavior.
  if (match) {
    return {
      assigned: true,
      mode: "HOURLY",
      rate: fallbackHourlyRate,
      monthlyAmount: 0,
      percentage: 0,
      windowFrom,
      windowUntil,
    };
  }
  return { assigned: false, mode: "HOURLY", rate: fallbackHourlyRate, monthlyAmount: 0, percentage: 0 };
}

// MONTHLY and PERCENTAGE both resolve to a flat amount for the month,
// already computed into assignment.monthlyAmount — unaffected by how many
// lessons the student actually had, unlike HOURLY — so every place that
// handles "this assignment pays a flat fee, not per lesson" checks both.
function isFlatAssignment(mode: TeacherPayMode): boolean {
  return mode === "MONTHLY" || mode === "PERCENTAGE";
}

type LessonScheduleEntry = { weekday?: number; start: string; end: string; from?: string; until?: string };

function parseLessonScheduleEntries(lessonSchedule: unknown): LessonScheduleEntry[] {
  if (!Array.isArray(lessonSchedule)) return [];
  return lessonSchedule
    .filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null)
    .map((e) => ({
      weekday: typeof e.weekday === "number" ? e.weekday : undefined,
      start: typeof e.start === "string" ? e.start : "",
      end: typeof e.end === "string" ? e.end : "",
      from: typeof e.from === "string" && e.from ? e.from : undefined,
      until: typeof e.until === "string" && e.until ? e.until : undefined,
    }));
}

function classDurationMinutes(e: { start: string; end: string }): number {
  const DEFAULT_MIN = 50;
  if (!e.start || !e.end) return DEFAULT_MIN;
  const [sh, sm] = e.start.split(":").map(Number);
  const [eh, em] = e.end.split(":").map(Number);
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : DEFAULT_MIN;
}

// The student's own flat "Aulas contratadas por mês" figure (see
// StudentClassConfigCard's "Editar aulas contratadas" dialog) for this
// month, resolved from whichever lessonsPerMonthHistory entry covers it —
// an admin-typed monthly count (always a clean multiple of how many times
// a week the student has class, e.g. 4/8/12/16), not a count of how many
// of the weekly schedule's weekdays the calendar happens to contain this
// particular month (which varies month to month and used to make
// Contratado drift away from round numbers for no real reason).
function resolveLessonsPerMonth(
  student: { lessonsPerMonth: unknown; lessonsPerMonthHistory: unknown },
  referenceMonth: Date
): number {
  return resolveHistoricalAmount(student.lessonsPerMonth, student.lessonsPerMonthHistory, referenceMonth);
}

// The average length of one class, from whichever weekly schedule entries
// are in effect this month — e.g. Monday 1h + Wednesday 30min averages to
// 45min/class. Multiplying lessonsPerMonth by this turns a flat class
// count into hours (see resolveContractedSplit).
function resolveAverageClassDuration(lessonSchedule: unknown, referenceMonth: Date): number {
  const monthStart = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth(), 1);
  const monthEnd = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth() + 1, 0);
  const entries = parseLessonScheduleEntries(lessonSchedule).filter((e) => {
    if (e.weekday === undefined || !e.start) return false;
    const from = e.from ? new Date(e.from) : null;
    const until = e.until ? new Date(e.until) : null;
    if (from && from > monthEnd) return false;
    if (until && until < monthStart) return false;
    return true;
  });
  if (entries.length === 0) return 0;
  const totalHours = entries.reduce((sum, e) => sum + classDurationMinutes(e) / 60, 0);
  return totalHours / entries.length;
}

// Distinct teachers who actually had this student at some point this
// month, per teacherHistory, earliest-first — consecutive entries for the
// SAME teacher (e.g. just a rate change) collapse into one segment, since
// that's not a real handoff. A student with no history at all (or none
// covering this month) just resolves to their one current teacher, if
// any — same "nothing to split" case as always.
function monthTeacherSegmentsInOrder(
  student: { teacherId: string | null; teacherHistory: unknown },
  referenceMonth: Date
): string[] {
  const monthStart = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth(), 1);
  const monthEnd = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth() + 1, 0);
  const entries = parseTeacherHistory(student.teacherHistory).filter((e) => {
    const from = e.from ? new Date(e.from) : null;
    const until = e.until ? new Date(e.until) : null;
    if (from && from > monthEnd) return false;
    if (until && until < monthStart) return false;
    return true;
  });
  if (entries.length === 0) return student.teacherId ? [student.teacherId] : [];
  const earliestByTeacher = new Map<string, number>();
  for (const e of entries) {
    const fromMs = e.from ? new Date(e.from).getTime() : -Infinity;
    const existing = earliestByTeacher.get(e.id);
    if (existing === undefined || fromMs < existing) earliestByTeacher.set(e.id, fromMs);
  }
  return [...earliestByTeacher.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

// Splits a student's flat lessonsPerMonth quota across whichever
// teacher(s) actually had them this month, for a genuine mid-month
// teacher change: every outgoing teacher (every segment but the current/
// last one) keeps however many classes they actually gave this student
// this month (realizedCountByTeacher), clamped so they can never take
// more than what's left of the quota; the incoming/current teacher
// absorbs whatever remains, floored at 0 — e.g. 8 contracted, outgoing
// teacher gave 5, incoming gets 3 (never negative, and the extra class
// beyond 8 the outgoing teacher happened to also give is simply not
// double-credited to Contratado — it's still paid for via Atual). A
// student nobody's switched teachers for this month just gets the whole
// quota credited to their one teacher, same as if this split didn't
// exist.
function resolveContractedSplit(
  student: {
    teacherId: string | null;
    teacherHistory: unknown;
    lessonsPerMonth: unknown;
    lessonsPerMonthHistory: unknown;
  },
  referenceMonth: Date,
  realizedCountByTeacher: Map<string, number>
): Map<string, number> {
  const order = monthTeacherSegmentsInOrder(student, referenceMonth);
  const result = new Map<string, number>();
  let remaining = resolveLessonsPerMonth(student, referenceMonth);
  order.forEach((segmentTeacherId, i) => {
    if (i === order.length - 1) {
      result.set(segmentTeacherId, Math.max(0, remaining));
    } else {
      const credited = Math.min(remaining, realizedCountByTeacher.get(segmentTeacherId) ?? 0);
      result.set(segmentTeacherId, credited);
      remaining -= credited;
    }
  });
  return result;
}

// For a MONTHLY/PERCENTAGE assignment — which has no hourly rate of its
// own, since it's priced as a flat monthly figure instead — what that
// figure works out to per hour, so "Valor/hora" shows something
// meaningful instead of R$ 0,00. hours is whatever Contratado hours this
// specific teacher was already credited (resolveContractedSplit's result
// × average class duration), so this stays consistent with the figure
// shown right next to it.
function equivalentHourlyRate(monthlyAmount: number, hours: number): number {
  return hours > 0 ? monthlyAmount / hours : 0;
}

// A class "happened" in some recorded sense if it's OK (dada), NC (não
// compareceu), CT (cancelamento tarde), CASR (cancelamento aluno sem
// reposição), F (feriado) or R (reposição) — as opposed to still SCHEDULED
// or one of the other cancellation codes, which never occurred. CT, CASR
// and F count here the same as NC: not the teacher's fault the slot didn't
// happen (the slot was still held for it, or unfillable in time), so
// they're still paid for it.
export const REALIZED_STATUSES = [
  "COMPLETED",
  "NO_SHOW",
  "CANCELED_LATE",
  "CANCELED_BY_STUDENT_NO_MAKEUP",
  "CANCELED_HOLIDAY",
  "MAKEUP",
] as const;

const teacherAssignmentSelect = {
  id: true,
  teacherId: true,
  teacherHistory: true,
  teacherPayRate: true,
  teacherPayMode: true,
  teacherMonthlyAmount: true,
  teacherPercentage: true,
  // Needed to resolve each student's average class length for Contratado
  // below, and as one of the enrollment-floor signals in
  // resolveTeacherAssignment.
  lessonSchedule: true,
  // The flat "Aulas contratadas por mês" figure Contratado is now derived
  // from — see resolveLessonsPerMonth/resolveContractedSplit.
  lessonsPerMonth: true,
  lessonsPerMonthHistory: true,
} as const;

// A canceled lesson (CA/CP/CF) whose own reposição was booked into the SAME
// month it was canceled in isn't counted toward Previsto separately from
// that reposição — together they represent one class, not two, so counting
// both would double the forecast for what was really a single slot. A
// reposição booked into a DIFFERENT month leaves the original alone: it
// still counts toward this month's forecast as normal, and the reposição
// counts toward whichever month it actually landed in instead.
function isAbsorbedCancellation(
  lesson: { status: LessonStatus; rescheduledTo: { scheduledAt: Date }[] },
  monthStart: Date,
  monthEnd: Date
): boolean {
  if (!(reschedulableStatuses as readonly string[]).includes(lesson.status)) return false;
  return lesson.rescheduledTo.some((r) => r.scheduledAt >= monthStart && r.scheduledAt <= monthEnd);
}

// Same aggregate shape prisma.lesson.groupBy would produce (_count._all,
// _sum.durationMin), computed from an already-filtered lesson list instead
// — needed because isAbsorbedCancellation has to inspect each lesson's
// rescheduledTo before it can be safely grouped, which a DB-side groupBy
// can't express.
function aggregateByStatus(lessons: { status: LessonStatus; durationMin: number }[]) {
  const map = new Map<LessonStatus, { count: number; duration: number }>();
  for (const l of lessons) {
    const e = map.get(l.status) ?? { count: 0, duration: 0 };
    e.count += 1;
    e.duration += l.durationMin;
    map.set(l.status, e);
  }
  return [...map.entries()].map(([status, v]) => ({
    status,
    _count: { _all: v.count },
    _sum: { durationMin: v.duration },
  }));
}

function aggregateByStudentStatus(
  lessons: { studentId: string; status: LessonStatus; durationMin: number }[]
) {
  const map = new Map<
    string,
    { studentId: string; status: LessonStatus; count: number; duration: number }
  >();
  for (const l of lessons) {
    const key = `${l.studentId}::${l.status}`;
    const e = map.get(key) ?? { studentId: l.studentId, status: l.status, count: 0, duration: 0 };
    e.count += 1;
    e.duration += l.durationMin;
    map.set(key, e);
  }
  return [...map.values()].map((v) => ({
    studentId: v.studentId,
    status: v.status,
    _count: { _all: v.count },
    _sum: { durationMin: v.duration },
  }));
}

function groupLessonsByTeacherStudentStatus(
  lessons: { teacherId: string; studentId: string; status: LessonStatus; durationMin: number }[]
) {
  const map = new Map<
    string,
    { teacherId: string; studentId: string; status: LessonStatus; durationMin: number }
  >();
  for (const l of lessons) {
    const key = `${l.teacherId}::${l.studentId}::${l.status}`;
    const entry = map.get(key) ?? { teacherId: l.teacherId, studentId: l.studentId, status: l.status, durationMin: 0 };
    entry.durationMin += l.durationMin;
    map.set(key, entry);
  }
  return [...map.values()];
}

// Per-teacher payroll for a given month — "previsto" is the full amount
// supposing every class on the calendar that month is given, however it
// actually turns out later (a cancellation doesn't reduce it — it's a
// forecast of the whole month, not a running total), priced at whatever
// that teacher is paid for each specific student/group that month
// (resolveTeacherAssignment — usually configured per student/group
// cadastro instead of the teacher's own flat hourlyRate). A MONTHLY-mode
// assignment instead counts its flat amount in full, unaffected by how
// many lessons that student/group actually had — "realizado" is
// otherwise the opposite of previsto: only classes actually given so far
// (COMPLETED/NO_SHOW/CANCELED_LATE/MAKEUP) — it's what changes with
// cancellations and reposições, and grows live as teachers report their
// lessons, same rule as "Horas trabalhadas (mês)" on the teacher detail
// page. Used for the "Professores" box on the Gastos page instead of a
// manually-entered expense, since teacher pay is derived, not typed in.
export async function getTeacherPayrollForMonth(year: number, month: number) {
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999);

  const [teachers, lessons, assignedStudents] = await Promise.all([
    prisma.teacherProfile.findMany({
      where: { user: { active: true } },
      include: { user: true },
    }),
    prisma.lesson.findMany({
      where: { scheduledAt: { gte: monthStart, lte: monthEnd } },
      select: {
        teacherId: true,
        studentId: true,
        status: true,
        durationMin: true,
        scheduledAt: true,
        rescheduledTo: { select: { scheduledAt: true } },
      },
    }),
    // Every currently-active student with a teacher assigned — on top of
    // the lesson-driven roster below, so a MONTHLY-fixed assignment still
    // gets paid even in a month with few/no generated lessons for it.
    prisma.studentProfile.findMany({
      where: { status: "ACTIVE", teacherId: { not: null } },
      select: teacherAssignmentSelect,
    }),
  ]);

  const countedLessons = lessons.filter((l) => !isAbsorbedCancellation(l, monthStart, monthEnd));
  const lessonsByTeacherStudent = groupLessonsByTeacherStudentStatus(countedLessons);

  const lessonStudentIds = [...new Set(lessons.map((l) => l.studentId))];
  const missingIds = lessonStudentIds.filter((id) => !assignedStudents.some((s) => s.id === id));
  const extraStudents = missingIds.length
    ? await prisma.studentProfile.findMany({
        where: { id: { in: missingIds } },
        select: teacherAssignmentSelect,
      })
    : [];
  const students = [...assignedStudents, ...extraStudents];
  const studentById = new Map(students.map((s) => [s.id, s]));
  const chargeOwnAmounts = await getOwnChargeAmountsForMonth(students.map((s) => s.id), monthStart);

  // Real realized-lesson counts per student/teacher this month — the
  // basis resolveContractedSplit uses to split a student's flat
  // lessonsPerMonth quota across whichever teacher(s) actually had them,
  // when there was a genuine mid-month teacher change.
  const realizedCountByTeacherByStudent = new Map<string, Map<string, number>>();
  for (const l of countedLessons) {
    if (!(REALIZED_STATUSES as readonly string[]).includes(l.status)) continue;
    const studentMap = realizedCountByTeacherByStudent.get(l.studentId) ?? new Map<string, number>();
    studentMap.set(l.teacherId, (studentMap.get(l.teacherId) ?? 0) + 1);
    realizedCountByTeacherByStudent.set(l.studentId, studentMap);
  }
  const contratadoSplitByStudent = new Map(
    students.map((s) => [
      s.id,
      resolveContractedSplit(s, monthStart, realizedCountByTeacherByStudent.get(s.id) ?? new Map()),
    ])
  );
  const avgDurationByStudent = new Map(
    students.map((s) => [s.id, resolveAverageClassDuration(s.lessonSchedule, monthStart)])
  );

  const rows = teachers.map((t) => {
    const fallbackHourlyRate = resolveHistoricalAmount(t.hourlyRate, t.hourlyRateHistory, monthStart);
    let previsto = 0;
    let realizado = 0;
    // What each assigned student's contract itself is worth this month —
    // real weekly-schedule occurrences × class length × rate for an
    // HOURLY assignment, the flat amount for a MONTHLY/PERCENTAGE one —
    // entirely independent of how many lessons actually got
    // generated/given, unlike previsto above. Computed for every assigned
    // student regardless of lesson activity, not just those with lessons
    // this month.
    let previstoContrato = 0;
    // Same as previstoContrato, but excluding PERCENTAGE-mode assignments
    // — a teacher paid a cut of the student's charge isn't salaried for
    // that assignment, so it doesn't contribute to their férias
    // provision, unlike an HOURLY or flat MONTHLY one. Only this field
    // feeds getTeacherFeriasForYear; previstoContrato itself is unchanged.
    let contratadoFerias = 0;
    const flatHandled = new Set<string>();

    for (const student of students) {
      const assignment = resolveTeacherAssignment(
        student,
        t.id,
        monthStart,
        fallbackHourlyRate,
        chargeOwnAmounts.get(student.id) ?? 0
      );
      if (!assignment.assigned) continue;
      if (isFlatAssignment(assignment.mode)) {
        previsto += assignment.monthlyAmount;
        realizado += assignment.monthlyAmount;
        previstoContrato += assignment.monthlyAmount;
        if (assignment.mode === "MONTHLY") contratadoFerias += assignment.monthlyAmount;
        flatHandled.add(student.id);
      } else {
        // HOURLY only here (MONTHLY/PERCENTAGE are both flat, handled
        // above) — previstoContrato is this teacher's own share of the
        // student's Contratado quota (resolveContractedSplit) × average
        // class duration × rate. contratadoFerias no longer accrues here
        // at all — it now comes purely from Realizado, in the
        // lesson-driven loop below, so a class that never actually
        // happened never provisions férias for it.
        const myAulas = contratadoSplitByStudent.get(student.id)?.get(t.id) ?? 0;
        const avgDuration = avgDurationByStudent.get(student.id) ?? 0;
        previstoContrato += myAulas * avgDuration * assignment.rate;
      }
    }

    for (const g of lessonsByTeacherStudent) {
      if (g.teacherId !== t.id) continue;
      if (flatHandled.has(g.studentId)) continue;
      const student = studentById.get(g.studentId);
      if (!student) continue;
      const assignment = resolveTeacherAssignment(
        student,
        t.id,
        monthStart,
        fallbackHourlyRate,
        chargeOwnAmounts.get(student.id) ?? 0
      );
      const pay = (g.durationMin / 60) * assignment.rate;
      previsto += pay;
      if ((REALIZED_STATUSES as readonly string[]).includes(g.status)) {
        realizado += pay;
        // Férias now accrues straight from what was actually taught — any
        // realized HOURLY class this teacher gave provisions férias for
        // it, cadastro-assigned or a one-off substitute alike. Each real
        // lesson has exactly one teacherId, so this can never double-count
        // the same class toward two teachers' férias.
        contratadoFerias += pay;
      }
    }
    return {
      teacherId: t.id,
      teacherName: t.user.name,
      pixKey: t.pixKey,
      previsto,
      realizado,
      previstoContrato,
      contratadoFerias,
    };
  });

  rows.sort((a, b) => teacherOrderIndex(a.teacherName) - teacherOrderIndex(b.teacherName));
  const totals = rows.reduce(
    (acc, r) => ({
      previsto: acc.previsto + r.previsto,
      realizado: acc.realizado + r.realizado,
      previstoContrato: acc.previstoContrato + r.previstoContrato,
      contratadoFerias: acc.contratadoFerias + r.contratadoFerias,
    }),
    { previsto: 0, realizado: 0, previstoContrato: 0, contratadoFerias: 0 }
  );

  return { rows, totals };
}

// Same "did this lesson actually not happen" list the admin dashboard's
// own cancellationsThisMonth tile uses — kept local here since it's only
// ever read alongside getTeacherPayrollForMonth's rows below.
const CANCELLATION_STATUSES: LessonStatus[] = [
  "CANCELED_BY_STUDENT",
  "CANCELED_BY_STUDENT_NO_MAKEUP",
  "CANCELED_BY_TEACHER",
  "CANCELED_LATE",
  "CANCELED_HOLIDAY",
  "NO_SHOW",
];

// One month's cross-teacher snapshot for the Professores list page's
// charts — pay (from getTeacherPayrollForMonth, so it's the exact same
// "Acumulado" figure as Gastos > Professores) alongside lesson-volume,
// hours, and cancellation/reposição stats for every active teacher, all
// computed from a single groupBy instead of one query per teacher.
export async function getTeacherMonthlyPerformance(year: number, month: number) {
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999);

  const [{ rows: payrollRows }, lessonStats] = await Promise.all([
    getTeacherPayrollForMonth(year, month),
    prisma.lesson.groupBy({
      by: ["teacherId", "status"],
      where: { scheduledAt: { gte: monthStart, lte: monthEnd } },
      _count: { _all: true },
      _sum: { durationMin: true },
    }),
  ]);

  const statsByTeacher = new Map<
    string,
    { totalLessons: number; hoursTaught: number; cancellations: number; makeups: number }
  >();
  for (const g of lessonStats) {
    const entry = statsByTeacher.get(g.teacherId) ?? {
      totalLessons: 0,
      hoursTaught: 0,
      cancellations: 0,
      makeups: 0,
    };
    entry.totalLessons += g._count._all;
    if ((REALIZED_STATUSES as readonly string[]).includes(g.status)) {
      entry.hoursTaught += (g._sum.durationMin ?? 0) / 60;
    }
    if (CANCELLATION_STATUSES.includes(g.status)) entry.cancellations += g._count._all;
    if (g.status === "MAKEUP") entry.makeups += g._count._all;
    statsByTeacher.set(g.teacherId, entry);
  }

  const totalRealizado = payrollRows.reduce((sum, r) => sum + r.realizado, 0);

  return payrollRows.map((r) => {
    const stats = statsByTeacher.get(r.teacherId) ?? {
      totalLessons: 0,
      hoursTaught: 0,
      cancellations: 0,
      makeups: 0,
    };
    return {
      teacherId: r.teacherId,
      teacherName: r.teacherName,
      previsto: r.previsto,
      realizado: r.realizado,
      shareOfTotal: totalRealizado > 0 ? (r.realizado / totalRealizado) * 100 : 0,
      hoursTaught: stats.hoursTaught,
      totalLessons: stats.totalLessons,
      cancellations: stats.cancellations,
      makeups: stats.makeups,
      cancellationRate: stats.totalLessons > 0 ? (stats.cancellations / stats.totalLessons) * 100 : 0,
      makeupRate: stats.totalLessons > 0 ? (stats.makeups / stats.totalLessons) * 100 : 0,
    };
  });
}

// Per-teacher breakdown behind the admin dashboard's "Horas lecionadas
// (mês)" tile — COMPLETED-only, same as that tile's own hoursTaught figure
// (see getAdminDashboardData), so these rows always sum to exactly that
// number instead of drifting from it like REALIZED_STATUSES would.
export async function getTeacherHoursForMonth(year: number, month: number) {
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999);

  const stats = await prisma.lesson.groupBy({
    by: ["teacherId"],
    where: { scheduledAt: { gte: monthStart, lte: monthEnd }, status: "COMPLETED" },
    _sum: { durationMin: true },
    _count: { _all: true },
  });

  const teachers = await prisma.teacherProfile.findMany({
    where: { id: { in: stats.map((s) => s.teacherId) } },
    include: { user: true },
  });
  const teacherById = new Map(teachers.map((t) => [t.id, t]));

  return stats
    .map((s) => ({
      teacherId: s.teacherId,
      teacherName: teacherById.get(s.teacherId)?.user.name ?? "—",
      lessonsCompleted: s._count._all,
      hoursTaught: (s._sum.durationMin ?? 0) / 60,
    }))
    .sort((a, b) => b.hoursTaught - a.hoursTaught);
}

export type TeacherMonthlyPerformanceRow = Awaited<ReturnType<typeof getTeacherMonthlyPerformance>>[number];

// One teacher's own history over the last `monthsBack` months (oldest
// first) for the detail page's trend charts. "Esperadas" is every lesson
// that was ever on the calendar that month regardless of status (what was
// actually booked, not today's active-roster contract projected
// backward) so past months stay accurate even after students changed
// teachers or canceled — "Dadas" is the REALIZED_STATUSES subset of that
// same set. "Alunos ativos" is the distinct students that had at least one
// lesson with this teacher that month, the same lesson-driven-activity
// proxy, for the same reason: there's no stored history of who was active
// as of a past month, only who is active today.
export async function getTeacherMonthlyTrend(teacherId: string, monthsBack = 12) {
  const now = brazilToday();
  const buckets = Array.from({ length: monthsBack }).map((_, i) => {
    const d = subMonths(now, monthsBack - 1 - i);
    return {
      start: startOfMonth(d),
      end: endOfMonth(d),
      year: d.getFullYear(),
      month: d.getMonth(),
      label: format(d, "MMM"),
    };
  });

  const [payrolls, lessons] = await Promise.all([
    Promise.all(buckets.map((b) => getTeacherPayrollForMonth(b.year, b.month))),
    prisma.lesson.findMany({
      where: {
        teacherId,
        scheduledAt: { gte: buckets[0].start, lte: buckets[buckets.length - 1].end },
      },
      select: { scheduledAt: true, status: true, studentId: true },
    }),
  ]);

  return buckets.map((b, i) => {
    const payrollRow = payrolls[i].rows.find((r) => r.teacherId === teacherId);
    const monthLessons = lessons.filter((l) => l.scheduledAt >= b.start && l.scheduledAt <= b.end);
    const givenLessons = monthLessons.filter((l) =>
      (REALIZED_STATUSES as readonly string[]).includes(l.status)
    ).length;
    return {
      month: b.label,
      previsto: payrollRow?.previsto ?? 0,
      realizado: payrollRow?.realizado ?? 0,
      expectedLessons: monthLessons.length,
      givenLessons,
      activeStudents: new Set(monthLessons.map((l) => l.studentId)).size,
    };
  });
}

// Per-teacher counts of the four lesson outcomes the Alertas de
// frequência page cares about (NC, CT, CA, CP — see the LessonStatus
// enum's own comments), for the current month across every active
// teacher — the "who's this actually happening with" breakdown behind
// that page's per-student alert cards, which only ever show the
// students already over the alert threshold, not the full distribution.
export async function getTeacherCancellationBreakdown(year: number, month: number) {
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999);

  const [teachers, stats] = await Promise.all([
    prisma.teacherProfile.findMany({
      where: { user: { active: true } },
      include: { user: true },
    }),
    prisma.lesson.groupBy({
      by: ["teacherId", "status"],
      where: {
        scheduledAt: { gte: monthStart, lte: monthEnd },
        status: { in: ["NO_SHOW", "CANCELED_LATE", "CANCELED_BY_STUDENT", "CANCELED_BY_TEACHER"] },
      },
      _count: { _all: true },
    }),
  ]);

  const countsByTeacher = new Map<
    string,
    { noShow: number; canceledLate: number; canceledByStudent: number; canceledByTeacher: number }
  >();
  for (const g of stats) {
    const entry = countsByTeacher.get(g.teacherId) ?? {
      noShow: 0,
      canceledLate: 0,
      canceledByStudent: 0,
      canceledByTeacher: 0,
    };
    if (g.status === "NO_SHOW") entry.noShow += g._count._all;
    if (g.status === "CANCELED_LATE") entry.canceledLate += g._count._all;
    if (g.status === "CANCELED_BY_STUDENT") entry.canceledByStudent += g._count._all;
    if (g.status === "CANCELED_BY_TEACHER") entry.canceledByTeacher += g._count._all;
    countsByTeacher.set(g.teacherId, entry);
  }

  return teachers
    .map((t) => ({
      teacherId: t.id,
      teacherName: t.user.name,
      ...(countsByTeacher.get(t.id) ?? {
        noShow: 0,
        canceledLate: 0,
        canceledByStudent: 0,
        canceledByTeacher: 0,
      }),
    }))
    .sort((a, b) => teacherOrderIndex(a.teacherName) - teacherOrderIndex(b.teacherName));
}

// Férias provision — 8,3% (≈1/12) of each teacher's Atual total for HOURLY
// assignments (classes actually given this month, priced at rate — see
// contratadoFerias on getTeacherPayrollForMonth) plus the flat amount in
// full for MONTHLY (salaried regardless of attendance). HOURLY férias
// grows with real attendance, not a forecast — a class that never
// happened never provisions for it. PERCENTAGE-mode assignments are
// excluded entirely (a cut of the student's charge isn't a salaried
// assignment, so it doesn't accrue férias). "Mensal" is just the current
// month's own provision; "Anual" sums a real getTeacherPayrollForMonth
// call for every month from January through the current one — not the
// current month's rate projected backward — so a payroll that was
// smaller or larger in an earlier month is reflected accurately instead
// of assumed constant. Currently-inactive teachers who taught earlier in
// the year are missed here, same limitation as getTeacherPayrollForMonth
// itself (both only ever look at today's active roster).
export async function getTeacherFeriasForYear(year: number, throughMonth: number) {
  const months = Array.from({ length: throughMonth + 1 }, (_, m) => m);
  const monthlyPayrolls = await Promise.all(months.map((m) => getTeacherPayrollForMonth(year, m)));

  const byTeacher = new Map<string, { teacherName: string; monthlyBase: number; annualBase: number }>();
  monthlyPayrolls.forEach((payroll, i) => {
    const isCurrentMonth = i === throughMonth;
    for (const row of payroll.rows) {
      const entry = byTeacher.get(row.teacherId) ?? {
        teacherName: row.teacherName,
        monthlyBase: 0,
        annualBase: 0,
      };
      entry.annualBase += row.contratadoFerias;
      if (isCurrentMonth) entry.monthlyBase = row.contratadoFerias;
      byTeacher.set(row.teacherId, entry);
    }
  });

  const teachers = [...byTeacher.entries()]
    .map(([teacherId, t]) => ({
      teacherId,
      teacherName: t.teacherName,
      monthlyProvision: t.monthlyBase * 0.083,
      annualProvision: t.annualBase * 0.083,
    }))
    .sort((a, b) => teacherOrderIndex(a.teacherName) - teacherOrderIndex(b.teacherName));

  const totals = teachers.reduce(
    (acc, t) => ({
      monthly: acc.monthly + t.monthlyProvision,
      annual: acc.annual + t.annualProvision,
    }),
    { monthly: 0, annual: 0 }
  );

  return { teachers, totals };
}

// Breaks one teacher's month down by lesson status — hours and pay per
// status group, so the previsto/realizado totals on the payroll list are
// traceable to exactly which classes make them up. Pay is resolved per
// student/group (resolveTeacherAssignment), not a single flat rate, so
// the "groups" totals are built up from the per-student breakdown rather
// than the other way around. A MONTHLY-mode student's flat fee isn't
// attributable to any one lesson status, so it's excluded from "groups"
// (which stays purely about hours/lessons per status) and only appears
// on that student's own row and in the page totals.
export async function getTeacherPayrollDetail(teacherId: string, year: number, month: number) {
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999);

  const teacher = await prisma.teacherProfile.findUnique({
    where: { id: teacherId },
    include: { user: true },
  });
  if (!teacher) return null;

  const [lessons, assignedStudents] = await Promise.all([
    prisma.lesson.findMany({
      where: { teacherId, scheduledAt: { gte: monthStart, lte: monthEnd } },
      select: {
        studentId: true,
        status: true,
        durationMin: true,
        rescheduledTo: { select: { scheduledAt: true } },
      },
    }),
    // Every active student, not just ones currently assigned to this
    // teacher — resolveTeacherAssignment below (same check
    // getTeacherPayrollForMonth already does against this same global
    // pool) is what actually decides who belongs to this teacher for the
    // month. A student whose CURRENT teacher is someone else, but whose
    // teacherHistory genuinely assigns them to this teacher for the
    // viewed month, would otherwise never be found here at all — neither
    // by current teacherId (it's someone else's) nor by a real lesson
    // (if one was never generated correctly under this teacher's id) —
    // even though the teacher-level Férias/payroll total already counts
    // them correctly via this same broader pool.
    prisma.studentProfile.findMany({ where: { status: "ACTIVE" }, include: { user: true } }),
  ]);
  const countedLessons = lessons.filter((l) => !isAbsorbedCancellation(l, monthStart, monthEnd));
  const statusBreakdown = aggregateByStatus(countedLessons);
  const studentBreakdown = aggregateByStudentStatus(countedLessons);

  const fallbackHourlyRate = resolveHistoricalAmount(
    teacher.hourlyRate,
    teacher.hourlyRateHistory,
    monthStart
  );

  // Every student who has any lesson with this teacher this month — active,
  // paused, or canceled — so nobody who was actually taught (or is still on
  // the schedule) drops off just because their status changed since.
  const studentIds = [...new Set(studentBreakdown.map((g) => g.studentId))];
  const missingIds = studentIds.filter((id) => !assignedStudents.some((s) => s.id === id));
  const extraStudents = missingIds.length
    ? await prisma.studentProfile.findMany({ where: { id: { in: missingIds } }, include: { user: true } })
    : [];
  const students = [...assignedStudents, ...extraStudents];
  const studentById = new Map(students.map((s) => [s.id, s]));
  const chargeOwnAmounts = await getOwnChargeAmountsForMonth(students.map((s) => s.id), monthStart);
  // Every REAL lesson these candidate students had this month, under ANY
  // teacher — not just this one (unlike `lessons` above) — so a mid-month
  // teacher change's Contratado split (resolveContractedSplit) knows what
  // the OUTGOING teacher actually taught, even when this page is for the
  // incoming one.
  const allLessonsForStudents = await prisma.lesson.findMany({
    where: { studentId: { in: students.map((s) => s.id) }, scheduledAt: { gte: monthStart, lte: monthEnd } },
    select: { studentId: true, teacherId: true, status: true },
  });
  const realizedCountByTeacherByStudent = new Map<string, Map<string, number>>();
  for (const l of allLessonsForStudents) {
    if (!(REALIZED_STATUSES as readonly string[]).includes(l.status)) continue;
    const studentMap = realizedCountByTeacherByStudent.get(l.studentId) ?? new Map<string, number>();
    studentMap.set(l.teacherId, (studentMap.get(l.teacherId) ?? 0) + 1);
    realizedCountByTeacherByStudent.set(l.studentId, studentMap);
  }
  // This teacher's own share (aulas/horas) of each student's Contratado
  // quota — see resolveContractedSplit. Computed once per student here
  // instead of inline below, since both loops below need the same value.
  const contractedForStudent = new Map(
    students.map((s) => {
      const split = resolveContractedSplit(s, monthStart, realizedCountByTeacherByStudent.get(s.id) ?? new Map());
      const aulas = split.get(teacherId) ?? 0;
      const avgDuration = resolveAverageClassDuration(s.lessonSchedule, monthStart);
      return [s.id, { count: aulas, hours: aulas * avgDuration }];
    })
  );

  const payByStatus = new Map<string, number>();
  const byStudent = new Map<
    string,
    {
      hours: number;
      previsto: number;
      realizado: number;
      count: number;
      // Aulas/horas already given so far (REALIZED_STATUSES only) — the
      // attendance-side counterpart to "realizado", so the money figure
      // is traceable to how many classes it's actually backed by instead
      // of showing up with no context, same "count/hours" pair Previsto
      // already gets.
      realizedCount: number;
      realizedHours: number;
      rate: number;
      mode: TeacherPayMode;
      percentage: number;
      // What the real weekly schedule says this student is contracted
      // for — real occurrences this month (within this teacher's own
      // assignment window) and the hours that works out to, independent
      // of how many lessons actually got generated/given this month
      // (unlike count/hours above, which are both calendar-driven).
      contractedCount: number;
      contractedHours: number;
      contratado: number;
    }
  >();

  // Every assigned student gets seeded up front — flat-fee ones priced in
  // full immediately (regardless of lessons, as before), and now HOURLY
  // ones too, with their Contratado figures resolved right away but
  // previsto/realizado left at 0 to be filled in by real lessons below.
  // Without seeding HOURLY here, a student genuinely assigned this month
  // (per teacherHistory/cadastro) but with no lesson actually generated
  // for it — a scheduling gap, enrolled partway through, etc. — was
  // completely invisible on this page, even though getTeacherPayrollForMonth's
  // teacher-level Contratado/Férias total already counted them.
  for (const student of assignedStudents) {
    const assignment = resolveTeacherAssignment(
      student,
      teacherId,
      monthStart,
      fallbackHourlyRate,
      chargeOwnAmounts.get(student.id) ?? 0
    );
    if (!assignment.assigned) continue;
    // This teacher's own share of the student's Contratado quota — see
    // resolveContractedSplit. A mid-month teacher change splits it; a
    // student with just one teacher this month gets the whole thing.
    const { count: contractedCount, hours: contractedHours } =
      contractedForStudent.get(student.id) ?? { count: 0, hours: 0 };
    if (isFlatAssignment(assignment.mode)) {
      byStudent.set(student.id, {
        hours: 0,
        previsto: assignment.monthlyAmount,
        realizado: assignment.monthlyAmount,
        count: 0,
        realizedCount: 0,
        realizedHours: 0,
        rate: equivalentHourlyRate(assignment.monthlyAmount, contractedHours),
        mode: assignment.mode,
        percentage: assignment.percentage,
        contractedCount,
        contractedHours,
        contratado: assignment.monthlyAmount,
      });
    } else {
      byStudent.set(student.id, {
        hours: 0,
        previsto: 0,
        realizado: 0,
        count: 0,
        realizedCount: 0,
        realizedHours: 0,
        rate: assignment.rate,
        mode: "HOURLY",
        percentage: 0,
        contractedCount,
        contractedHours,
        contratado: contractedHours * assignment.rate,
      });
    }
  }

  for (const g of studentBreakdown) {
    const student = studentById.get(g.studentId);
    const assignment = student
      ? resolveTeacherAssignment(
          student,
          teacherId,
          monthStart,
          fallbackHourlyRate,
          chargeOwnAmounts.get(student.id) ?? 0
        )
      : { assigned: false, mode: "HOURLY" as const, rate: fallbackHourlyRate, monthlyAmount: 0, percentage: 0 };
    const hours = (g._sum.durationMin ?? 0) / 60;
    const isRealized = (REALIZED_STATUSES as readonly string[]).includes(g.status);

    if (isFlatAssignment(assignment.mode)) {
      // Already counted as a flat fee above — only track hours/count here,
      // for attendance context, not pay. A flat-fee student is paid in
      // full regardless of attendance, so their "realized" hours/count
      // just mirror the total — there's no partial-payment concept to
      // track separately here.
      // student is guaranteed defined here — isFlatAssignment only ever
      // true above when the ternary at this block's top resolved a real
      // assignment, which requires a real student.
      const contractedLoad = contractedForStudent.get(student!.id) ?? { count: 0, hours: 0 };
      const entry = byStudent.get(g.studentId) ?? {
        hours: 0,
        previsto: assignment.monthlyAmount,
        realizado: assignment.monthlyAmount,
        count: 0,
        realizedCount: 0,
        realizedHours: 0,
        rate: equivalentHourlyRate(assignment.monthlyAmount, contractedLoad.hours),
        mode: assignment.mode,
        percentage: assignment.percentage,
        contractedCount: contractedLoad.count,
        contractedHours: contractedLoad.hours,
        contratado: assignment.monthlyAmount,
      };
      entry.hours += hours;
      entry.count += g._count._all;
      entry.realizedHours += hours;
      entry.realizedCount += g._count._all;
      byStudent.set(g.studentId, entry);
      continue;
    }

    const rate = assignment.rate;
    const pay = hours * rate;

    payByStatus.set(g.status, (payByStatus.get(g.status) ?? 0) + pay);

    // This teacher's own share (see resolveContractedSplit) of the
    // student's Contratado quota — 0/0 for a one-off substitute who has no
    // real cadastro claim on this student at all, same as before. Férias
    // no longer depends on this at all (it's realizado-based now — see
    // getTeacherPayrollForMonth's contratadoFerias), so a substitute's
    // coverage doesn't need to be folded into "contratado" here anymore;
    // their realizado (below) already carries it correctly on its own.
    const contractedLoad = contractedForStudent.get(g.studentId) ?? { count: 0, hours: 0 };
    const entry = byStudent.get(g.studentId) ?? {
      hours: 0,
      previsto: 0,
      realizado: 0,
      count: 0,
      realizedCount: 0,
      realizedHours: 0,
      rate,
      mode: assignment.mode,
      percentage: assignment.percentage,
      contractedCount: contractedLoad.count,
      contractedHours: contractedLoad.hours,
      contratado: contractedLoad.hours * rate,
    };
    entry.count += g._count._all;
    // Previsto counts every class regardless of status — it's a forecast
    // of the full month assuming everything is given, not a running total,
    // so a cancellation doesn't shrink it. Horas follows the same rule, so
    // Horas × Valor/hora always equals Previsto on this row.
    entry.hours += hours;
    entry.previsto += pay;
    if (isRealized) {
      entry.realizado += pay;
      entry.realizedCount += g._count._all;
      entry.realizedHours += hours;
    }
    byStudent.set(g.studentId, entry);
  }

  const groups = statusBreakdown
    .filter((g) => g._count._all > 0)
    .map((g) => {
      const hours = (g._sum.durationMin ?? 0) / 60;
      return {
        status: g.status,
        count: g._count._all,
        hours,
        pay: payByStatus.get(g.status) ?? 0,
        countsAsPrevisto: true,
        countsAsRealizado: (REALIZED_STATUSES as readonly string[]).includes(g.status),
      };
    })
    .sort((a, b) => b.hours - a.hours);

  // A "grupo" cadastro should show its group name here, not the owner's
  // own name — same rule as the student detail page header.
  const studentNameById = new Map(students.map((s) => [s.id, s.groupName ?? s.user.name]));
  // Whether this is a "grupo" cadastro at all — for the teacher payment
  // PDF's Individual/Grupo/Contrato especial split (see
  // teacher-payment-document.tsx), which can't tell from studentName alone
  // (a group's own name could coincidentally read like a person's name).
  const isGroupById = new Map(students.map((s) => [s.id, Boolean(s.groupName)]));
  const studentTotals = [...byStudent.entries()]
    .map(([studentId, t]) => ({
      studentId,
      studentName: studentNameById.get(studentId) ?? "Aluno removido",
      isGroup: isGroupById.get(studentId) ?? false,
      ...t,
    }))
    .sort((a, b) => b.previsto - a.previsto);

  // Totals come from the per-student breakdown (not the per-status
  // groups) so a MONTHLY-fixed student's flat fee — which isn't
  // attributable to any one lesson status — is still counted.
  const totals = studentTotals.reduce(
    (acc, s) => ({ previsto: acc.previsto + s.previsto, realizado: acc.realizado + s.realizado }),
    { previsto: 0, realizado: 0 }
  );

  return {
    teacherId: teacher.id,
    teacherName: teacher.user.name,
    fallbackHourlyRate,
    groups,
    totals,
    students: studentTotals,
  };
}

export async function listTeachers() {
  // Includes inactive teachers too (not just active) so admins can find and
  // reactivate them from the same list instead of only via Usuários.
  const teachers = await prisma.teacherProfile.findMany({
    include: { user: true, students: true },
  });
  // Active teachers first (in the fixed display order), inactive/canceled
  // ones pushed to the back (also in that order among themselves, so a
  // reactivated teacher doesn't jump to a random spot).
  teachers.sort(
    (a, b) =>
      Number(b.user.active) - Number(a.user.active) ||
      teacherOrderIndex(a.user.name) - teacherOrderIndex(b.user.name)
  );

  // Brazil's current month, not the server's own UTC month — startOfMonth
  // on a raw new Date() would silently roll over to next month every
  // evening after ~21:00 Brazil time.
  const monthStart = startOfMonth(brazilToday());
  const monthEnd = endOfMonth(brazilToday());

  return Promise.all(
    teachers.map(async (t) => {
      // "Esperadas" — how many real (non-makeup) lessons are actually on
      // the calendar this month for their current active students, same
      // basis as the student's own "Aulas A Dar Esse Mês" — not the flat
      // lessonsPerMonth contract value, which months don't evenly divide
      // into (e.g. a 2x/week schedule can land 8 or 9 times depending on
      // how the weekdays fall that month). "Realizadas" — how many
      // actually happened (OK/NC/R), whichever is lower or higher
      // depending on the month, since either can vary independently.
      const activeStudentsList = t.students.filter((s) => s.status === "ACTIVE");
      const expectedLessonsThisMonth = await prisma.lesson.count({
        where: {
          teacherId: t.id,
          studentId: { in: activeStudentsList.map((s) => s.id) },
          scheduledAt: { gte: monthStart, lte: monthEnd },
          isMakeup: false,
        },
      });
      const actualLessonsThisMonth = await prisma.lesson.count({
        where: {
          teacherId: t.id,
          scheduledAt: { gte: monthStart, lte: monthEnd },
          status: { in: [...REALIZED_STATUSES] },
        },
      });
      return {
        ...t,
        expectedLessonsThisMonth,
        actualLessonsThisMonth,
        activeStudents: activeStudentsList.length,
      };
    })
  );
}

// Ativos first, then Pausados, then Cancelados — a mix sorted only by
// name (or insertion order) buries the students a teacher actually
// teaches among ones long gone.
const STUDENT_STATUS_ORDER: Record<StudentStatus, number> = { ACTIVE: 0, PAUSED: 1, CANCELED: 2 };

export async function getTeacherDetail(teacherId: string) {
  const teacher = await prisma.teacherProfile.findUnique({
    where: { id: teacherId },
    include: {
      user: true,
      students: { include: { user: true } },
      lessons: { orderBy: { scheduledAt: "desc" }, take: 50 },
    },
  });
  if (!teacher) return null;

  teacher.students.sort(
    (a, b) =>
      STUDENT_STATUS_ORDER[a.status] - STUDENT_STATUS_ORDER[b.status] ||
      a.user.name.localeCompare(b.user.name)
  );

  // Brazil's current month, not the server's own UTC month — see
  // listTeachers for why startOfMonth(new Date()) miscounts.
  const monthStart = startOfMonth(brazilToday());
  const monthEnd = endOfMonth(brazilToday());

  // Brazil calendar day, not the server's own UTC day — see
  // getTeacherDashboardData for why startOfDay/endOfDay(now) miscounts.
  const todayBrazilStr = toBrazilDateString(new Date());
  const todayLessons = await prisma.lesson.count({
    where: {
      teacherId,
      scheduledAt: {
        gte: brazilDateTime(todayBrazilStr, "00:00"),
        lte: endOfBrazilDay(new Date(todayBrazilStr)),
      },
    },
  });
  const completedTotal = await prisma.lesson.count({
    where: { teacherId, status: "COMPLETED" },
  });

  const statusBreakdown = await prisma.lesson.groupBy({
    by: ["status"],
    where: { teacherId, scheduledAt: { gte: monthStart, lte: monthEnd } },
    _count: { _all: true },
    _sum: { durationMin: true },
  });
  const countByStatus = new Map(statusBreakdown.map((g) => [g.status, g._count._all]));
  const actualLessonsThisMonth = REALIZED_STATUSES.reduce(
    (sum, status) => sum + (countByStatus.get(status) ?? 0),
    0
  );
  const canceledByStudentThisMonth = countByStatus.get("CANCELED_BY_STUDENT") ?? 0;
  const canceledByTeacherThisMonth = countByStatus.get("CANCELED_BY_TEACHER") ?? 0;
  const makeupThisMonth = countByStatus.get("MAKEUP") ?? 0;
  // Minutes come from each lesson's durationMin, which is itself derived
  // from the student's registered lesson schedule (start/end time) when
  // the lesson was generated — so this already reflects real class times,
  // not a flat per-lesson assumption.
  const minutesTaughtThisMonth = statusBreakdown
    .filter((g) => (REALIZED_STATUSES as readonly string[]).includes(g.status))
    .reduce((sum, g) => sum + (g._sum.durationMin ?? 0), 0);

  // Same basis as listTeachers' expectedLessonsThisMonth — real
  // non-makeup lessons actually on the calendar this month, not the flat
  // lessonsPerMonth contract value (see that comment for why they can
  // differ).
  const expectedLessonsThisMonth = await prisma.lesson.count({
    where: {
      teacherId,
      studentId: { in: teacher.students.filter((s) => s.status === "ACTIVE").map((s) => s.id) },
      scheduledAt: { gte: monthStart, lte: monthEnd },
      isMakeup: false,
    },
  });

  return {
    ...teacher,
    todayLessons,
    completedTotal,
    actualLessonsThisMonth,
    expectedLessonsThisMonth,
    canceledByStudentThisMonth,
    canceledByTeacherThisMonth,
    makeupThisMonth,
    hoursTaughtThisMonth: minutesTaughtThisMonth / 60,
  };
}
