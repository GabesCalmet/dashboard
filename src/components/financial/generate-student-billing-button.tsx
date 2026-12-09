"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { generateMissingPaymentsForStudent } from "@/server/actions/payments";

export function GenerateStudentBillingButton({ studentId }: { studentId: string }) {
  const [isPending, startTransition] = useTransition();

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          try {
            const created = await generateMissingPaymentsForStudent(studentId);
            toast.success(
              created > 0 ? `${created} cobrança(s) gerada(s).` : "Nada para gerar — já em dia."
            );
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Erro ao gerar cobranças.");
          }
        })
      }
    >
      {isPending ? <Loader2 className="animate-spin" /> : <ReceiptText />}
      Gerar cobranças
    </Button>
  );
}
