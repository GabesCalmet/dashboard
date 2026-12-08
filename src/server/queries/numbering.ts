import { prisma } from "@/lib/prisma";
import { nextStudentNumber } from "@/lib/student-number";

// Alunos and afiliados share one running cadastro-number sequence (the
// "número do aluno" suffix convention, e.g. "VIP-158") — so the suggested
// next number for either kind of cadastro must look at every name in use
// across BOTH tables, not just its own, or the two could hand out the same
// number to a student and an afiliado registered around the same time.
export async function getNextCadastroNumber() {
  const [students, affiliates] = await Promise.all([
    prisma.studentProfile.findMany({
      select: {
        groupName: true,
        user: { select: { name: true } },
        groupMembers: { select: { user: { select: { name: true } } } },
      },
    }),
    prisma.affiliateProfile.findMany({ select: { user: { select: { name: true } } } }),
  ]);

  const names = [
    ...students.flatMap((s) => [s.user.name, s.groupName, ...s.groupMembers.map((m) => m.user.name)]),
    ...affiliates.map((a) => a.user.name),
  ];

  return nextStudentNumber(names) ?? 1;
}
