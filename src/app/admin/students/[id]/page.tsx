import { notFound } from "next/navigation";
import { StudentDetailView } from "@/components/students/student-detail";
import {
  getStudentDetail,
  listTeachersForSelect,
  listCoursesForSelect,
  listPlansForSelect,
} from "@/server/queries/students";
import { listActiveAffiliatesForSelect } from "@/server/queries/affiliates";
import { getAuditTrail } from "@/server/audit";
import { getStudentPaymentHistory, listStudentCharges } from "@/server/queries/financial";
import { getRescheduleAlertForStudent } from "@/server/queries/alerts";
import { parseMonthParam } from "@/lib/month-param";

export default async function AdminStudentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string; tab?: string }>;
}) {
  const { id } = await params;
  const { month: monthParamValue, tab } = await searchParams;
  const { year, month } = parseMonthParam(monthParamValue);
  const student = await getStudentDetail(id);
  if (!student) notFound();

  const [teachers, courses, plans, affiliates, audit, paymentHistory, charges, rescheduleAlert] =
    await Promise.all([
      listTeachersForSelect(student.teacherHistory),
      listCoursesForSelect(),
      listPlansForSelect(),
      listActiveAffiliatesForSelect(),
      getAuditTrail("StudentProfile", id),
      getStudentPaymentHistory(id),
      listStudentCharges(id),
      getRescheduleAlertForStudent(id),
    ]);

  return (
    <StudentDetailView
      student={student}
      basePath="/admin/students"
      monthNav={{ year, month, selfPath: `/admin/students/${id}` }}
      paymentHistory={paymentHistory}
      charges={charges.map((c) => ({
        id: c.id,
        payerName: c.payerName,
        description: c.description,
        amount: Number(c.amount),
        frequency: c.frequency,
        date: c.date,
        dueDay: c.dueDay,
        endDate: c.endDate,
        decemberAmount: c.decemberAmount != null ? Number(c.decemberAmount) : null,
        januaryAmount: c.januaryAmount != null ? Number(c.januaryAmount) : null,
        bankAccount: c.bankAccount,
        category: c.category,
      }))}
      initialTab={tab}
      rescheduleAlert={rescheduleAlert}
      permissions={{
        canEdit: true,
        canDelete: true,
        canManageLevel: true,
        canPromote: true,
        showFinancial: true,
        showAudit: true,
        canEditLessons: true,
        canEditLessonDetails: true,
      }}
      editOptions={{
        teachers: teachers.map((t) => ({ id: t.id, label: t.user.name })),
        courses: courses.map((c) => ({ id: c.id, label: c.name })),
        plans: plans.map((p) => ({ id: p.id, label: p.name })),
        affiliates,
      }}
      auditEntries={audit}
    />
  );
}
