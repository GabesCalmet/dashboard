import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncRecurringLessons } from "@/server/lessons/recurring";

// Recurring lessons are only generated ~12 weeks ahead at a time (created
// or edited). Without this, the window would stop advancing for students
// nobody has edited in a while — which is exactly what was happening: this
// route existed but was never actually scheduled anywhere, and it also
// only had a POST handler, which Vercel Cron (GET-only) can't invoke.
// Runs weekly via Vercel Cron (see vercel.json) — Vercel calls this with
// GET and, when CRON_SECRET is set, an `Authorization: Bearer
// ${CRON_SECRET}` header automatically, same as /api/cron/mark-late-payments.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  if (secret && authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const students = await prisma.studentProfile.findMany({
    where: { status: "ACTIVE", teacherId: { not: null } },
    select: { id: true },
  });

  for (const student of students) {
    await syncRecurringLessons(student.id);
  }

  return NextResponse.json({ ok: true, synced: students.length });
}
