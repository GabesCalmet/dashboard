import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ExpensesTable } from "@/components/financial/expenses-table";
import { getDueSoonExpenses } from "@/server/queries/expenses";

export default async function AdminGastosDueSoonPage() {
  const expenses = await getDueSoonExpenses();

  return (
    <div>
      <Link
        href="/admin/financial/gastos"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Voltar para Gastos
      </Link>

      <PageHeader
        title="Contas a pagar"
        description="Gastos ainda não pagos com vencimento nos próximos 5 dias."
      />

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
          daysUntilDue: e.daysUntilDue,
        }))}
      />
    </div>
  );
}
