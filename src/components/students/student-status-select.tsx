"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/date-input";
import { Textarea } from "@/components/ui/textarea";
import { updateStudentStatus, scheduleStudentStatusChange } from "@/server/actions/students";
import { studentStatusLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { toBrazilDateString } from "@/lib/timezone";
import type { StudentStatus } from "@prisma/client";

// Same colors as the old read-only Badge (studentStatusVariant) — Ativo
// green, Pausado yellow, Cancelado red — kept on the trigger itself so the
// selector still reads as a status indicator, not just a plain dropdown.
const statusTriggerClassName: Record<StudentStatus, string> = {
  ACTIVE: "border-transparent bg-success text-success-foreground",
  PAUSED: "border-transparent bg-warning text-warning-foreground",
  CANCELED: "border-transparent bg-destructive text-destructive-foreground",
};

function monthLabelFor(dateStr: string) {
  // "YYYY-MM-DD" parsed as local calendar date, not UTC — new Date("YYYY-MM-DD")
  // would otherwise roll it back a day in Brazil.
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { month: "long" }).format(new Date(y, m - 1, d));
}

const currentMonthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long" }).format(new Date());
const todayStr = toBrazilDateString(new Date());

const copyByTarget = {
  PAUSED: {
    dialogTitle: "Pausar aluno",
    whenLabel: "Quando pausar?",
    confirmNow: "Confirmar pausa",
    confirmLater: "Agendar pausa",
    billingNoteNow:
      "As cobranças ficam paradas até você marcar este aluno como Ativo de novo — a Data de " +
      "contato abaixo é só um lembrete para ligar, não precisa coincidir com a volta.",
    billingNoteLater: "As cobranças param nesse mês e voltam sozinhas só quando o aluno for marcado como Ativo de novo.",
    billingNoteBackdated:
      "As cobranças contam só até essa data — meses depois dela, se ainda não pagos, são " +
      "removidos. A pausa já vale a partir de agora.",
    scheduledToastVerb: "Pausa agendada",
  },
  CANCELED: {
    dialogTitle: "Cancelar aluno",
    whenLabel: "Quando cancelar?",
    confirmNow: "Confirmar cancelamento",
    confirmLater: "Agendar cancelamento",
    billingNoteNow:
      "Diferente de uma pausa, isto é definitivo: as cobranças param e não voltam sozinhas — " +
      "se o aluno voltar um dia, o professor e o valor precisam ser recadastrados do zero.",
    billingNoteLater:
      "Diferente de uma pausa, isto é definitivo: as cobranças param nesse mês e não voltam " +
      "sozinhas — se o aluno voltar um dia, precisa ser recadastrado do zero.",
    billingNoteBackdated:
      "Diferente de uma pausa, isto é definitivo: as cobranças contam só até essa data (meses " +
      "depois dela, se ainda não pagos, são removidos) e não voltam sozinhas — se o aluno " +
      "voltar um dia, precisa ser recadastrado do zero.",
    scheduledToastVerb: "Cancelamento agendado",
  },
} as const;

// Ativo/Pausado/Cancelado, moved out of the cadastro edit form onto its
// own selector next to the student's name — see updateStudentStatus.
// Picking Pausado or Cancelado opens a small dialog asking when to follow
// up again (required) before the change actually goes through — the
// Select's own value stays bound to the real server status, so canceling
// that dialog just leaves it showing whatever it already was. The
// dialog's first choice is WHEN it should take effect: right away, or a
// known future date — scheduleStudentStatusChange saves that without
// touching status/billing/lessons yet, and the daily cron applies it the
// moment the date arrives (see applyDueScheduledStatusChanges). The two
// targets share this exact same dialog; the only real difference is what
// happens to billing (pausing freezes it for later, canceling ends it for
// good — see pauseStudentBillingNow/cancelStudentBillingNow).
export function StudentStatusSelect({
  studentId,
  status,
  // Only admin sees (and can act on) the billing side — a coordinator
  // pausing/canceling a student still gets the dialog, just without the
  // "Cobrar este mês?" choice, since updateStudentStatus itself only ever
  // touches billing for an ADMIN actor.
  showBillingChoice = false,
}: {
  studentId: string;
  status: StudentStatus;
  showBillingChoice?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [dialogTarget, setDialogTarget] = useState<"PAUSED" | "CANCELED" | null>(null);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [statusDate, setStatusDate] = useState("");
  const [contactDate, setContactDate] = useState("");
  const [note, setNote] = useState("");
  const [billThatMonth, setBillThatMonth] = useState(true);

  const copy = dialogTarget ? copyByTarget[dialogTarget] : null;
  // A date typed into "Em uma data" can be in the future (schedule it,
  // untouched until the cron applies it) or today/the past (the student
  // actually stopped already and this is catching the system up — apply
  // right now, just with the billing cutoff backdated to that date).
  const isFutureDate = when === "later" && statusDate > todayStr;
  const isBackdated = when === "later" && Boolean(statusDate) && !isFutureDate;
  const billMonthLabel = when === "later" && statusDate ? monthLabelFor(statusDate) : currentMonthLabel;

  function handleChange(value: StudentStatus) {
    if (value === "PAUSED" || value === "CANCELED") {
      setDialogTarget(value);
      setWhen("now");
      setStatusDate("");
      setContactDate("");
      setNote("");
      setBillThatMonth(true);
      return;
    }
    startTransition(async () => {
      try {
        await updateStudentStatus(studentId, value);
        toast.success("Status atualizado.");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao atualizar status.");
      }
    });
  }

  function confirm() {
    if (!dialogTarget) return;
    const target = dialogTarget;
    startTransition(async () => {
      try {
        if (isFutureDate) {
          await scheduleStudentStatusChange(
            studentId,
            target,
            statusDate,
            contactDate,
            note,
            showBillingChoice ? billThatMonth : undefined
          );
          toast.success(`${copyByTarget[target].scheduledToastVerb} para ${statusDate.split("-").reverse().join("/")}.`);
        } else {
          await updateStudentStatus(
            studentId,
            target,
            contactDate,
            note,
            showBillingChoice ? billThatMonth : undefined,
            isBackdated ? statusDate : undefined
          );
          toast.success("Status atualizado.");
        }
        setDialogTarget(null);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao atualizar status.");
      }
    });
  }

  const canConfirm = when === "later" ? Boolean(statusDate && contactDate) : Boolean(contactDate);

  return (
    <>
      <Select value={status} disabled={isPending} onValueChange={(v) => handleChange(v as StudentStatus)}>
        <SelectTrigger size="sm" className={cn("w-28", statusTriggerClassName[status])}>
          {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <SelectValue />}
        </SelectTrigger>
        <SelectContent>
          {Object.entries(studentStatusLabel).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Dialog open={dialogTarget !== null} onOpenChange={(open) => !open && setDialogTarget(null)}>
        <DialogContent>
          {copy && (
            <>
              <DialogHeader>
                <DialogTitle>{copy.dialogTitle}</DialogTitle>
                <DialogDescription>
                  {isFutureDate
                    ? "Fica tudo como está até a data escolhida — nada muda agora."
                    : isBackdated
                      ? "Aplica agora, mas considera a cobrança só até a data escolhida."
                      : "Quando devemos entrar em contato novamente?"}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-1.5">
                <Label>{copy.whenLabel}</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={when === "now" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setWhen("now")}
                  >
                    Agora
                  </Button>
                  <Button
                    type="button"
                    variant={when === "later" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setWhen("later")}
                  >
                    Em uma data
                  </Button>
                </div>
              </div>

              {when === "later" && (
                <div className="space-y-1.5">
                  <Label htmlFor="status-start-date">A partir de</Label>
                  <DateInput id="status-start-date" value={statusDate} onChange={setStatusDate} required />
                  <p className="text-xs text-muted-foreground">
                    {!statusDate
                      ? "Uma data futura agenda a mudança; hoje ou uma data passada aplica agora, com a cobrança contando só até lá."
                      : isFutureDate
                        ? "Data futura — a mudança fica agendada até lá."
                        : "Aplica agora, considerando a cobrança só até essa data."}
                  </p>
                </div>
              )}

              {showBillingChoice && (
                <div className="space-y-1.5">
                  <Label className="capitalize">Cobrar {billMonthLabel} deste aluno?</Label>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant={billThatMonth ? "default" : "outline"}
                      size="sm"
                      onClick={() => setBillThatMonth(true)}
                    >
                      Sim
                    </Button>
                    <Button
                      type="button"
                      variant={!billThatMonth ? "default" : "outline"}
                      size="sm"
                      onClick={() => setBillThatMonth(false)}
                    >
                      Não
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {isFutureDate
                      ? copy.billingNoteLater
                      : isBackdated
                        ? copy.billingNoteBackdated
                        : copy.billingNoteNow}
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="status-contact-date">Data de contato</Label>
                <DateInput id="status-contact-date" value={contactDate} onChange={setContactDate} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="status-note">Observações (opcional)</Label>
                <Textarea
                  id="status-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Motivo, o que foi dito, o que lembrar na hora de ligar..."
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogTarget(null)}>
                  Cancelar
                </Button>
                <Button type="button" disabled={!canConfirm || isPending} onClick={confirm}>
                  {isPending && <Loader2 className="animate-spin" />}
                  {isFutureDate ? copy.confirmLater : copy.confirmNow}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
