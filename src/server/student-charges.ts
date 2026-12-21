import { prisma } from "@/lib/prisma";
import { brazilToday } from "@/lib/timezone";
import { dueDateFor } from "@/server/billing";
import type { Prisma, BankAccount, ChargeCategory, ExpenseFrequency, PaymentStatus } from "@prisma/client";

export type StudentChargeLike = {
  payerName: string | null;
  amount: number;
  frequency: ExpenseFrequency;
  date: Date;
  dueDay: number | null;
  endDate: Date | null;
  bankAccount: BankAccount;
  category: ChargeCategory | null;
};

type RawChargeRow = {
  payerName: string | null;
  amount: unknown;
  frequency: ExpenseFrequency;
  date: Date;
  dueDay: number | null;
  endDate: Date | null;
  bankAccount: BankAccount;
  category: ChargeCategory | null;
};

// Converts a raw StudentCharge row (Decimal fields) into StudentChargeLike
// — the one place every caller funnels through.
export function toChargeLike<T extends RawChargeRow>(c: T): StudentChargeLike {
  return {
    payerName: c.payerName,
    amount: Number(c.amount),
    frequency: c.frequency,
    date: c.date,
    dueDay: c.dueDay,
    endDate: c.endDate,
    bankAccount: c.bankAccount,
    category: c.category,
  };
}

// A student's billing slot for one specific month — the StudentCharge
// counterpart to the old history-based BillingSlot in billing.ts (see
// getBillingSlots), now resolved from explicit charge rows instead of
// vigência arrays on the cadastro.
export type ChargeSlot = {
  payerName: string | null;
  amount: number;
  dueDay: number;
  bankAccount: BankAccount;
  category: ChargeCategory | null;
};

// Resolves which of a student's charges are active for a given reference
// month — one slot per distinct payerName (their own, a group member's, a
// third party's). `charges` must be ordered newest-created-first (see
// listStudentCharges) so that if two charges somehow overlap for the same
// payer/month, the most recently declared one wins — same "latest
// declaration wins" convention the old history resolver used
// (pickLatestOverlap), just simpler since a charge's own date/endDate is
// already an explicit window rather than something to infer.
export function getChargeSlotsForMonth(
  charges: StudentChargeLike[],
  referenceMonth: Date,
  // ignoreEndDate exists for getOwnChargeAmountsForMonth's sake (teacher
  // payroll's Percentual basis) — a paused/canceled student's charge gets
  // endDate'd the moment billing stops, but a lesson actually given that
  // same month still needs a real tuition figure to compute the
  // teacher's cut from, not whatever's left once billing already
  // stopped (0). Never pass this for anything revenue-facing ("previsto"
  // must still read 0 once a charge's own window has genuinely ended).
  { ignoreEndDate = false }: { ignoreEndDate?: boolean } = {}
): ChargeSlot[] {
  const monthStart = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth(), 1);
  const slots: ChargeSlot[] = [];
  const seen = new Set<string>();

  for (const c of charges) {
    const key = c.payerName ?? "";
    if (seen.has(key)) continue;

    if (c.frequency === "ONE_TIME") {
      const chargeMonth = new Date(c.date.getFullYear(), c.date.getMonth(), 1);
      if (chargeMonth.getTime() !== monthStart.getTime()) continue;
      slots.push({
        payerName: c.payerName,
        amount: c.amount,
        dueDay: c.date.getDate(),
        bankAccount: c.bankAccount,
        category: c.category,
      });
      seen.add(key);
      continue;
    }

    const startMonth = new Date(c.date.getFullYear(), c.date.getMonth(), 1);
    if (startMonth > monthStart) continue;
    const dueDay = c.dueDay ?? 10;
    if (c.endDate) {
      // Compared against this month's actual due date, not just the month
      // itself — an endDate that falls before this month's due day (e.g.
      // the student's last day was Nov 7th but the charge is due the 12th)
      // means this month was never actually owed, so it's excluded too, not
      // just the months after it.
      // ignoreEndDate only extends that grace through the calendar month
      // the charge actually ended in — the month a pause/cancel took
      // effect still needs a real tuition figure so the teacher's
      // Percentual cut for lessons actually given that month isn't 0 — but
      // every month after that, the charge is genuinely gone, same as
      // anywhere else; otherwise a paused/canceled student's last known
      // charge would keep paying the teacher forever.
      const endMonth = new Date(c.endDate.getFullYear(), c.endDate.getMonth(), 1);
      const stillOwed = ignoreEndDate ? endMonth >= monthStart : c.endDate >= dueDateFor(monthStart, dueDay);
      if (!stillOwed) continue;
    }
    slots.push({
      payerName: c.payerName,
      amount: c.amount,
      dueDay,
      bankAccount: c.bankAccount,
      category: c.category,
    });
    seen.add(key);
  }

  return slots;
}

// Manual per-month Payment-row overrides (see PaymentOverrideButton),
// keyed by `${studentId}:${payerName ?? ""}` — merged into a computed
// ChargeSlot list so "previsto" reflects an admin's explicit one-off
// correction for a specific month instead of just the charge's own
// steady-state default. An override is strictly more certain information
// than whatever the cadastro says, since it's a deliberate, already-
// recorded decision about this exact month — see the Flavia
// December-discount report this was built for.
async function getManualOverrideAmounts(where: Prisma.PaymentWhereInput): Promise<Map<string, number>> {
  const rows = await prisma.payment.findMany({
    where: { ...where, manualOverride: true },
    select: { studentId: true, payerName: true, amount: true },
  });
  return new Map(rows.map((r) => [`${r.studentId}:${r.payerName ?? ""}`, Number(r.amount)]));
}

function applyManualOverrides(
  studentId: string,
  slots: ChargeSlot[],
  overrides: Map<string, number>
): ChargeSlot[] {
  if (overrides.size === 0) return slots;
  return slots.map((s) => {
    const override = overrides.get(`${studentId}:${s.payerName ?? ""}`);
    return override !== undefined ? { ...s, amount: override } : s;
  });
}

// A single student's charge slots for one month — used wherever a Payment
// row needs to be created from scratch for a slot that doesn't have one
// yet (see setCobrancaStatus/setPaymentBankAccountOverride), to know what
// amount/dueDay/bankAccount that new row should start with.
export async function getStudentChargeSlotsForMonth(
  studentId: string,
  referenceMonth: Date
): Promise<ChargeSlot[]> {
  const charges = await prisma.studentCharge.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
  });
  return getChargeSlotsForMonth(charges.map(toChargeLike), referenceMonth);
}

// Batched version of "what's this student's own charge worth this month"
// for every id in `studentIds` at once — built for teacher payroll's
// Percentual mode (a teacher paid a % of the student's own charge), which
// resolves this once per student/teacher pair and can't afford an
// individual query each time. Only the student's own slot (payerName:
// null) is relevant there — a third party's or group member's portion
// isn't what the assigned teacher's percentage is computed against.
// Missing from the returned map means "no active own-charge this month,"
// which callers should treat as 0. Deliberately ignores the charge's own
// endDate (see getChargeSlotsForMonth's ignoreEndDate) — a student who
// paused/canceled mid-month still had real lessons given that month, and
// the teacher's percentage still needs a real tuition figure to be
// computed from, not 0 just because billing itself already stopped.
export async function getOwnChargeAmountsForMonth(
  studentIds: string[],
  referenceMonth: Date
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (studentIds.length === 0) return result;

  const monthStart = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth(), 1);
  const [charges, overrides] = await Promise.all([
    prisma.studentCharge.findMany({
      where: { studentId: { in: studentIds } },
      orderBy: { createdAt: "desc" },
    }),
    getManualOverrideAmounts({ studentId: { in: studentIds }, referenceMonth: monthStart }),
  ]);

  const byStudent = new Map<string, typeof charges>();
  for (const c of charges) {
    const bucket = byStudent.get(c.studentId);
    if (bucket) bucket.push(c);
    else byStudent.set(c.studentId, [c]);
  }

  for (const [studentId, list] of byStudent) {
    const slots = applyManualOverrides(
      studentId,
      getChargeSlotsForMonth(list.map(toChargeLike), monthStart, { ignoreEndDate: true }),
      overrides
    );
    const slot = slots.find((s) => s.payerName === null);
    if (slot) result.set(studentId, slot.amount);
  }

  return result;
}

// Same batched "this student's own charge slot this month" lookup as
// getOwnChargeAmountsForMonth, but returns the whole slot (amount AND
// category) instead of just the amount — for the Financeiro page's
// per-Categoria breakdown, which needs both at once per student. Missing
// from the returned map means "no active own-charge this month."
export async function getOwnChargeSlotsForMonth(
  studentIds: string[],
  referenceMonth: Date
): Promise<Map<string, ChargeSlot>> {
  const result = new Map<string, ChargeSlot>();
  if (studentIds.length === 0) return result;

  const monthStart = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth(), 1);
  const [charges, overrides] = await Promise.all([
    prisma.studentCharge.findMany({
      where: { studentId: { in: studentIds } },
      orderBy: { createdAt: "desc" },
    }),
    getManualOverrideAmounts({ studentId: { in: studentIds }, referenceMonth: monthStart }),
  ]);

  const byStudent = new Map<string, typeof charges>();
  for (const c of charges) {
    const bucket = byStudent.get(c.studentId);
    if (bucket) bucket.push(c);
    else byStudent.set(c.studentId, [c]);
  }

  for (const [studentId, list] of byStudent) {
    const slots = applyManualOverrides(
      studentId,
      getChargeSlotsForMonth(list.map(toChargeLike), monthStart),
      overrides
    );
    const slot = slots.find((s) => s.payerName === null);
    if (slot) result.set(studentId, slot);
  }

  return result;
}

// Creates any Payment row a charge should have produced by `through`
// (inclusive, capped at the charge's own endDate) that doesn't already
// exist — one row for a ONE_TIME charge (its own `date` as the due date),
// one per month from `date` onward for a RECURRING one (each month's due
// date from `dueDay`). Skips any month that already has a Payment row for
// this studentId/referenceMonth/payerName, so it's safe to call
// repeatedly — e.g. every time a charge is created or edited — without
// ever duplicating or touching an existing row. bankAccountOverride is
// set explicitly on every row this creates (rather than left to whatever
// the old cadastro-based slot resolution would otherwise guess for an
// unrecognized payerName) so a charge's own account is always honored.
// Returns how many rows were created.
export async function materializeStudentCharge(
  studentId: string,
  charge: StudentChargeLike,
  through: Date
): Promise<number> {
  const now = brazilToday();
  let created = 0;

  if (charge.frequency === "ONE_TIME") {
    const monthStart = new Date(charge.date.getFullYear(), charge.date.getMonth(), 1);
    if (monthStart > through) return created;
    const existing = await prisma.payment.findFirst({
      where: { studentId, referenceMonth: monthStart, payerName: charge.payerName },
    });
    if (!existing) {
      await prisma.payment.create({
        data: {
          studentId,
          referenceMonth: monthStart,
          amount: charge.amount,
          dueDate: charge.date,
          payerName: charge.payerName,
          status: charge.date < now ? "LATE" : "PENDING",
          bankAccountOverride: charge.bankAccount,
        },
      });
      created++;
    }
    return created;
  }

  // RECURRING
  const dueDay = charge.dueDay ?? 10;
  const cappedThrough = charge.endDate && charge.endDate < through ? charge.endDate : through;
  const cursor = new Date(charge.date.getFullYear(), charge.date.getMonth(), 1);
  const endMonth = new Date(cappedThrough.getFullYear(), cappedThrough.getMonth(), 1);

  while (cursor <= endMonth) {
    const monthStart = new Date(cursor);
    const existing = await prisma.payment.findFirst({
      where: { studentId, referenceMonth: monthStart, payerName: charge.payerName },
    });
    if (!existing) {
      const dueDate = dueDateFor(monthStart, dueDay);
      await prisma.payment.create({
        data: {
          studentId,
          referenceMonth: monthStart,
          amount: charge.amount,
          dueDate,
          payerName: charge.payerName,
          status: dueDate < now ? "LATE" : "PENDING",
          bankAccountOverride: charge.bankAccount,
        },
      });
      created++;
    }
    cursor.setMonth(cursor.getMonth() + 1);
  }

  return created;
}

// Re-derives amount/dueDate/bankAccountOverride on every already-
// materialized Payment row this charge still owns, for whatever edit
// just happened (a new amount, a moved dueDay, a different bank
// account...). materializeStudentCharge only ever fills in a month that
// has no row yet, so without this an edit only ever shows up on a month
// that hasn't been generated yet. Skips a PAID row (real, settled
// history) and any row an admin has explicitly hand-edited from the
// Cobranças table (manualOverride) — both are deliberate exceptions to
// "the charge definition is the source of truth", same ones
// materializeStudentCharge/createMissingPaymentsForMonth already
// respect. Returns how many rows were actually changed.
export async function resyncStudentChargePayments(
  studentId: string,
  charge: StudentChargeLike
): Promise<number> {
  const chargeMonth = new Date(charge.date.getFullYear(), charge.date.getMonth(), 1);
  const referenceMonth =
    charge.frequency === "ONE_TIME"
      ? { equals: chargeMonth }
      : {
          gte: chargeMonth,
          ...(charge.endDate
            ? { lte: new Date(charge.endDate.getFullYear(), charge.endDate.getMonth(), 1) }
            : {}),
        };

  const rows = await prisma.payment.findMany({
    where: {
      studentId,
      payerName: charge.payerName,
      status: { not: "PAID" },
      manualOverride: false,
      referenceMonth,
    },
  });

  let updated = 0;
  for (const row of rows) {
    const amount = charge.amount;
    const dueDate =
      charge.frequency === "ONE_TIME" ? charge.date : dueDateFor(row.referenceMonth, charge.dueDay ?? 10);

    if (
      Number(row.amount) === amount &&
      row.dueDate.getTime() === dueDate.getTime() &&
      row.bankAccountOverride === charge.bankAccount
    ) {
      continue;
    }

    await prisma.payment.update({
      where: { id: row.id },
      data: { amount, dueDate, bankAccountOverride: charge.bankAccount },
    });
    updated++;
  }

  return updated;
}

// Sums every active charge slot's amount for a given month, across every
// student — the StudentCharge-era "Receita prevista" figure (see
// getFinancialSummary/getPartnerSplitForMonth), replacing the old flat
// sum of ACTIVE students' current monthlyValue/thirdPartyAmount/group
// members' monthlyValue. Not filtered by StudentProfile.status — same
// reasoning as createMissingPaymentsForMonth: a charge's own date range
// is now the sole authority on whether it still counts as expected
// revenue for the month.
export async function getTotalChargeRevenueForMonth(referenceMonth: Date): Promise<number> {
  const monthStart = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth(), 1);
  const [charges, overrides] = await Promise.all([
    prisma.studentCharge.findMany({ orderBy: { createdAt: "desc" } }),
    getManualOverrideAmounts({ referenceMonth: monthStart }),
  ]);

  const byStudent = new Map<string, typeof charges>();
  for (const c of charges) {
    const bucket = byStudent.get(c.studentId);
    if (bucket) bucket.push(c);
    else byStudent.set(c.studentId, [c]);
  }

  let total = 0;
  for (const [studentId, list] of byStudent) {
    const slots = applyManualOverrides(
      studentId,
      getChargeSlotsForMonth(list.map(toChargeLike), monthStart),
      overrides
    );
    total += slots.reduce((sum, s) => sum + s.amount, 0);
  }
  return total;
}

// Creates any still-missing Payment row for the given month across every
// student with an active charge that month — the StudentCharge-era
// replacement for the old cadastro-driven createMissingPaymentsForMonth
// (see billing.ts's history). Runs as the daily cron
// (/api/cron/mark-late-payments) and the manual "Gerar cobranças" action.
// Deliberately not filtered by StudentProfile.status — a charge's own
// date/endDate is now the sole authority on whether it's still billable;
// a paused/canceled student whose charge was never "encerrada" keeps
// generating, same as any other open charge, so stopping it is now an
// explicit action (see endStudentCharge/deleteStudentCharge) rather than
// something that happens implicitly from a status change. A slot already
// overdue at creation time is marked LATE immediately rather than a fresh
// Pendente, matching every other generation path in this system. Returns
// how many rows were created.
export async function createMissingPaymentsForMonth(referenceMonth: Date) {
  const monthStart = new Date(referenceMonth.getFullYear(), referenceMonth.getMonth(), 1);
  const now = brazilToday();

  const charges = await prisma.studentCharge.findMany({
    orderBy: { createdAt: "desc" },
    include: { student: { select: { userId: true } } },
  });

  const byStudent = new Map<string, typeof charges>();
  for (const c of charges) {
    const bucket = byStudent.get(c.studentId);
    if (bucket) bucket.push(c);
    else byStudent.set(c.studentId, [c]);
  }

  let created = 0;
  for (const [studentId, list] of byStudent) {
    const slots = getChargeSlotsForMonth(list.map(toChargeLike), monthStart);
    for (const slot of slots) {
      const existing = await prisma.payment.findFirst({
        where: { studentId, referenceMonth: monthStart, payerName: slot.payerName },
      });
      if (existing) continue;

      const dueDate = dueDateFor(monthStart, slot.dueDay);
      const status: PaymentStatus = dueDate < now ? "LATE" : "PENDING";

      await prisma.payment.create({
        data: {
          studentId,
          referenceMonth: monthStart,
          amount: slot.amount,
          dueDate,
          payerName: slot.payerName,
          status,
        },
      });
      created++;

      // Only notify the student themselves — a third-party payer has no
      // portal account to notify.
      if (!slot.payerName) {
        await prisma.notification.create({
          data: {
            userId: list[0].student.userId,
            type: "PAYMENT_DUE",
            title: "Pagamento do mês disponível",
            message: "Sua mensalidade deste mês já está disponível para pagamento.",
          },
        });
      }
    }
  }

  return created;
}

// The one-student counterpart to createMissingPaymentsForMonth above — for
// when an admin needs to backfill just this student's missing rows right
// now (e.g. after deleting one stale Payment to pick up a freshly-edited
// charge) instead of regenerating every student for one month at a time
// from the Receita page. Walks every
// charge this student has through `through`, via the exact same
// materializeStudentCharge each charge's own create/edit already calls —
// so it's just as safe to call repeatedly, never duplicating or touching
// an existing row. Returns how many rows were created.
export async function createMissingPaymentsForStudent(studentId: string, through: Date) {
  const charges = await prisma.studentCharge.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
  });

  let created = 0;
  for (const charge of charges) {
    created += await materializeStudentCharge(studentId, toChargeLike(charge), through);
  }
  return created;
}

// Snapshot shape stored in StudentProfile.pausedCharges — everything
// resumeStudentBilling needs to recreate a charge verbatim, minus date/
// endDate (those get set fresh at whichever point billing actually
// restarts).
type PausedChargeSnapshot = {
  payerName: string | null;
  description: string | null;
  amount: number;
  dueDay: number | null;
  bankAccount: BankAccount;
  category: ChargeCategory | null;
};

// Shared by pauseStudentBillingNow and cancelStudentBillingNow — stops
// every currently-open RECURRING charge right away (endDate'd to the last
// month still owed: effectiveDate's month if billCurrentMonth, otherwise
// the month before) and deletes every not-yet-paid Payment row from that
// point on (any future month, not just this one — e.g. generated ahead of
// time), so nothing bills going forward either way; a PAID row is real
// history and is never touched, same principle as everywhere else Payment
// rows get cleaned up in this app. effectiveDate defaults to today, but a
// student marked PAUSED/CANCELED late (they actually stopped weeks ago)
// can backdate it — the cutoff then lands in the past, so any already-
// generated-but-unpaid Payment row for the months since also gets cleaned
// up, not just future ones. A charge that's already scheduled to end
// before the cutoff is left alone — nothing to do. ONE_TIME charges are
// never touched (a one-off fee isn't part of the ongoing mensalidade
// either of these stop). Returns each stopped charge's own details,
// verbatim minus date/endDate, for the caller to snapshot (or not).
async function stopStudentBillingCharges(
  studentId: string,
  billCurrentMonth: boolean,
  effectiveDate: Date = brazilToday()
): Promise<PausedChargeSnapshot[]> {
  const thisMonthStart = new Date(effectiveDate.getFullYear(), effectiveDate.getMonth(), 1);
  // First month with no billing at all, going forward with no end in sight.
  const gapStartMonth = billCurrentMonth
    ? new Date(thisMonthStart.getFullYear(), thisMonthStart.getMonth() + 1, 1)
    : thisMonthStart;
  // The last day of the last month still owed.
  const oldChargeEndDate = new Date(gapStartMonth.getFullYear(), gapStartMonth.getMonth(), 0);

  const charges = await prisma.studentCharge.findMany({
    where: { studentId, frequency: "RECURRING" },
  });

  const stopped: PausedChargeSnapshot[] = [];
  for (const c of charges) {
    // Already scheduled to end before the cutoff even arrives — nothing to do.
    const dueDay = c.dueDay ?? 10;
    if (c.endDate && c.endDate < dueDateFor(gapStartMonth, dueDay)) continue;

    await prisma.studentCharge.update({
      where: { id: c.id },
      data: { endDate: oldChargeEndDate },
    });

    stopped.push({
      payerName: c.payerName,
      description: c.description,
      amount: Number(c.amount),
      dueDay: c.dueDay,
      bankAccount: c.bankAccount,
      category: c.category,
    });

    await prisma.payment.deleteMany({
      where: {
        studentId,
        payerName: c.payerName,
        status: { not: "PAID" },
        referenceMonth: { gte: gapStartMonth },
      },
    });
  }

  return stopped;
}

// Called from updateStudentStatus the moment a student is set to PAUSED —
// stops billing (see stopStudentBillingCharges) and snapshots what was
// stopped onto StudentProfile.pausedCharges so resumeStudentBilling can
// recreate it later. Deliberately doesn't know or guess a resume date —
// billing only ever comes back when an admin actually sets the student
// back to ACTIVE, not on any date set here.
export async function pauseStudentBillingNow(
  studentId: string,
  billCurrentMonth: boolean,
  effectiveDate?: Date
) {
  const stopped = await stopStudentBillingCharges(studentId, billCurrentMonth, effectiveDate);

  await prisma.studentProfile.update({
    where: { id: studentId },
    data: { pausedCharges: stopped as unknown as Prisma.InputJsonValue },
  });

  return stopped.length;
}

// Called from updateStudentStatus the moment a student is set to
// CANCELED — stops billing the exact same way pausing does (see
// stopStudentBillingCharges), but takes no snapshot: a cancellation is a
// hard stop, not a freeze. If this student is ever re-enrolled later,
// nothing auto-restores — the teacher/price/schedule all have to be set
// up fresh, same as any other brand-new cadastro. Also clears any
// pausedCharges a still-open earlier pause had left behind, so a
// paused-then-canceled student can never resume into a charge from before
// the cancellation either.
export async function cancelStudentBillingNow(
  studentId: string,
  billCurrentMonth: boolean,
  effectiveDate?: Date
) {
  const stopped = await stopStudentBillingCharges(studentId, billCurrentMonth, effectiveDate);

  await prisma.studentProfile.update({
    where: { id: studentId },
    data: { pausedCharges: [] },
  });

  return stopped.length;
}

// Called from updateStudentStatus the moment a PAUSED student is set back
// to ACTIVE — recreates every charge pauseStudentBillingNow stopped, same
// price/account/everything, starting this month (whenever "this month"
// actually turns out to be — there's no date carried over from the pause
// itself). A no-op if the student wasn't paused-with-billing-stopped to
// begin with (never paused, already resumed, or paused by a coordinator).
export async function resumeStudentBilling(studentId: string) {
  const student = await prisma.studentProfile.findUniqueOrThrow({ where: { id: studentId } });
  const snapshot = (student.pausedCharges as unknown as PausedChargeSnapshot[]) ?? [];
  if (snapshot.length === 0) return 0;

  const now = brazilToday();
  const resumeDate = new Date(now.getFullYear(), now.getMonth(), 1);

  for (const c of snapshot) {
    await prisma.studentCharge.create({
      data: {
        studentId,
        payerName: c.payerName,
        description: c.description,
        amount: c.amount,
        frequency: "RECURRING",
        date: resumeDate,
        dueDay: c.dueDay,
        endDate: null,
        bankAccount: c.bankAccount,
        category: c.category,
      },
    });
  }

  await prisma.studentProfile.update({
    where: { id: studentId },
    data: { pausedCharges: [] },
  });

  return snapshot.length;
}
