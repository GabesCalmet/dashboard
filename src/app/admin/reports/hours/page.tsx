import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { MonthNav } from "@/components/financial/month-nav";
import { requireRole } from "@/lib/auth";
import { getTeacherHoursForMonth } from "@/server/queries/teachers";
import { stripTeacherWord } from "@/lib/teacher-order";
import { parseMonthParam } from "@/lib/month-param";

export default async function AdminTeacherHoursPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  await requireRole("ADMIN");
  const { month: monthParamValue } = await searchParams;
  const { year, month } = parseMonthParam(monthParamValue);
  const rows = await getTeacherHoursForMonth(year, month);
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
    new Date(year, month, 1)
  );
  const totalLessons = rows.reduce((sum, r) => sum + r.lessonsCompleted, 0);
  const totalHours = rows.reduce((sum, r) => sum + r.hoursTaught, 0);

  return (
    <div>
      <PageHeader
        title="Horas lecionadas por professor"
        description="Aulas realizadas (status Completed) no mês, por professor."
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Badge variant="outline" className="capitalize">
          {monthLabel}
        </Badge>
        <MonthNav basePath="/admin/reports/hours" year={year} month={month} />
      </div>

      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Professor</TableHead>
              <TableHead>Aulas realizadas</TableHead>
              <TableHead>Horas lecionadas</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.teacherId}>
                <TableCell className="p-0">
                  <Link
                    href={`/admin/teachers/${r.teacherId}`}
                    className="block px-3 py-2.5 hover:underline"
                  >
                    {stripTeacherWord(r.teacherName)}
                  </Link>
                </TableCell>
                <TableCell>{r.lessonsCompleted}</TableCell>
                <TableCell>{r.hoursTaught.toFixed(1)}h</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="py-10 text-center text-muted-foreground">
                  Nenhuma aula realizada neste mês.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell>Total</TableCell>
              <TableCell>{totalLessons}</TableCell>
              <TableCell>{totalHours.toFixed(1)}h</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}
