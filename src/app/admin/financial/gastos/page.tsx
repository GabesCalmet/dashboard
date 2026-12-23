import Link from "next/link";
import { endOfMonth } from "date-fns";
import { ArrowLeft, Users, Megaphone, Handshake, FlaskConical, MoreHorizontal, PiggyBank } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { ExpensesTable } from "@/components/financial/expenses-table";
import { ExpenseFormDialog } from "@/components/financial/expense-form-dialog";
import { MonthNav } from "@/components/financial/month-nav";
import { PartnerBonusCard } from "@/components/financial/partner-bonus-card";
import { listExpensesForMonth, getExpenseCategoryTotals } from "@/server/queries/expenses";
import { getTeacherPayrollForMonth, getTeacherFeriasForYear } from "@/server/queries/teachers";
import { getPartnerSplitForMonth } from "@/server/queries/financial";
import {
  getPaidTeacherPayrollTotal,
  getPartnerPayoutEntries,
  getPaidFeriasTotal,
  getPartnerBonusPayoutEntries,
} from "@/server/queries/payouts";
import { parseMonthParam, monthParam } from "@/lib/month-param";
import { formatCurrency } from "@/lib/labels";
import type { BankAccount } from "@prisma/client";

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
    joeBonusEntries,
    gabrielBonusEntries,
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
    // Férias is an annual bill, not a monthly one — Acumulado is the
    // accrual-based provision from January through the viewed month (same
    // figure as /admin/financial/ferias's Anual column), Pago is whatever's
    // actually been paid toward it so far this year (capped at the viewed
    // month, same as every other realizado figure here). Registering an
    // actual payment happens teacher by teacher on /admin/financial/ferias
    // itself, not here — these two boxes just link there.
    getTeacherFeriasForYear(year, month),
    getPaidFeriasTotal(year, endOfMonth(new Date(year, month, 1))),
    // Partner bonus is likewise annual, not monthly, and (unlike every
    // other payout kind here) has no previsto/accrual at all — just
    // whatever's been logged, registered right in its own box below
    // rather than on a separate page (there are only ever two partners).
    getPartnerBonusPayoutEntries("PARTNER_BONUS_JOE", year),
    getPartnerBonusPayoutEntries("PARTNER_BONUS_GABRIEL", year),
  ]);

  const total = expenses.reduce((sum, e) => sum + e.effectiveAmount, 0);
  const monthEnd = endOfMonth(new Date(year, month, 1));
  // Capped at the viewed month, same as every other realizado figure on
  // this page — an entry dated later than that simply doesn't count yet.
  const toEntryData = (p: { id: string; amount: unknown; paidAt: Date; bankAccount: BankAccount; notes: string | null }) => ({
    id: p.id,
    amount: Number(p.amount),
    paidAt: p.paidAt,
    bankAccount: p.bankAccount,
    notes: p.notes,
  });
  const joeBonusVisible = joeBonusEntries.filter((p) => p.paidAt <= monthEnd).map(toEntryData);
  const gabrielBonusVisible = gabrielBonusEntries.filter((p) => p.paidAt <= monthEnd).map(toEntryData);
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

      {/* Annual bills live above the month-nav, not under it — they don't
          fall under "this month"'s umbrella at all, so sitting below the
          month switcher (and mixed into Previsão de gastos/Gastos reais,
          both genuinely monthly) would misrepresent them. Férias and
          Bônus de parceiros sit side by side here since neither depends
          on the other. Férias's two boxes just link through to
          /admin/financial/ferias — that's where a payment actually gets
          registered, teacher by teacher. Bônus de parceiros has no
          provision to link out to — there's only ever two partners, so
          its own registration lives right in each box. */}
      <h2 className="mb-3 text-sm font-semibold">Gastos anuais</h2>
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <p className="mb-2 text-sm font-medium text-muted-foreground">Férias (provisão)</p>
          <div className="grid grid-cols-2 gap-4">
            <StatCard
              label="Acumulado"
              value={formatCurrency(ferias.totals.annual)}
              icon={PiggyBank}
              href={`/admin/financial/ferias?month=${monthParam(year, month)}`}
            />
            <StatCard
              label="Pago"
              value={formatCurrency(feriasPaid)}
              icon={PiggyBank}
              href={`/admin/financial/ferias?month=${monthParam(year, month)}`}
              accent
            />
          </div>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-muted-foreground">Bônus de parceiros</p>
          <div className="grid grid-cols-2 gap-4">
            <PartnerBonusCard
              label="Bônus Joe"
              kind="PARTNER_BONUS_JOE"
              year={year}
              defaultBankAccount="JOE"
              entries={joeBonusVisible}
            />
            <PartnerBonusCard
              label="Bônus Gabriel"
              kind="PARTNER_BONUS_GABRIEL"
              year={year}
              defaultBankAccount="GABES"
              entries={gabrielBonusVisible}
            />
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <MonthNav basePath="/admin/financial/gastos" year={year} month={month} />
        <p className="text-sm text-muted-foreground">
          Total do mês: <span className="font-semibold text-foreground">{formatCurrency(total)}</span>
        </p>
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
