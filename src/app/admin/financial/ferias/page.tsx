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
import { YearNav } from "@/components/financial/year-nav";
import { FeriasPayoutCell } from "@/components/financial/ferias-payout-cell";
import { getTeacherFeriasForYear } from "@/server/queries/teachers";
import { getFeriasPayoutEntriesByTeacher } from "@/server/queries/payouts";
import { parseMonthParam, monthParam } from "@/lib/month-param";
import { brazilToday } from "@/lib/timezone";
import { formatCurrency } from "@/lib/labels";

export default async function AdminFeriasPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { month: monthParamValue } = await searchParams;
  // This page is year-scoped, not month-scoped (see YearNav) — but every
  // link into it still passes ?month= for backward compatibility, so the
  // month itself is parsed and then thrown away; only the year survives.
  const { year } = parseMonthParam(monthParamValue);
  const [{ teachers, totals }, payoutsByTeacher] = await Promise.all([
    // Always the full calendar year (through December), not "through
    // whatever month was in the URL" — a month that hasn't happened yet
    // simply contributes nothing (see getTeacherFeriasForYear), so this
    // gives the true year total for a finished year and the same
    // accrued-so-far figure as before for the current, still-in-progress
    // one.
    getTeacherFeriasForYear(year, 11),
    getFeriasPayoutEntriesByTeacher(year),
  ]);
  // The per-teacher breakdown page is genuinely monthly (which students'
  // classes fed that month's provision) — linking into it from this
  // year-level table defaults to the current month for the current year,
  // or December for a past one, rather than carrying a month that no
  // longer has a home here.
  const now = brazilToday();
  const linkMonth = year === now.getFullYear() ? now.getMonth() : 11;
  const monthQuery = monthParam(year, linkMonth);
  const allPayouts = [...payoutsByTeacher.values()].flat();
  const totalPaidDezembro = allPayouts
    .filter((p) => p.month === 11)
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const totalPaidJaneiro = allPayouts
    .filter((p) => p.month === 0)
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
        description="8,3% do que cada professor acumula ao longo do ano — para horista, sobre o valor realizado (aulas de fato dadas); para mensal fixo, sobre o valor mensal (independente de aula dada ou não). Assignments pagos por porcentagem não entram nessa conta. Dezembro e Janeiro mostram a provisão anual dividida em duas parcelas iguais (50% cada)."
      />

      <div className="mb-4">
        <YearNav basePath="/admin/financial/ferias" year={year} />
      </div>

      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader className="bg-secondary">
            <TableRow className="hover:bg-secondary">
              <TableHead className="text-base font-bold text-secondary-foreground">Professor</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Anual</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Dezembro</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Pago</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Janeiro</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Pago</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {teachers.map((t) => {
              const entries = payoutsByTeacher.get(t.teacherId) ?? [];
              const toEntryData = (p: (typeof entries)[number]) => ({
                id: p.id,
                amount: Number(p.amount),
                paidAt: p.paidAt,
                bankAccount: p.bankAccount,
                notes: p.notes,
              });
              const installment = t.annualProvision * 0.5;
              return (
                <TableRow key={t.teacherId}>
                  <TableCell className="p-0">
                    <Link
                      href={`/admin/financial/ferias/${t.teacherId}?month=${monthQuery}`}
                      className="block px-3 py-2.5 hover:underline"
                    >
                      {t.teacherName}
                    </Link>
                  </TableCell>
                  <TableCell>{formatCurrency(t.annualProvision)}</TableCell>
                  <TableCell>{formatCurrency(installment)}</TableCell>
                  <TableCell>
                    <FeriasPayoutCell
                      teacherId={t.teacherId}
                      year={year}
                      installmentMonth={11}
                      previsto={installment}
                      entries={entries.filter((p) => p.month === 11).map(toEntryData)}
                    />
                  </TableCell>
                  <TableCell>{formatCurrency(installment)}</TableCell>
                  <TableCell>
                    <FeriasPayoutCell
                      teacherId={t.teacherId}
                      year={year}
                      installmentMonth={0}
                      previsto={installment}
                      entries={entries.filter((p) => p.month === 0).map(toEntryData)}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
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
                  {formatCurrency(totals.annual)}
                </TableCell>
                <TableCell className="text-base font-bold text-secondary-foreground">
                  {formatCurrency(totals.annual * 0.5)}
                </TableCell>
                <TableCell className="text-base font-bold text-secondary-foreground">
                  {formatCurrency(totalPaidDezembro)}
                </TableCell>
                <TableCell className="text-base font-bold text-secondary-foreground">
                  {formatCurrency(totals.annual * 0.5)}
                </TableCell>
                <TableCell className="text-base font-bold text-secondary-foreground">
                  {formatCurrency(totalPaidJaneiro)}
                </TableCell>
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>
    </div>
  );
}
