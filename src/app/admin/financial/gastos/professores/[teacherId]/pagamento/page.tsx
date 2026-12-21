import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { parseMonthParam, monthParam } from "@/lib/month-param";

// Draft "Pagamento de professor" PDF viewer — same "embed inline, download
// if you want it" split as the other financial PDFs (see
// /admin/financial/report), scoped to one teacher/month at a time.
export default async function TeacherPaymentReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ teacherId: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const { teacherId } = await params;
  const { month: monthParamValue } = await searchParams;
  const { year, month } = parseMonthParam(monthParamValue);

  const teacher = await prisma.teacherProfile.findUnique({ where: { id: teacherId }, include: { user: true } });
  if (!teacher) notFound();

  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
    new Date(year, month, 1)
  );
  const pdfUrl = `/api/admin/teacher-payment-report?teacherId=${teacherId}&year=${year}&month=${month}`;
  const filename = `pagamento-${teacher.user.name.replace(/\s+/g, "-").toLowerCase()}-${monthParam(year, month)}.pdf`;

  return (
    <div>
      <Link
        href={`/admin/financial/gastos/professores/${teacherId}?month=${monthParam(year, month)}`}
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Voltar
      </Link>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight capitalize">
            Pagamento — {teacher.user.name} — {monthLabel}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Visualize abaixo ou baixe o PDF.</p>
        </div>
        <Button asChild>
          <a href={pdfUrl} download={filename}>
            <Download className="size-4" /> Baixar PDF
          </a>
        </Button>
      </div>
      <iframe
        src={pdfUrl}
        title={`Pagamento — ${teacher.user.name} — ${monthLabel}`}
        className="h-[80vh] w-full rounded-lg border"
      />
    </div>
  );
}
