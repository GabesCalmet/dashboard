"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { addFeriasPayout } from "@/server/actions/payouts";
import { PayoutEntry, type PayoutEntryData } from "@/components/financial/payout-entry";
import { formatCurrency, bankAccountLabel } from "@/lib/labels";
import { toBrazilDateString } from "@/lib/timezone";
import type { BankAccount } from "@prisma/client";

function todayInputValue() {
  return toBrazilDateString(new Date());
}

// The school's annual Férias bill, same "entries + register another"
// pattern as TeacherPayoutSection — just scoped by year alone instead of
// year+month, since this is paid once (or in a couple of installments)
// around year-end, not every month. The sum of these entries is what
// counts as "Atual" on the Gastos page's Férias box and what reduces
// Lucro (ano); the accrual-based Previsto itself is untouched.
export function FeriasPayoutSection({
  year,
  previsto,
  entries,
}: {
  year: number;
  previsto: number;
  entries: PayoutEntryData[];
}) {
  const total = entries.reduce((sum, e) => sum + e.amount, 0);
  const remaining = Math.max(0, previsto - total);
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
        await addFeriasPayout(year, value, paidAt, bankAccount, notes);
        toast.success("Pagamento registrado.");
        setAmount(Math.max(0, remaining - value).toFixed(2));
        setDate(todayInputValue());
        setNotes("");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao registrar pagamento.");
      }
    });
  }

  return (
    <div className="rounded-lg border p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <p className="text-sm font-medium">Pagamentos deste ano</p>
        <span className="text-sm text-muted-foreground">
          Total pago: <span className="font-semibold text-foreground">{formatCurrency(total)}</span> de{" "}
          {formatCurrency(previsto)} previsto
        </span>
      </div>

      {entries.length > 0 && (
        <div className="mb-3 space-y-1.5">
          {entries.map((e) => (
            <PayoutEntry key={e.id} entry={e} variant="row" />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <Label htmlFor={`ferias-payout-amount-${year}`}>Valor pago</Label>
          <Input
            id={`ferias-payout-amount-${year}`}
            type="number"
            step="0.01"
            min="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-36"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`ferias-payout-date-${year}`}>Data do pagamento</Label>
          <DateInput id={`ferias-payout-date-${year}`} value={date} onChange={setDate} className="w-40" />
        </div>
        <div className="space-y-1.5">
          <Label>Conta</Label>
          <Select value={bankAccount} onValueChange={(v) => setBankAccount(v as BankAccount)}>
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(bankAccountLabel).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="button" size="sm" disabled={isPending} onClick={submit}>
          {isPending && <Loader2 className="animate-spin" />}
          <Plus className="size-3.5" /> Registrar pagamento
        </Button>
      </div>
      <div className="mt-2 space-y-1.5">
        <Label htmlFor={`ferias-payout-notes-${year}`}>Observações (opcional)</Label>
        <Textarea
          id={`ferias-payout-notes-${year}`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="max-w-md"
        />
      </div>
    </div>
  );
}
