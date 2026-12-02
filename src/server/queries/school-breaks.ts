import { prisma } from "@/lib/prisma";

export async function listSchoolBreaks() {
  return prisma.schoolBreak.findMany({ orderBy: { startDate: "desc" } });
}
