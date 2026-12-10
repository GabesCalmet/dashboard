import { notFound } from "next/navigation";
import { StudentDetailView } from "@/components/students/student-detail";
import {
  getStudentDetail,
  listTeachersForSelect,
  listCoursesForSelect,
  listPlansForSelect,
} from "@/server/queries/students";
import { listActiveAffiliatesForSelect } from "@/server/queries/affiliates";
import { parseMonthParam } from "@/lib/month-param";

export default async function CoordinatorStudentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const { id } = await params;
  const { month: monthParamValue } = await searchParams;
  const { year, month } = parseMonthParam(monthParamValue);
  const student = await getStudentDetail(id);
  if (!student) notFound();

  const [teachers, courses, plans, affiliates] = await Promise.all([
    listTeachersForSelect(student.teacherHistory),
    listCoursesForSelect(),
    listPlansForSelect(),
    listActiveAffiliatesForSelect(),
  ]);

  return (
    <StudentDetailView
      student={student}
      basePath="/coordinator/students"
      monthNav={{ year, month, selfPath: `/coordinator/students/${id}` }}
      permissions={{
        canEdit: true,
        canDelete: false,
        canManageLevel: true,
        canPromote: false,
        showFinancial: false,
        showAudit: false,
      }}
      editOptions={{
        teachers: teachers.map((t) => ({ id: t.id, label: t.user.name })),
        courses: courses.map((c) => ({ id: c.id, label: c.name })),
        plans: plans.map((p) => ({ id: p.id, label: p.name })),
        affiliates,
      }}
    />
  );
}
