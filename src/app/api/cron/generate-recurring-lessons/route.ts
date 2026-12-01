import { NextRequest, NextResponse } from "next/server";
import { syncAllRecurringLessons } from "@/server/lessons/recurring";

// Recurring lessons are only generated ~12 weeks ahead at a time (created
// or edited). Without this running regularly, the window stops advancing
// for a student nobody happens to be editing. Hosted on Hostinger (no
// Vercel Cron here) — set up a Hostinger/cPanel cron job (or any
// scheduler that can run `curl`) to hit this URL weekly, e.g.:
//   curl -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/generate-recurring-lessons
// CRON_SECRET only needs to be set if you want this endpoint to require
// that header — leaving it unset leaves the route open to anyone who
// knows the URL, same tradeoff as every other /api/cron/* route here.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  if (secret && authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const synced = await syncAllRecurringLessons();

  return NextResponse.json({ ok: true, synced });
}
