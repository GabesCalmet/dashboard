import { prisma } from "@/lib/prisma";

export async function listAllUsers() {
  // Afiliados are excluded — they have no Supabase Auth identity (see
  // createAffiliate), so the toggle/reset-password/delete actions this
  // page's rows assume would fail for them. Managed from Afiliados instead.
  return prisma.user.findMany({ where: { role: { not: "AFFILIATE" } }, orderBy: { createdAt: "desc" } });
}
