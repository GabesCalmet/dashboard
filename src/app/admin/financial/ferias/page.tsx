import Link from "next/link";
import { ArrowLeft } from "lucide-react";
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
import { MonthNav } from "@/components/financial/month-nav";
import { FeriasPayoutCell } from "@/components/financial/ferias-payout-cell";
import { getTeacherFeriasForYear } from "@/server/queries/teachers";
import { getFeriasPayoutEntriesByTeacher } from "@/server/queries/payouts";
import { parseMonthParam, monthParam } from "@/lib/month-param";
import { formatCurrency } from "@/lib/labels";

export default async function AdminFeriasPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { month: monthParamValue } = await searchParams;
  const { year, month } = parseMonthParam(monthParamValue);
  const [{ teachers, totals }, payoutsByTeacher] = await Promise.all([
    getTeacherFeriasForYear(year, month),
    getFeriasPayoutEntriesByTeacher(year),
  ]);
  const monthQuery = monthParam(year, month);
  const totalPaid = [...payoutsByTeacher.values()]
    .flat()
    .reduce((sum, p) => sum + Number(p.amount), 0);

  return (
    <div>
      <Link
        href="/admin/financial"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Voltar para Financeiro
      </Link>

      <PageHeader
        title="Férias (provisão)"
        description="8,3% do que cada professor acumula, mês a mês — para horista, sobre o valor realizado (aulas de fato dadas); para mensal fixo, sobre o valor mensal (independente de aula dada ou não). Assignments pagos por porcentagem não entram nessa conta. Dezembro e Janeiro mostram a provisão anual dividida em duas parcelas iguais (50% cada)."
      />

      <div className="mb-4">
        <MonthNav basePath="/admin/financial/ferias" year={year} month={month} />
      </div>

      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader className="bg-secondary">
            <TableRow className="hover:bg-secondary">
              <TableHead className="text-base font-bold text-secondary-foreground">Professor</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Mensal</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Anual</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Dezembro</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Janeiro</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Pago</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {teachers.map((t) => (
              <TableRow key={t.teacherId}>
                <TableCell className="p-0">
                  <Link
                    href={`/admin/financial/ferias/${t.teacherId}?month=${monthQuery}`}
                    className="block px-3 py-2.5 hover:underline"
                  >
                    {t.teacherName}
                  </Link>
                </TableCell>
                <TableCell>{formatCurrency(t.monthlyProvision)}</TableCell>
                <TableCell>{formatCurrency(t.annualProvision)}</TableCell>
                <TableCell>{formatCurrency(t.annualProvision * 0.5)}</TableCell>
                <TableCell>{formatCurrency(t.annualProvision * 0.5)}</TableCell>
                <TableCell>
                  <FeriasPayoutCell
                    teacherId={t.teacherId}
                    year={year}
                    previsto={t.annualProvision}
                    entries={(payoutsByTeacher.get(t.teacherId) ?? []).map((p) => ({
                      id: p.id,
                      amount: Number(p.amount),
                      paidAt: p.paidAt,
                      bankAccount: p.bankAccount,
                      notes: p.notes,
                    }))}
                  />
                </TableCell>
              </TableRow>
            ))}
            {teachers.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  Nenhum professor ativo.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
          {teachers.length > 0 && (
            <TableFooter className="bg-secondary">
              <TableRow className="hover:bg-secondary">
                <TableCell className="text-base font-bold text-secondary-foreground">Total</TableCell>
                <TableCell className="text-base font-bold text-secondary-foreground">
                  {formatCurrency(totals.monthly)}
                </TableCell>
                <TableCell className="text-base font-bold text-secondary-foreground">
                  {formatCurrency(totals.annual)}
                </TableCell>
                <TableCell className="text-base font-bold text-secondary-foreground">
                  {formatCurrency(totals.annual * 0.5)}
                </TableCell>
                <TableCell className="text-base font-bold text-secondary-foreground">
                  {formatCurrency(totals.annual * 0.5)}
                </TableCell>
                <TableCell className="text-base font-bold text-secondary-foreground">
                  {formatCurrency(totalPaid)}
                </TableCell>
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>
    </div>
  );
}
