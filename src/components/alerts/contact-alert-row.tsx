"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Loader2, Phone, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { setStudentContacted } from "@/server/actions/alerts";
import { formatDate } from "@/lib/labels";
import { stripTeacherWord } from "@/lib/teacher-order";
import type { ContactAlert } from "@/server/queries/alerts";

export function ContactAlertRow({ alert, studentHref }: { alert: ContactAlert; studentHref: string }) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function handleClick(contacted: boolean) {
    startTransition(async () => {
      try {
        await setStudentContacted(alert.studentId, contacted);
        toast.success(contacted ? "Marcado como contatado." : "Desfeito.");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao atualizar.");
      }
    });
  }

  return (
    <Card>
      <CardContent className="space-y-2 p-3 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-1.5">
          <div className="min-w-0">
            <Link href={studentHref} className="truncate font-medium hover:underline">
              {alert.studentName}
            </Link>
            {alert.teacherName && (
              <p className="truncate text-xs text-muted-foreground">
                Prof. {stripTeacherWord(alert.teacherName)}
              </p>
            )}
          </div>
          <Badge variant={alert.isDue ? "warning" : "success"} className="shrink-0">
            {alert.isDue ? "Para contatar" : "Contatado"}
          </Badge>
        </div>

        <p className="text-xs text-muted-foreground">
          {alert.lastContactedAt
            ? `Último contato: ${formatDate(alert.lastContactedAt)}`
            : "Nunca contatado"}
        </p>

        {alert.isDue ? (
          <Button size="sm" disabled={isPending} onClick={() => handleClick(true)}>
            {isPending ? <Loader2 className="animate-spin" /> : <Phone />}
            Marcar como contatado
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={isPending} onClick={() => handleClick(false)}>
            {isPending ? <Loader2 className="animate-spin" /> : <Undo2 />}
            Desfazer
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
