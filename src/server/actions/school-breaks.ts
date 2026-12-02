"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/server/audit";
import { schoolBreakFormSchema } from "@/lib/validation/school-break";
import type { ActionState } from "@/server/actions/students";

export async function createSchoolBreak(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const actor = await requireRole("ADMIN");
  const parsed = schoolBreakFormSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const data = parsed.data;

  const schoolBreak = await prisma.schoolBreak.create({
    data: {
      startDate: new Date(data.startDate),
      endDate: new Date(data.endDate),
      label: data.label || null,
    },
  });

  await recordAudit({
    entityType: "SchoolBreak",
    entityId: schoolBreak.id,
    action: "CREATE",
    actor,
    changes: { startDate: data.startDate, endDate: data.endDate },
  });

  revalidatePath("/admin/settings");
  return { success: "Recesso cadastrado. As próximas gerações de aulas já vão pular esse período." };
}

export async function deleteSchoolBreak(id: string) {
  const actor = await requireRole("ADMIN");
  await prisma.schoolBreak.delete({ where: { id } });
  await recordAudit({ entityType: "SchoolBreak", entityId: id, action: "DELETE", actor });
  revalidatePath("/admin/settings");
}
