"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/server/audit";
import { affiliateFormSchema } from "@/lib/validation/affiliate";
import type { ActionState } from "@/server/actions/students";

// Afiliados are contact records only — no portal login, so unlike every
// other role here this never touches Supabase Auth: just a plain
// User+AffiliateProfile row, created/edited/removed straight through
// Prisma, nothing to keep in sync on the auth side.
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
    const affiliate = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: data.name,
          email: data.email || undefined,
          phone: data.phone,
          role: "AFFILIATE",
        },
      });
      return tx.affiliateProfile.create({
        data: {
          userId: user.id,
          commissionPercent: data.commissionPercent,
          pixKey: data.pixKey || null,
          notes: data.notes,
        },
      });
    });

    await recordAudit({
      entityType: "AffiliateProfile",
      entityId: affiliate.id,
      action: "CREATE",
      actor,
      changes: { name: data.name },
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
  const parsed = affiliateFormSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const data = parsed.data;

  const affiliate = await prisma.affiliateProfile.findUniqueOrThrow({ where: { id: affiliateId } });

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
// No Supabase Auth call (unlike toggleUserActive): there's no login to
// ban/unban here, "ativo" just means the partnership is ongoing.
export async function toggleAffiliateActive(affiliateId: string, active: boolean) {
  const actor = await requireRole("ADMIN");
  const affiliate = await prisma.affiliateProfile.findUniqueOrThrow({ where: { id: affiliateId } });

  await prisma.user.update({ where: { id: affiliate.userId }, data: { active } });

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

// Permanently erases the afiliado's cadastro — only allowed while no
// student has ever been linked to it (referredByAffiliateId), since that
// link isn't a cascade-on-delete relation: an afiliado with any referred
// students (even old/canceled ones) must be deactivated instead.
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

  // Cascades the AffiliateProfile row too (onDelete: Cascade on its user
  // relation) — no Supabase identity exists for this role to clean up.
  await prisma.user.delete({ where: { id: affiliate.userId } });
  revalidatePath("/admin/affiliates");
}
