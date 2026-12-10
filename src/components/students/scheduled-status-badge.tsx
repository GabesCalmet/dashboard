"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { CalendarClock, X, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cancelScheduledStatusChange } from "@/server/actions/students";
import { formatCalendarDate } from "@/lib/labels";
import { cn } from "@/lib/utils";

export function ScheduledStatusBadge({
  studentId,
  date,
  target,
}: {
  studentId: string;
  date: Date | string;
  target: "PAUSED" | "CANCELED";
}) {
  const [isPending, startTransition] = useTransition();
  const label = target === "CANCELED" ? "Cancelamento agendado" : "Pausa agendada";

  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1.5",
        target === "CANCELED" ? "border-destructive/50 text-destructive" : "border-warning/50 text-warning-foreground"
      )}
    >
      <CalendarClock className="size-3.5" />
      {label} para {formatCalendarDate(date)}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-4 text-muted-foreground hover:text-destructive"
        disabled={isPending}
        aria-label={`Cancelar ${label.toLowerCase()}`}
        onClick={() =>
          startTransition(async () => {
            try {
              await cancelScheduledStatusChange(studentId);
              toast.success(`${label} cancelada.`);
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
