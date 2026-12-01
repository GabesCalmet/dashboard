"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { syncAllRecurringLessons } from "@/server/lessons/recurring";

// Manual stand-in for the weekly cron job (see
// /api/cron/generate-recurring-lessons) — lets an admin backfill/advance
// every active student's recurring lessons on demand, instead of waiting
// on that schedule or editing each cadastro one by one.
export async function runRecurringLessonsSyncNow() {
  await requireRole("ADMIN");
  const synced = await syncAllRecurringLessons();
  revalidatePath("/admin/agenda");
  revalidatePath("/admin/students");
  revalidatePath("/coordinator/agenda");
  revalidatePath("/coordinator/students");
  return synced;
}
