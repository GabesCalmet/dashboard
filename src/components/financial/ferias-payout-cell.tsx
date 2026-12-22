"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { addFeriasPayout } from "@/server/actions/payouts";
import { PayoutEntry, type PayoutEntryData } from "@/components/financial/payout-entry";
import { PayoutAddFields } from "@/components/financial/payout-add-fields";
import { formatCurrency } from "@/lib/labels";
import { toBrazilDateString } from "@/lib/timezone";
import type { BankAccount } from "@prisma/client";

function todayInputValue() {
  return toBrazilDateString(new Date());
}

// A "Pago" cell on the Férias overview table — one per installment
// (Dezembro/Janeiro), same shape as TeacherPayoutCell's Realizado cell on
// Pagamento de professores (each payment is its own editable chip, a "+"
// to log another, a Total that sums them), just scoped by year +
// installment instead of year+month. `previsto` is this teacher's own
// half (50%) of their Anual figure for this installment, so a new payment
// defaults to whatever's still owed against it.
export function FeriasPayoutCell({
  teacherId,
  year,
  installmentMonth,
  previsto,
  entries,
}: {
  teacherId: string;
  year: number;
  installmentMonth: number;
  previsto: number;
  entries: PayoutEntryData[];
}) {
  const total = entries.reduce((sum, e) => sum + e.amount, 0);
  const remaining = Math.max(0, previsto - total);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(() => remaining.toFixed(2));
  const [date, setDate] = useState(todayInputValue);
  const [bankAccount, setBankAccount] = useState<BankAccount>("ASAAS");
  const [notes, setNotes] = useState("");
  const [isPending, startTransition] = useTransition();

  function submit() {
    const value = Number(amount);
    const paidAt = new Date(date);
    startTransition(async () => {
      try {
        await addFeriasPayout(teacherId, year, installmentMonth, value, paidAt, bankAccount, notes);
        toast.success("Pagamento registrado.");
        setOpen(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao registrar pagamento.");
      }
    });
  }

  return (
    <div className="min-w-56 space-y-1.5 py-1">
      <p className="text-sm">
        Total: <span className="font-semibold">{formatCurrency(total)}</span>
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        {entries.map((e) => (
          <PayoutEntry key={e.id} entry={e} variant="chip" />
        ))}

        <Popover
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (next) {
              setAmount(remaining.toFixed(2));
              setDate(todayInputValue());
              setBankAccount("ASAAS");
              setNotes("");
            }
          }}
        >
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="icon" className="size-6">
              <Plus className="size-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64">
            <div className="space-y-3">
              <PayoutAddFields
                idPrefix={`ferias-payout-${teacherId}-${installmentMonth}`}
                amount={amount}
                onAmountChange={setAmount}
                date={date}
                onDateChange={setDate}
                bankAccount={bankAccount}
                onBankAccountChange={setBankAccount}
                notes={notes}
                onNotesChange={setNotes}
              />
              <Button type="button" size="sm" className="w-full" disabled={isPending} onClick={submit}>
                {isPending && <Loader2 className="animate-spin" />}
                Adicionar pagamento
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
