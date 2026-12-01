"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { runRecurringLessonsSyncNow } from "@/server/actions/maintenance";

// Admin-only — manual stand-in for the weekly cron job that's supposed to
// keep every active student's recurring lessons generated ~12 weeks
// ahead. Useful right after setting up that schedule for the first time
// (to backfill immediately instead of waiting a week), or any time
// there's doubt the schedule actually ran.
export function SyncRecurringLessonsCard() {
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      try {
        const synced = await runRecurringLessonsSyncNow();
        toast.success(`Aulas recorrentes atualizadas para ${synced} aluno(s).`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao gerar aulas recorrentes.");
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Aulas recorrentes</CardTitle>
        <CardDescription>
          Gera/estende as próximas semanas de aulas recorrentes para todos os alunos ativos, até
          onde a agenda de cada um já permite. Isso deveria rodar sozinho toda semana — use este
          botão se precisar atualizar agora, sem esperar.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button onClick={handleClick} disabled={isPending}>
          {isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Gerar aulas recorrentes agora
        </Button>
      </CardContent>
    </Card>
  );
}
