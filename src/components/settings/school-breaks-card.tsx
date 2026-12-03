"use client";

import { useActionState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/date-input";
import { createSchoolBreak, deleteSchoolBreak } from "@/server/actions/school-breaks";
import { useActionToast } from "@/hooks/use-action-toast";
import { formatCalendarDate } from "@/lib/labels";

type SchoolBreak = { id: string; startDate: Date; endDate: Date; label: string | null };

// Admin-only — every date inside one of these ranges is skipped by
// syncRecurringLessons for every student (see SchoolBreak in the
// schema), e.g. the end-of-year break. Meant to be reused every year:
// add a new range, remove last year's once it's past.
export function SchoolBreaksCard({ breaks }: { breaks: SchoolBreak[] }) {
  const [state, formAction, isPending] = useActionState(createSchoolBreak, undefined);
  useActionToast(state, () => {});

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recesso escolar</CardTitle>
        <CardDescription>
          Nenhuma aula é gerada para nenhum aluno nas datas de um recesso cadastrado aqui (ex: o
          recesso de fim de ano). Aulas já dadas/relatadas nunca são afetadas — só o que ainda
          está só agendado.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form action={formAction} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="startDate">Para no dia</Label>
            <DateInput id="startDate" name="startDate" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="endDate">Volta no dia</Label>
            <DateInput id="endDate" name="endDate" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="label">Nome (opcional)</Label>
            <Input id="label" name="label" placeholder="Recesso de fim de ano" />
          </div>
          <Button type="submit" disabled={isPending} className="sm:col-span-3 sm:w-fit">
            {isPending && <Loader2 className="animate-spin" />}
            <Plus /> Adicionar recesso
          </Button>
        </form>

        <div className="space-y-2">
          {breaks.map((b) => (
            <SchoolBreakRow key={b.id} schoolBreak={b} />
          ))}
          {breaks.length === 0 && (
            <p className="text-sm text-muted-foreground">Nenhum recesso cadastrado.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function SchoolBreakRow({ schoolBreak }: { schoolBreak: SchoolBreak }) {
  const [isPending, startTransition] = useTransition();

  function handleDelete() {
    startTransition(async () => {
      try {
        await deleteSchoolBreak(schoolBreak.id);
        toast.success("Recesso removido.");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao remover recesso.");
      }
    });
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
      <div>
        <span className="font-medium">
          {formatCalendarDate(schoolBreak.startDate)} – {formatCalendarDate(schoolBreak.endDate)}
        </span>
        {schoolBreak.label && <span className="ml-2 text-muted-foreground">{schoolBreak.label}</span>}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={isPending}
        onClick={handleDelete}
        aria-label="Remover recesso"
      >
        {isPending ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
      </Button>
    </div>
  );
}
