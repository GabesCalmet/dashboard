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
import { updateStudentStatus, scheduleStudentPause } from "@/server/actions/students";
import { studentStatusLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";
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

// Ativo/Pausado/Cancelado, moved out of the cadastro edit form onto its
// own selector next to the student's name — see updateStudentStatus.
// Picking Pausado opens a small dialog asking when to follow up again
// (required) before the change actually goes through — the Select's own
// value stays bound to the real server status, so canceling that dialog
// just leaves it showing whatever it already was. The dialog's first
// choice is WHEN the pause itself should take effect: right away (the
// usual case), or a known future date — scheduleStudentPause saves that
// without touching status/billing/lessons yet, and the daily cron applies
// it the moment the date arrives (see applyDueScheduledPauses).
export function StudentStatusSelect({
  studentId,
  status,
  // Only admin sees (and can act on) the billing side of a pause — a
  // coordinator pausing a student still gets the dialog, just without the
  // "Cobrar este mês?" choice, since updateStudentStatus itself only ever
  // touches billing for an ADMIN actor.
  showBillingChoice = false,
}: {
  studentId: string;
  status: StudentStatus;
  showBillingChoice?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [pauseDialogOpen, setPauseDialogOpen] = useState(false);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [pauseDate, setPauseDate] = useState("");
  const [contactDate, setContactDate] = useState("");
  const [note, setNote] = useState("");
  const [billThatMonth, setBillThatMonth] = useState(true);

  const billMonthLabel = when === "later" && pauseDate ? monthLabelFor(pauseDate) : currentMonthLabel;

  function handleChange(value: StudentStatus) {
    if (value === "PAUSED") {
      setWhen("now");
      setPauseDate("");
      setContactDate("");
      setNote("");
      setBillThatMonth(true);
      setPauseDialogOpen(true);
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

  function confirmPause() {
    startTransition(async () => {
      try {
        if (when === "later") {
          await scheduleStudentPause(
            studentId,
            pauseDate,
            contactDate,
            note,
            showBillingChoice ? billThatMonth : undefined
          );
          toast.success(`Pausa agendada para ${pauseDate.split("-").reverse().join("/")}.`);
        } else {
          await updateStudentStatus(
            studentId,
            "PAUSED",
            contactDate,
            note,
            showBillingChoice ? billThatMonth : undefined
          );
          toast.success("Status atualizado.");
        }
        setPauseDialogOpen(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao atualizar status.");
      }
    });
  }

  const canConfirm = when === "later" ? Boolean(pauseDate && contactDate) : Boolean(contactDate);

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

      <Dialog open={pauseDialogOpen} onOpenChange={setPauseDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pausar aluno</DialogTitle>
            <DialogDescription>
              {when === "later"
                ? "Fica tudo como está até a data escolhida — nada muda agora."
                : "Quando devemos entrar em contato novamente?"}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label>Quando pausar?</Label>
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
                Em uma data futura
              </Button>
            </div>
          </div>

          {when === "later" && (
            <div className="space-y-1.5">
              <Label htmlFor="pause-start-date">Pausar a partir de</Label>
              <DateInput id="pause-start-date" value={pauseDate} onChange={setPauseDate} required />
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
                {when === "later"
                  ? "As cobranças param nesse mês e voltam sozinhas só quando o aluno for marcado como Ativo de novo."
                  : "As cobranças ficam paradas até você marcar este aluno como Ativo de novo — a Data de contato abaixo é só um lembrete para ligar, não precisa coincidir com a volta."}
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="pause-contact-date">Data de contato</Label>
            <DateInput id="pause-contact-date" value={contactDate} onChange={setContactDate} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pause-note">Observações (opcional)</Label>
            <Textarea
              id="pause-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Por que está pausando, o que foi dito, o que lembrar na hora de ligar..."
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPauseDialogOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" disabled={!canConfirm || isPending} onClick={confirmPause}>
              {isPending && <Loader2 className="animate-spin" />}
              {when === "later" ? "Agendar pausa" : "Confirmar pausa"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
