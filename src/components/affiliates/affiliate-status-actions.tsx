"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2, Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { toggleAffiliateActive, deleteAffiliate } from "@/server/actions/affiliates";

export function AffiliateStatusActions({
  affiliateId,
  active,
  hasReferredStudents,
}: {
  affiliateId: string;
  active: boolean;
  hasReferredStudents: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">{active ? "Ativo" : "Inativo"}</span>
        <Switch
          checked={active}
          disabled={isPending}
          onCheckedChange={(checked) =>
            startTransition(async () => {
              await toggleAffiliateActive(affiliateId, checked);
              toast.success(checked ? "Afiliado ativado." : "Afiliado desativado.");
            })
          }
        />
      </div>

      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" size="sm" className="text-destructive hover:text-destructive">
            <Trash2 /> Excluir
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir afiliado</AlertDialogTitle>
            <AlertDialogDescription>
              {hasReferredStudents ? (
                <>
                  Este afiliado já tem alunos indicados, então não pode ser excluído — use o botão de
                  ativar/desativar acima em vez disso.
                </>
              ) : (
                <>
                  Esta ação é permanente: o cadastro e o login deste afiliado serão apagados. Não pode
                  ser desfeita.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            {!hasReferredStudents && (
              <AlertDialogAction
                disabled={isPending}
                onClick={(e) => {
                  e.preventDefault();
                  startTransition(async () => {
                    try {
                      await deleteAffiliate(affiliateId);
                      toast.success("Afiliado excluído.");
                      router.push("/admin/affiliates");
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Erro ao excluir.");
                    }
                  });
                }}
              >
                {isPending && <Loader2 className="animate-spin" />}
                Confirmar exclusão
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
