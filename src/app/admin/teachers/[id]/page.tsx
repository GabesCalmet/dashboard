import { notFound } from "next/navigation";
import { TeacherDetailView } from "@/components/teachers/teacher-detail";
import { getTeacherDetail, getTeacherMonthlyTrend, getTeacherPayrollForMonth } from "@/server/queries/teachers";
import { getTeacherPayoutEntries } from "@/server/queries/payouts";
import { brazilToday } from "@/lib/timezone";

export default async function AdminTeacherDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const now = brazilToday();
  const year = now.getFullYear();
  const month = now.getMonth();

  const teacher = await getTeacherDetail(id);
  if (!teacher) notFound();
  const [trend, { rows: payrollRows }, payoutEntries] = await Promise.all([
    getTeacherMonthlyTrend(id),
    getTeacherPayrollForMonth(year, month),
    getTeacherPayoutEntries(id, year, month),
  ]);
  const payroll = payrollRows.find((r) => r.teacherId === id);

  return (
    <TeacherDetailView
      teacher={teacher}
      trend={trend}
      basePath="/admin/teachers"
      studentsBasePath="/admin/students"
      canManage
      payroll={payroll}
      payoutYear={year}
      payoutMonth={month}
      payoutEntries={payoutEntries.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        paidAt: p.paidAt,
        bankAccount: p.bankAccount,
        notes: p.notes,
      }))}
    />
  );
}
