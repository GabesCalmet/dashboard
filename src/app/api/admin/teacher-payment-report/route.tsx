import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { getCurrentUser } from "@/lib/auth";
import { brazilToday } from "@/lib/timezone";
import { formatCalendarDate } from "@/lib/labels";
import { getTeacherPayrollDetail } from "@/server/queries/teachers";
import { TeacherPaymentDocument, type TeacherPaymentRow } from "@/server/pdf/teacher-payment-document";

// Draft "Pagamento de professor" PDF — one teacher, one month, split into
// Individual/Grupo/Contrato especial (see teacher-payment-document.tsx for
// why), each student's realized aulas/horas/valor so far this month. Admin/
// coordinator only, same auth pattern as the other financial PDFs.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (user.role !== "ADMIN" && user.role !== "COORDINATOR")) {
    return NextResponse.json({ error: "Acesso negado" }, { status: 403 });
  }

  const teacherId = request.nextUrl.searchParams.get("teacherId");
  if (!teacherId) return NextResponse.json({ error: "teacherId obrigatório" }, { status: 400 });

  const now = new Date();
  const yearParam = request.nextUrl.searchParams.get("year");
  const monthParam = request.nextUrl.searchParams.get("month");
  const year = yearParam ? Number(yearParam) : now.getFullYear();
  const month = monthParam ? Number(monthParam) : now.getMonth();
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 0 || month > 11) {
    return NextResponse.json({ error: "Mês inválido" }, { status: 400 });
  }

  const detail = await getTeacherPayrollDetail(teacherId, year, month);
  if (!detail) return NextResponse.json({ error: "Professor não encontrado" }, { status: 404 });

  const toRow = (s: (typeof detail.students)[number]): TeacherPaymentRow => ({
    studentName: s.studentName,
    classes: s.realizedCount,
    hours: s.realizedHours,
    amount: s.realizado,
  });

  const special = detail.students.filter((s) => s.mode === "PERCENTAGE").map(toRow);
  const group = detail.students.filter((s) => s.mode !== "PERCENTAGE" && s.isGroup).map(toRow);
  const individual = detail.students.filter((s) => s.mode !== "PERCENTAGE" && !s.isGroup).map(toRow);

  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
    new Date(year, month, 1)
  );
  const generatedAt = formatCalendarDate(brazilToday());

  const pdfBuffer = await renderToBuffer(
    <TeacherPaymentDocument
      teacherName={detail.teacherName}
      monthLabel={monthLabel}
      generatedAt={generatedAt}
      individual={individual}
      group={group}
      special={special}
    />
  );

  const filename = `pagamento-${detail.teacherName.replace(/\s+/g, "-").toLowerCase()}-${year}-${String(month + 1).padStart(2, "0")}.pdf`;

  return new NextResponse(new Uint8Array(pdfBuffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
    },
  });
}
