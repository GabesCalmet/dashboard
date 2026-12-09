"use client";

import { useActionState, useState } from "react";
import { Loader2, Plus, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createTeacher, updateTeacher } from "@/server/actions/teachers";
import { useActionToast } from "@/hooks/use-action-toast";
import {
  MonthlyValueHistoryEditor,
  type ValueHistoryEntry,
} from "@/components/students/monthly-value-history-editor";

type TeacherDefaults = {
  id: string;
  name: string;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  specialties: string[];
  hourlyRate: number;
  hourlyRateHistory?: ValueHistoryEntry[];
  admissionDate?: string;
  endDate?: string;
  birthDate?: string;
  birthDateYearUnknown?: boolean;
  pixKey?: string | null;
  googleCalendarUrl?: string | null;
  notes?: string | null;
};

export function TeacherFormDialog({ teacher }: { teacher?: TeacherDefaults }) {
  const isEdit = Boolean(teacher);
  const action = isEdit ? updateTeacher.bind(null, teacher!.id) : createTeacher;
  const [state, formAction, isPending] = useActionState(action, undefined);
  const [open, setOpen] = useState(false);
  useActionToast(state, () => setOpen(false));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size={isEdit ? "sm" : "default"} variant={isEdit ? "outline" : "default"}>
          {isEdit ? <Pencil /> : <Plus />}
          {isEdit ? "Editar" : "Novo professor"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar professor" : "Cadastrar professor"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Atualize as informações do professor."
              : "Defina o login e a senha que o professor vai usar para acessar o portal."}
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="name">Nome completo</Label>
            <Input id="name" name="name" defaultValue={teacher?.name} required />
          </div>

          {isEdit ? (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="username">Nome de usuário (login)</Label>
              <Input
                id="username"
                name="username"
                defaultValue={teacher?.username ?? ""}
                placeholder="ex: maria.souza"
                required
              />
              <p className="text-xs text-muted-foreground">
                O professor passa a entrar com o novo nome de usuário a partir de agora — a senha não
                muda.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="username">Nome de usuário (login)</Label>
                <Input id="username" name="username" placeholder="ex: maria.souza" required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Senha</Label>
                <Input id="password" name="password" type="text" placeholder="Mínimo 6 caracteres" required />
              </div>
            </>
          )}

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="email">Email de contato (opcional)</Label>
            <Input id="email" name="email" type="email" defaultValue={teacher?.email ?? ""} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="phone">Telefone</Label>
            <Input id="phone" name="phone" defaultValue={teacher?.phone ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="admissionDate">Data de admissão</Label>
            <DateInput id="admissionDate" name="admissionDate" defaultValue={teacher?.admissionDate} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="endDate">Data de término (opcional)</Label>
            <DateInput id="endDate" name="endDate" defaultValue={teacher?.endDate} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="birthDate">Data de nascimento (opcional)</Label>
            <DateInput
              id="birthDate"
              name="birthDate"
              defaultValue={teacher?.birthDate}
              yearOptional
              defaultYearUnknown={teacher?.birthDateYearUnknown}
            />
            <p className="text-xs text-muted-foreground">
              Não sabe o ano? Digite só dia e mês (ex: 1704).
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pixKey">PIX</Label>
            <Input id="pixKey" name="pixKey" defaultValue={teacher?.pixKey ?? ""} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="googleCalendarUrl">Link do Google Calendar (opcional)</Label>
            <Input
              id="googleCalendarUrl"
              name="googleCalendarUrl"
              type="url"
              placeholder="https://calendar.google.com/..."
              defaultValue={teacher?.googleCalendarUrl ?? ""}
            />
            <p className="text-xs text-muted-foreground">
              Mostra um botão no perfil do professor para abrir a agenda real dele no Google Calendar.
            </p>
          </div>

          <MonthlyValueHistoryEditor
            label="Valor por hora (R$)"
            amountFieldName="hourlyRate"
            historyFieldName="hourlyRateHistory"
            defaultAmount={teacher?.hourlyRate ?? 0}
            defaultHistory={teacher?.hourlyRateHistory ?? []}
          />

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="specialties">Especialidades (separadas por vírgula)</Label>
            <Input
              id="specialties"
              name="specialties"
              placeholder="Business English, Conversação, TOEFL"
              defaultValue={teacher?.specialties?.join(", ")}
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="notes">Observações</Label>
            <Textarea id="notes" name="notes" defaultValue={teacher?.notes ?? ""} />
          </div>

          <DialogFooter className="sm:col-span-2">
            <Button type="submit" disabled={isPending}>
              {isPending && <Loader2 className="animate-spin" />}
              {isEdit ? "Salvar alterações" : "Cadastrar professor"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
