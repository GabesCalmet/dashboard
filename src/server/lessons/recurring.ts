import { prisma } from "@/lib/prisma";
import { BRAZIL_UTC_OFFSET_MS, brazilToday, endOfBrazilDay, toBrazilDateString } from "@/lib/timezone";
import { pickLatestOverlap } from "@/server/billing";

const HORIZON_WEEKS = 12;

type ScheduleEntry = {
  weekday: number;
  start: string;
  end: string;
  // Scopes when this specific entry is in effect — set when a schedule
  // changed and the old entry was kept on record instead of deleted.
  // Undefined means "since enrollment" / "still ongoing" respectively.
  from?: string;
  until?: string;
};

function parseSchedule(value: unknown): ScheduleEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (e): e is ScheduleEntry =>
        typeof e === "object" &&
        e !== null &&
        typeof (e as Record<string, unknown>).weekday === "number"
    )
    .map((e) => ({
      weekday: e.weekday,
      start: typeof e.start === "string" ? e.start : "",
      end: typeof e.end === "string" ? e.end : "",
      from: typeof e.from === "string" && e.from ? e.from : undefined,
      until: typeof e.until === "string" && e.until ? e.until : undefined,
    }));
}

function durationFromTimes(start: string, end: string) {
  if (!start || !end) return 50;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const minutes = eh * 60 + em - (sh * 60 + sm);
  return minutes > 0 ? minutes : 50;
}

type SelectHistoryEntry = { id: string; from?: string; until?: string };

function parseSelectHistory(value: unknown): SelectHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (e): e is SelectHistoryEntry =>
        typeof e === "object" && e !== null && typeof (e as Record<string, unknown>).id === "string"
    )
    .map((e) => ({
      id: e.id,
      from: typeof e.from === "string" && e.from ? e.from : undefined,
      until: typeof e.until === "string" && e.until ? e.until : undefined,
    }));
}

// Resolves which teacher a lesson on a given date should be assigned to —
// using the historical entry in effect then, if a teacher change was
// recorded, falling back to the student's current teacherId for any date
// no history entry covers.
function resolveTeacherId(defaultTeacherId: string, history: SelectHistoryEntry[], date: Date) {
  if (history.length === 0) return defaultTeacherId;
  const match = pickLatestOverlap(history, (e) => {
    const from = e.from ? new Date(e.from) : null;
    const until = e.until ? endOfBrazilDay(new Date(e.until)) : null;
    if (from && date < from) return false;
    if (until && date > until) return false;
    return true;
  });
  return match ? match.id : defaultTeacherId;
}

type TeacherPayMode = "HOURLY" | "MONTHLY" | "PERCENTAGE";
type TeacherHistoryEntryFull = SelectHistoryEntry & {
  rate?: number;
  mode?: TeacherPayMode;
  monthlyAmount?: number;
  percentage?: number;
};

function parseTeacherHistoryFull(value: unknown): TeacherHistoryEntryFull[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (e): e is Record<string, unknown> & { id: string } =>
        typeof e === "object" && e !== null && typeof (e as Record<string, unknown>).id === "string"
    )
    .map((e) => ({
      id: e.id,
      from: typeof e.from === "string" && e.from ? e.from : undefined,
      until: typeof e.until === "string" && e.until ? e.until : undefined,
      rate: typeof e.rate === "number" ? e.rate : undefined,
      mode: e.mode === "MONTHLY" ? "MONTHLY" : e.mode === "PERCENTAGE" ? "PERCENTAGE" : "HOURLY",
      monthlyAmount: typeof e.monthlyAmount === "number" ? e.monthlyAmount : undefined,
      percentage: typeof e.percentage === "number" ? e.percentage : undefined,
    }));
}

// teacherId/teacherPayRate/teacherPayMode/teacherMonthlyAmount/
// teacherPercentage are meant to always mirror whichever teacherHistory
// entry covers TODAY (see schema.prisma) — but nothing re-evaluates that
// on its own as real calendar time crosses a vigência boundary with the
// cadastro form untouched, so it silently goes stale: a teacher change
// entered in advance gets saved correctly as of THAT day, then sits frozen
// even after its own start date arrives and the next one's already begun.
// Runs on every sync (cron or manual), before the ACTIVE-only branch below
// — even a paused student's Visão Geral deserves an honest "Professor
// atual" — and only ever writes when something's actually drifted.
async function resyncCurrentTeacherMirror(
  studentId: string,
  teacherId: string,
  teacherHistory: unknown,
  current: {
    teacherPayRate: number;
    teacherPayMode: TeacherPayMode;
    teacherMonthlyAmount: number;
    teacherPercentage: number;
  }
): Promise<string> {
  const entries = parseTeacherHistoryFull(teacherHistory);
  if (entries.length === 0) return teacherId;

  const today = brazilToday();
  const match = pickLatestOverlap(entries, (e) => {
    const from = e.from ? new Date(e.from) : null;
    const until = e.until ? endOfBrazilDay(new Date(e.until)) : null;
    if (from && today < from) return false;
    if (until && today > until) return false;
    return true;
  });
  if (!match) return teacherId;

  const mode = match.mode ?? "HOURLY";
  const rate = mode === "HOURLY" ? (match.rate ?? 0) : 0;
  const monthlyAmount = mode === "MONTHLY" ? (match.monthlyAmount ?? 0) : 0;
  const percentage = mode === "PERCENTAGE" ? (match.percentage ?? 0) : 0;

  const drifted =
    match.id !== teacherId ||
    mode !== current.teacherPayMode ||
    rate !== current.teacherPayRate ||
    monthlyAmount !== current.teacherMonthlyAmount ||
    percentage !== current.teacherPercentage;
  if (!drifted) return teacherId;

  await prisma.studentProfile.update({
    where: { id: studentId },
    data: {
      teacherId: match.id,
      teacherPayRate: rate,
      teacherPayMode: mode,
      teacherMonthlyAmount: monthlyAmount,
      teacherPercentage: percentage,
    },
  });
  return match.id;
}

// Regenerates a student's recurring lessons (from each schedule entry's own
// vigência "from" — or today, for an entry with none — through the last
// class on/before the 15th of the month closing out the next
// ~HORIZON_WEEKS, or their course end date if that comes sooner) to match
// their current weekly schedule.
//
// Matches by CALENDAR DATE, not exact instant: if a schedule entry's time
// changed but a lesson already exists on the same date (whatever its
// status — SCHEDULED, COMPLETED, CANCELED_HOLIDAY, ...), that existing row
// is just retimed in place (scheduledAt/durationMin/teacherId updated),
// preserving everything else about it (status, resumo, observações). This
// is what lets "I only changed the time" actually just change the time,
// even for a class a teacher already reported on, instead of leaving the
// old one stranded and generating a duplicate placeholder alongside it.
//
// A date that no longer matches any current schedule entry only gets
// deleted while still SCHEDULED (unconfirmed) — once a teacher has really
// reported an outcome for it, or a date's entry was removed from the
// schedule entirely, that row is real history and stays untouched. Manual
// bookings and makeups (isRecurring: false) are never touched either way.
// Resyncs every active, teacher-assigned student's recurring lessons —
// what both the weekly cron (see /api/cron/generate-recurring-lessons)
// and the admin's manual "Gerar aulas recorrentes agora" button run.
// Without one of those two actually firing regularly, the ~12-week
// window above only ever advances for a student whose cadastro someone
// happens to edit, so it can silently stop generating further ahead for
// everyone else.
export async function syncAllRecurringLessons() {
  const students = await prisma.studentProfile.findMany({
    where: { status: "ACTIVE", teacherId: { not: null } },
    select: { id: true },
  });
  for (const student of students) {
    await syncRecurringLessons(student.id);
  }
  return students.length;
}

export async function syncRecurringLessons(studentId: string) {
  const student = await prisma.studentProfile.findUnique({ where: { id: studentId } });
  if (!student || !student.teacherId) return;

  const resyncedTeacherId = await resyncCurrentTeacherMirror(studentId, student.teacherId, student.teacherHistory, {
    teacherPayRate: Number(student.teacherPayRate),
    teacherPayMode: student.teacherPayMode,
    teacherMonthlyAmount: Number(student.teacherMonthlyAmount),
    teacherPercentage: Number(student.teacherPercentage),
  });
  student.teacherId = resyncedTeacherId;

  if (student.status !== "ACTIVE") {
    // Paused/cancelled: no schedule is currently generating anything, so
    // just drop any leftover not-yet-happened placeholder — real reported
    // history stays either way. Becoming ACTIVE again regenerates fresh.
    await prisma.lesson.deleteMany({
      where: { studentId, isRecurring: true, status: "SCHEDULED" },
    });
    return;
  }

  const schedule = parseSchedule(student.lessonSchedule);

  const [existingRecurring, otherLessons, schoolBreaks] = await Promise.all([
    prisma.lesson.findMany({
      where: { studentId, isRecurring: true },
      select: { id: true, scheduledAt: true, status: true, durationMin: true, teacherId: true },
    }),
    // Manual bookings/makeups — never touched, only used below to avoid
    // double-booking a brand new generated lesson onto the exact same
    // instant one of these already occupies.
    prisma.lesson.findMany({
      where: { studentId, isRecurring: false },
      select: { scheduledAt: true },
    }),
    // School-wide pauses (e.g. the end-of-year break) — see SchoolBreak.
    prisma.schoolBreak.findMany({ select: { startDate: true, endDate: true } }),
  ]);
  // endDate is the day class resumes ("volta no dia"), not the last
  // paused day — so it's excluded from the paused range itself (a
  // strict "<", not an inclusive whole-day bound like the start side).
  // startDate stays inclusive: the day a break is set to start on is
  // already paused.
  function isInSchoolBreak(date: Date) {
    return schoolBreaks.some((b) => date >= b.startDate && date < b.endDate);
  }

  if (schedule.length === 0) {
    const toDelete = existingRecurring.filter((l) => l.status === "SCHEDULED").map((l) => l.id);
    if (toDelete.length > 0) {
      await prisma.lesson.deleteMany({ where: { id: { in: toDelete } } });
    }
    return;
  }

  const blockedTimes = new Set(otherLessons.map((l) => l.scheduledAt.getTime()));
  const existingByDate = new Map<string, typeof existingRecurring>();
  for (const l of existingRecurring) {
    const key = toBrazilDateString(l.scheduledAt);
    const bucket = existingByDate.get(key);
    if (bucket) bucket.push(l);
    else existingByDate.set(key, [l]);
  }

  const teacherHistory = parseSelectHistory(student.teacherHistory);

  const now = brazilToday();
  const rawHorizonEnd = new Date(now.getTime() + HORIZON_WEEKS * 7 * 24 * 60 * 60 * 1000);
  // Snapped forward to the 15th of whichever month the raw ~12-week horizon
  // lands in (or the next month's 15th, if it already fell past the 15th) —
  // so the visible window always ends on the last class on/before a 15th
  // instead of stopping mid-month wherever the flat week count happens to
  // land.
  const snappedHorizonEnd =
    rawHorizonEnd.getDate() <= 15
      ? new Date(rawHorizonEnd.getFullYear(), rawHorizonEnd.getMonth(), 15, 23, 59, 59, 999)
      : new Date(rawHorizonEnd.getFullYear(), rawHorizonEnd.getMonth() + 1, 15, 23, 59, 59, 999);
  // No separate course end date anymore — a course that's actually ending
  // belongs on the relevant schedule entry's own vigência "until" instead
  // (already honored below, per entry, independent of this rolling
  // default), same as "from" replaced the old enrollment start date.
  const horizonEnd = snappedHorizonEnd;

  const claimed = new Set<string>();
  const toCreate: {
    studentId: string;
    teacherId: string;
    scheduledAt: Date;
    durationMin: number;
    isRecurring: true;
  }[] = [];
  const toRetime: { id: string; scheduledAt: Date; durationMin: number; teacherId: string }[] = [];

  for (const entry of schedule) {
    if (!entry.start) continue;
    const [hour, minute] = entry.start.split(":").map(Number);
    if (Number.isNaN(hour) || Number.isNaN(minute)) continue;

    // An entry's own explicit "from" is always honored as-is, even when
    // it's in the past — the cadastro is the source of truth, so an entry
    // deliberately backdated (e.g. to record a real earlier period) isn't
    // silently clamped away. An entry with no "from" of its own at all
    // just starts generating from today — there's no separate enrollment
    // date to fall back to anymore; a deliberately earlier/later start
    // belongs on the entry's own vigência instead.
    const entryFrom = entry.from ? new Date(entry.from) : null;
    // endOfBrazilDay — otherwise a class later that same day in Brazil time
    // (which lands after UTC midnight, post timezone fix) gets excluded by
    // an "until" set to that exact day, as happened for a Saturday 08:00
    // class landing at 11:00 UTC against an "until" of UTC midnight.
    const entryUntil = entry.until ? endOfBrazilDay(new Date(entry.until)) : null;
    const rangeStart = entryFrom ?? now;
    const rangeEnd = entryUntil && entryUntil < horizonEnd ? entryUntil : horizonEnd;
    if (rangeStart > rangeEnd) continue;

    const cursor = new Date(rangeStart);
    cursor.setHours(0, 0, 0, 0);
    const daysUntilTarget = (entry.weekday - cursor.getDay() + 7) % 7;
    cursor.setDate(cursor.getDate() + daysUntilTarget);
    // setHours operates in the server's local time, which on Vercel is
    // always UTC regardless of deployment region — so this sets hour:minute
    // as if it were already UTC. Shift by the Brazil offset to get the
    // instant that's actually hour:minute in Brazil wall-clock time.
    cursor.setHours(hour, minute, 0, 0);
    cursor.setTime(cursor.getTime() + BRAZIL_UTC_OFFSET_MS);
    if (cursor < rangeStart) cursor.setDate(cursor.getDate() + 7);

    while (cursor <= rangeEnd) {
      // Inside a school-wide pause — leave this date unclaimed (not
      // created, not retimed). Any already-generated SCHEDULED lesson on
      // it then falls out as "orphaned" below and gets deleted, same as
      // a date a changed weekly schedule no longer produces.
      if (isInSchoolBreak(cursor)) {
        cursor.setDate(cursor.getDate() + 7);
        continue;
      }

      const dateKey = toBrazilDateString(cursor);
      const candidate = (existingByDate.get(dateKey) ?? []).find((l) => !claimed.has(l.id));
      if (candidate) {
        claimed.add(candidate.id);
        const newDuration = durationFromTimes(entry.start, entry.end);
        const newTeacherId = resolveTeacherId(student.teacherId, teacherHistory, cursor);
        // Retime whenever the start instant, the duration, or the teacher
        // changed — not just the start instant. Two schedule entries can
        // share the same start time (e.g. a backdated duration-only
        // change, like 19:00-19:30 replacing 19:00-19:45 for an earlier
        // window) — comparing only scheduledAt silently missed that,
        // leaving an already-generated lesson stuck at its old duration
        // forever, no matter how many times the sync re-ran.
        if (
          candidate.scheduledAt.getTime() !== cursor.getTime() ||
          candidate.durationMin !== newDuration ||
          candidate.teacherId !== newTeacherId
        ) {
          toRetime.push({
            id: candidate.id,
            scheduledAt: new Date(cursor),
            durationMin: newDuration,
            teacherId: newTeacherId,
          });
        }
      } else if (!blockedTimes.has(cursor.getTime())) {
        toCreate.push({
          studentId,
          teacherId: resolveTeacherId(student.teacherId, teacherHistory, cursor),
          scheduledAt: new Date(cursor),
          durationMin: durationFromTimes(entry.start, entry.end),
          isRecurring: true,
        });
      }
      cursor.setDate(cursor.getDate() + 7);
    }
  }

  // Anything isRecurring that no current entry claimed is orphaned — a
  // date/weekday the schedule no longer produces. Only safe to remove
  // while still SCHEDULED; anything a teacher already reported on stays
  // as real history even for a schedule that's since changed.
  const toDelete = existingRecurring
    .filter((l) => !claimed.has(l.id) && l.status === "SCHEDULED")
    .map((l) => l.id);

  await Promise.all([
    toDelete.length > 0 ? prisma.lesson.deleteMany({ where: { id: { in: toDelete } } }) : null,
    ...toRetime.map((u) =>
      prisma.lesson.update({
        where: { id: u.id },
        data: { scheduledAt: u.scheduledAt, durationMin: u.durationMin, teacherId: u.teacherId },
      })
    ),
  ]);
  if (toCreate.length > 0) {
    await prisma.lesson.createMany({ data: toCreate });
  }
}
