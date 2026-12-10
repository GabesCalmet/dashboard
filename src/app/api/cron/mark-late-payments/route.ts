import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { brazilToday } from "@/lib/timezone";
import { createMissingPaymentsForMonth } from "@/server/student-charges";
import { applyDueScheduledStatusChanges } from "@/server/actions/students";

// Meant to run daily. Hosted on Hostinger (no Vercel Cron here) —
// scheduled via hPanel → Advanced → Cron Jobs as a daily Node.js job
// pointed at nodejs/cron-mark-late-payments.js (which just calls this
// route over HTTP). This used to be wired up via vercel.json's Vercel
// Cron, which no longer applies now that the app isn't deployed there.
//
// Three sweeps:
// 0. Applies any scheduled pause/cancellation whose date has arrived —
//    before the other two, so a student pausing or canceling today
//    doesn't needlessly get this month's cobrança generated just to have
//    it deleted again a moment later (pauseStudentBillingNow/
//    cancelStudentBillingNow would still correctly clean it up either
//    way, this just avoids the redundant round-trip).
// 1. Auto-generates this month's cobrança for any student with an active
//    StudentCharge that doesn't have one yet — the same "Gerar cobranças"
//    logic an admin runs by hand. Without this, a month nobody clicked
//    "Gerar cobranças" for has no real Payment row at all, so it stayed
//    invisible to the "Pagamentos atrasados" dashboard box and the
//    Atrasados page even once overdue — only the student's own Financeiro
//    tab showed it, as a live, never-persisted placeholder.
// 2. A cobrança's status is only ever set once, at creation — nothing else
//    flips an already-created "Pendente"/"Cobrado" row to "Atrasado" once
//    its due date passes. This sweeps every real PENDING or INVOICED
//    payment whose due date has passed and marks it LATE, so cobranças
//    generated ahead of time (or already invoiced) don't stay stuck
//    there forever.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  if (secret && authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const statusChangesApplied = await applyDueScheduledStatusChanges();

  const generated = await createMissingPaymentsForMonth(brazilToday());

  const { count: markedLate } = await prisma.payment.updateMany({
    where: { status: { in: ["PENDING", "INVOICED"] }, dueDate: { lt: brazilToday() } },
    data: { status: "LATE" },
  });

  if (statusChangesApplied > 0 || generated > 0 || markedLate > 0) {
    revalidatePath("/admin/financial");
    revalidatePath("/admin/financial/receita");
    revalidatePath("/admin/students/[id]", "page");
    revalidatePath("/coordinator/students/[id]", "page");
  }

  return NextResponse.json({ ok: true, statusChangesApplied, generated, markedLate });
}
