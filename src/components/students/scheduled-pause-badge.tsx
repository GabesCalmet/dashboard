"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { CalendarClock, X, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cancelScheduledPause } from "@/server/actions/students";
import { formatCalendarDate } from "@/lib/labels";

export function ScheduledPauseBadge({ studentId, date }: { studentId: string; date: Date | string }) {
  const [isPending, startTransition] = useTransition();

  return (
    <Badge variant="outline" className="gap-1.5 border-warning/50 text-warning-foreground">
      <CalendarClock className="size-3.5" />
      Pausa agendada para {formatCalendarDate(date)}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-4 text-muted-foreground hover:text-destructive"
        disabled={isPending}
        aria-label="Cancelar pausa agendada"
        onClick={() =>
          startTransition(async () => {
            try {
              await cancelScheduledPause(studentId);
              toast.success("Pausa agendada cancelada.");
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Erro ao cancelar.");
            }
          })
        }
      >
        {isPending ? <Loader2 className="size-3 animate-spin" /> : <X className="size-3" />}
      </Button>
    </Badge>
  );
}
