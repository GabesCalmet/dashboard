import { NextRequest, NextResponse } from "next/server";
import { syncAllRecurringLessons } from "@/server/lessons/recurring";

// Recurring lessons are only generated ~12 weeks ahead at a time (created
// or edited). Without this running regularly, the window stops advancing
// for a student nobody happens to be editing. Hosted on Hostinger (no
// Vercel Cron here) — scheduled via hPanel → Advanced → Cron Jobs as a
// weekly Node.js job pointed at scripts/cron-generate-recurring-lessons.js
// (which just calls this route over HTTP). CRON_SECRET only needs to be
// set if you want this endpoint to require that header — leaving it unset
// leaves the route open to anyone who knows the URL, same tradeoff as
// every other /api/cron/* route here.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  if (secret && authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const synced = await syncAllRecurringLessons();

  return NextResponse.json({ ok: true, synced });
}
