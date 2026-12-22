import Link from "next/link";
import { endOfMonth } from "date-fns";
import { ArrowLeft, Users, Megaphone, Handshake, FlaskConical, MoreHorizontal, PiggyBank } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { ExpensesTable } from "@/components/financial/expenses-table";
import { ExpenseFormDialog } from "@/components/financial/expense-form-dialog";
import { MonthNav } from "@/components/financial/month-nav";
import { FeriasPayoutSection } from "@/components/financial/ferias-payout-section";
import { listExpensesForMonth, getExpenseCategoryTotals } from "@/server/queries/expenses";
import { getTeacherPayrollForMonth, getTeacherFeriasForYear } from "@/server/queries/teachers";
import { getPartnerSplitForMonth } from "@/server/queries/financial";
import {
  getPaidTeacherPayrollTotal,
  getPartnerPayoutEntries,
  getPaidFeriasTotal,
  getFeriasPayoutEntries,
} from "@/server/queries/payouts";
import { parseMonthParam, monthParam } from "@/lib/month-param";
import { formatCurrency } from "@/lib/labels";

const categoryIcon = {
  PROFESSORES: Users,
  MARKETING: Megaphone,
  PARCEIROS: Handshake,
  RD: FlaskConical,
  OUTROS: MoreHorizontal,
} as const;

export default async function AdminFinancialGastosPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { month: monthParamValue } = await searchParams;
  const { year, month } = parseMonthParam(monthParamValue);

  const [
    expenses,
    categoryTotals,
    payroll,
    paidTeacherTotal,
    partnerSplit,
    joeEntries,
    gabrielEntries,
    ferias,
    feriasPaid,
    feriasEntries,
  ] = await Promise.all([
    listExpensesForMonth(year, month),
    getExpenseCategoryTotals(year, month),
    getTeacherPayrollForMonth(year, month),
    // Realizado for Professores is what's actually been marked paid this
    // month (see the Payout model) — not the live accrual figure, which
    // stays available as "Previsto" and on the per-teacher breakdown page.
    getPaidTeacherPayrollTotal(year, month),
    getPartnerSplitForMonth(year, month),
    getPartnerPayoutEntries("PARTNER_JOE", year, month),
    getPartnerPayoutEntries("PARTNER_GABRIEL", year, month),
    // Férias is an annual bill, not a monthly one — Previsto is the
    // accrual-based provision from January through the viewed month (same
    // figure as /admin/financial/ferias's Anual column), Atual is whatever's
    // actually been paid toward it so far this year (capped at the viewed
    // month, same as every other realizado figure here).
    getTeacherFeriasForYear(year, month),
    getPaidFeriasTotal(year, endOfMonth(new Date(year, month, 1))),
    getFeriasPayoutEntries(year),
  ]);

  const total = expenses.reduce((sum, e) => sum + e.effectiveAmount, 0);
  const defaultDate = new Date(year, month, 1).toISOString().slice(0, 10);
  const payrollHref = `/admin/financial/gastos/professores?month=${monthParam(year, month)}`;

  // "Professores" isn't a manually-typed expense — it's derived from
  // actual lesson hours × hourly rate (see getTeacherPayrollForMonth), so
  // its box overrides the (always-zero) expense-category total and links
  // to the per-teacher breakdown instead. "Parceiros" is likewise derived
  // — Joe and Gabriel's combined 2/3 share of this month's revenue after
  // teacher pay (see getPartnerSplitForMonth) — but unlike Professores, its
  // detail (registering/editing each partner's payout) now lives right in
  // this table below as its own two rows, not a separate page, so the box
  // itself is no longer a link.
  const boxes = categoryTotals.map((c) => {
    if (c.category === "PROFESSORES") {
      return { ...c, previsto: payroll.totals.previsto, realizado: paidTeacherTotal, href: payrollHref };
    }
    if (c.category === "PARCEIROS") {
      return {
        ...c,
        previsto: partnerSplit.previsto.partnersTotal,
        realizado: partnerSplit.realizado.partnersTotal,
        href: undefined,
      };
    }
    return {
      ...c,
      href: `/admin/financial/gastos/categoria/${c.category.toLowerCase()}?month=${monthParam(year, month)}`,
    };
  });

  const partnerRows = [
    {
      name: "Joe",
      kind: "PARTNER_JOE" as const,
      previsto: partnerSplit.previsto.joe,
      entries: joeEntries.map((e) => ({
        id: e.id,
        amount: Number(e.amount),
        paidAt: e.paidAt,
        bankAccount: e.bankAccount,
        notes: e.notes,
      })),
    },
    {
      name: "Gabriel",
      kind: "PARTNER_GABRIEL" as const,
      previsto: partnerSplit.previsto.gabriel,
      entries: gabrielEntries.map((e) => ({
        id: e.id,
        amount: Number(e.amount),
        paidAt: e.paidAt,
        bankAccount: e.bankAccount,
        notes: e.notes,
      })),
    },
  ];

  return (
    <div>
      <Link
        href="/admin/financial"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Voltar para Financeiro
      </Link>

      <PageHeader
        title="Gastos"
        description="Gastos únicos e recorrentes da escola, por mês."
        actions={<ExpenseFormDialog defaultDate={defaultDate} />}
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <MonthNav basePath="/admin/financial/gastos" year={year} month={month} />
        <p className="text-sm text-muted-foreground">
          Total do mês: <span className="font-semibold text-foreground">{formatCurrency(total)}</span>
        </p>
      </div>

      {/* Annual bills live in their own section, above the monthly ones
          below — they don't fall under "this month"'s umbrella at all, so
          mixing them into Previsão de gastos/Gastos reais (both genuinely
          monthly) would misrepresent them. Férias is the first entry here;
          a future annual bill (e.g. a partner bonus) would get its own
          label + Previsto/Atual boxes + payout section alongside it. */}
      <h2 className="mb-3 text-sm font-semibold">Gastos anuais</h2>
      <p className="mb-2 text-sm font-medium text-muted-foreground">Férias (provisão)</p>
      <div className="mb-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
        <StatCard
          label="Previsto (ano)"
          value={formatCurrency(ferias.totals.annual)}
          icon={PiggyBank}
          href={`/admin/financial/ferias?month=${monthParam(year, month)}`}
        />
        <StatCard
          label="Atual (ano)"
          value={formatCurrency(feriasPaid)}
          icon={PiggyBank}
          href={`/admin/financial/ferias?month=${monthParam(year, month)}`}
          accent
        />
      </div>
      <div className="mb-6">
        <FeriasPayoutSection
          year={year}
          previsto={ferias.totals.annual}
          entries={feriasEntries.map((e) => ({
            id: e.id,
            amount: Number(e.amount),
            paidAt: e.paidAt,
            bankAccount: e.bankAccount,
            notes: e.notes,
          }))}
        />
      </div>

      <h2 className="mb-3 text-sm font-semibold">Previsão de gastos</h2>
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {boxes.map((c) => (
          <StatCard
            key={`previsto-${c.category}`}
            label={c.label}
            value={formatCurrency(c.previsto)}
            icon={categoryIcon[c.category]}
            href={c.href}
          />
        ))}
      </div>

      <h2 className="mb-3 text-sm font-semibold">Gastos reais</h2>
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {boxes.map((c) => (
          <StatCard
            key={`realizado-${c.category}`}
            label={c.label}
            value={formatCurrency(c.realizado)}
            icon={categoryIcon[c.category]}
            href={c.href}
            accent
          />
        ))}
      </div>

      <ExpensesTable
        expenses={expenses.map((e) => ({
          id: e.id,
          description: e.description,
          amount: Number(e.amount),
          frequency: e.frequency,
          category: e.category,
          date: e.date,
          occurrenceDate: e.occurrenceDate,
          dayOfMonth: e.dayOfMonth,
          endDate: e.endDate,
          bankAccount: e.bankAccount,
          notes: e.notes,
          occurrenceStatus: e.occurrenceStatus,
          occurrencePaidAt: e.occurrencePaidAt,
          effectiveAmount: e.effectiveAmount,
          amountOverride: e.amountOverride,
          amountOverrideNote: e.amountOverrideNote,
          effectiveBankAccount: e.effectiveBankAccount,
          bankAccountOverride: e.bankAccountOverride,
        }))}
        partners={partnerRows}
        year={year}
        month={month}
      />
    </div>
  );
}
