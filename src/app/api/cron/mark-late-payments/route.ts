import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { brazilToday } from "@/lib/timezone";
import { createMissingPaymentsForMonth } from "@/server/student-charges";

// Meant to run daily. Hosted on Hostinger (no Vercel Cron here) — needs a
// Hostinger/cPanel cron job (or any scheduler that can run `curl`) hitting
// this URL once a day, e.g.:
//   curl -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/mark-late-payments
// This used to be wired up via vercel.json's Vercel Cron, which no longer
// applies now that the app isn't deployed there.
//
// Two sweeps:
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

  const generated = await createMissingPaymentsForMonth(brazilToday());

  const { count: markedLate } = await prisma.payment.updateMany({
    where: { status: { in: ["PENDING", "INVOICED"] }, dueDate: { lt: brazilToday() } },
    data: { status: "LATE" },
  });

  if (generated > 0 || markedLate > 0) {
    revalidatePath("/admin/financial");
    revalidatePath("/admin/financial/receita");
    revalidatePath("/admin/students/[id]", "page");
    revalidatePath("/coordinator/students/[id]", "page");
  }

  return NextResponse.json({ ok: true, generated, markedLate });
}
