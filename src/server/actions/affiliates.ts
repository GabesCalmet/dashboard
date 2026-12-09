"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  provisionUsernameAccount,
  setUsernameAccountUsername,
  hardDeleteUserAccount,
} from "@/server/accounts";
import { recordAudit } from "@/server/audit";
import { affiliateFormSchema } from "@/lib/validation/affiliate";
import { toggleUserActive } from "@/server/actions/users";
import type { ActionState } from "@/server/actions/students";

export async function createAffiliate(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const actor = await requireRole("ADMIN");
  const raw = Object.fromEntries(formData.entries());
  const parsed = affiliateFormSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const data = parsed.data;

  try {
    const { user } = await provisionUsernameAccount({
      name: data.name,
      username: data.username,
      password: data.password,
      role: "AFFILIATE",
      email: data.email || undefined,
      phone: data.phone,
    });

    const affiliate = await prisma.affiliateProfile.create({
      data: {
        userId: user.id,
        commissionPercent: data.commissionPercent,
        pixKey: data.pixKey || null,
        notes: data.notes,
      },
    });

    await recordAudit({
      entityType: "AffiliateProfile",
      entityId: affiliate.id,
      action: "CREATE",
      actor,
      changes: { name: data.name, username: data.username },
    });

    revalidatePath("/admin/affiliates");
    return { success: "Afiliado cadastrado com sucesso." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Erro ao cadastrar afiliado." };
  }
}

export async function updateAffiliate(
  affiliateId: string,
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const actor = await requireRole("ADMIN");
  const raw = Object.fromEntries(formData.entries());
  const parsed = affiliateFormSchema.omit({ password: true }).safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const data = parsed.data;

  const affiliate = await prisma.affiliateProfile.findUniqueOrThrow({
    where: { id: affiliateId },
    include: { user: true },
  });

  // Same ordering as updateTeacher: the login rename happens first, before
  // anything else changes, so a taken username fails clean with nothing
  // else touched yet.
  if (data.username !== affiliate.user.username) {
    try {
      await setUsernameAccountUsername(affiliate.userId, data.username);
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Erro ao alterar nome de usuário." };
    }
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: affiliate.userId },
      data: { name: data.name, phone: data.phone, email: data.email || null },
    }),
    prisma.affiliateProfile.update({
      where: { id: affiliateId },
      data: {
        commissionPercent: data.commissionPercent,
        pixKey: data.pixKey || null,
        notes: data.notes,
      },
    }),
  ]);

  await recordAudit({
    entityType: "AffiliateProfile",
    entityId: affiliateId,
    action: "UPDATE",
    actor,
  });

  revalidatePath("/admin/affiliates");
  revalidatePath(`/admin/affiliates/${affiliateId}`);
  return { success: "Afiliado atualizado." };
}

// Admin-only, reversible, never touches referredStudents — the opposite of
// deleteAffiliate below, which only ever runs when there's nothing linked.
export async function toggleAffiliateActive(affiliateId: string, active: boolean) {
  const actor = await requireRole("ADMIN");
  const affiliate = await prisma.affiliateProfile.findUniqueOrThrow({ where: { id: affiliateId } });

  await toggleUserActive(affiliate.userId, active);

  await recordAudit({
    entityType: "AffiliateProfile",
    entityId: affiliateId,
    action: "STATUS_CHANGE",
    actor,
    changes: { active },
  });

  revalidatePath("/admin/affiliates");
  revalidatePath(`/admin/affiliates/${affiliateId}`);
}

// Permanently erases the afiliado's cadastro and login — only allowed while
// no student has ever been linked to it (referredByAffiliateId), since
// that link isn't a cascade-on-delete relation: an afiliado with any
// referred students (even old/canceled ones) must be deactivated instead,
// same as deleteUserAccount already treats this role as "deactivate, not
// hard-delete" elsewhere in the app.
export async function deleteAffiliate(affiliateId: string) {
  const actor = await requireRole("ADMIN");
  const affiliate = await prisma.affiliateProfile.findUniqueOrThrow({
    where: { id: affiliateId },
    include: { _count: { select: { referredStudents: true } } },
  });

  if (affiliate._count.referredStudents > 0) {
    throw new Error(
      "Este afiliado já tem alunos indicados — não é possível excluir. Desative o cadastro em vez disso."
    );
  }

  await recordAudit({
    entityType: "AffiliateProfile",
    entityId: affiliateId,
    action: "DELETE",
    actor,
  });

  await hardDeleteUserAccount(affiliate.userId);
  revalidatePath("/admin/affiliates");
}
