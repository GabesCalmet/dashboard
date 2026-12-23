"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Card, CardContent } from "@/components/ui/card";
import { addPartnerBonusPayout } from "@/server/actions/payouts";
import { PayoutEntry, type PayoutEntryData } from "@/components/financial/payout-entry";
import { PayoutAddFields } from "@/components/financial/payout-add-fields";
import { formatCurrency } from "@/lib/labels";
import { toBrazilDateString } from "@/lib/timezone";
import type { BankAccount } from "@prisma/client";

function todayInputValue() {
  return toBrazilDateString(new Date());
}

// A partner's own annual bonus box, in the Gastos page's "Gastos anuais"
// section next to Férias — same "each payment is its own editable chip, a
// '+' to log another, a Total that sums them" shape as every other payout
// cell, just with no previsto/accrual figure behind it (this bonus doesn't
// derive from anything — see the PayoutKind schema comment) and no
// "remaining" to default a new amount to.
export function PartnerBonusCard({
  label,
  kind,
  year,
  defaultBankAccount,
  entries,
}: {
  label: string;
  kind: "PARTNER_BONUS_JOE" | "PARTNER_BONUS_GABRIEL";
  year: number;
  defaultBankAccount: BankAccount;
  entries: PayoutEntryData[];
}) {
  const total = entries.reduce((sum, e) => sum + e.amount, 0);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayInputValue);
  const [bankAccount, setBankAccount] = useState<BankAccount>(defaultBankAccount);
  const [notes, setNotes] = useState("");
  const [isPending, startTransition] = useTransition();

  function submit() {
    const value = Number(amount);
    const paidAt = new Date(date);
    startTransition(async () => {
      try {
        await addPartnerBonusPayout(kind, year, value, paidAt, bankAccount, notes);
        toast.success("Pagamento registrado.");
        setOpen(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao registrar pagamento.");
      }
    });
  }

  return (
    <Card className="gap-0 py-5">
      <CardContent className="px-5">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1.5 text-2xl font-semibold tracking-tight">{formatCurrency(total)}</p>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {entries.map((e) => (
            <PayoutEntry key={e.id} entry={e} variant="chip" />
          ))}

          <Popover
            open={open}
            onOpenChange={(next) => {
              setOpen(next);
              if (next) {
                setAmount("");
                setDate(todayInputValue());
                setBankAccount(defaultBankAccount);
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
                  idPrefix={`partner-bonus-${kind}`}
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
      </CardContent>
    </Card>
  );
}
