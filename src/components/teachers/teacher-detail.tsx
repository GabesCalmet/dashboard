import Link from "next/link";
import {
  ArrowLeft,
  CalendarCheck2,
  GraduationCap,
  Users,
  XCircle,
  Repeat,
  Clock,
  ExternalLink,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TeacherAvatarUpload } from "@/components/teachers/teacher-avatar-upload";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/shared/stat-card";
import { TeacherFormDialog } from "@/components/teachers/teacher-form-dialog";
import type { ValueHistoryEntry } from "@/components/students/monthly-value-history-editor";
import { DeleteTeacherButton } from "@/components/teachers/delete-teacher-button";
import { ViewCredentialsButton } from "@/components/shared/view-credentials-button";
import { SetPasswordButton } from "@/components/shared/set-password-button";
import { TeacherActiveSwitch } from "@/components/teachers/teacher-active-switch";
import { CalendarView } from "@/components/agenda/calendar-view";
import { TeacherPayoutCell } from "@/components/financial/teacher-payout-cell";
import { MonthNav } from "@/components/financial/month-nav";
import type { PayoutEntryData } from "@/components/financial/payout-entry";
import { TeacherPayTrendChart } from "@/components/teachers/teacher-pay-trend-chart";
import { TeacherLessonsChart } from "@/components/teachers/teacher-lessons-chart";
import { TeacherActiveStudentsChart } from "@/components/teachers/teacher-active-students-chart";
import {
  studentStatusLabel,
  studentStatusVariant,
  formatCurrency,
  formatDate,
  formatCalendarDate,
  formatCalendarDayMonth,
  blockTypeLabel,
} from "@/lib/labels";
import type { getTeacherDetail, getTeacherMonthlyTrend } from "@/server/queries/teachers";

type Teacher = NonNullable<Awaited<ReturnType<typeof getTeacherDetail>>>;
type Trend = Awaited<ReturnType<typeof getTeacherMonthlyTrend>>;

export function TeacherDetailView({
  teacher,
  trend,
  basePath,
  studentsBasePath,
  canManage,
  payroll,
  payoutYear,
  payoutMonth,
  payoutEntries,
}: {
  teacher: Teacher;
  trend: Trend;
  basePath: string;
  studentsBasePath: string;
  // Also doubles as "can see this teacher's financial data" — the only
  // two pages rendering this view today (admin vs. coordinator) line up
  // exactly that way, and coordinators have no Financeiro section at all.
  canManage: boolean;
  // The exact same row Financeiro > Gastos > Pagamento de professores
  // shows for this teacher, this month — only passed by the admin page
  // (canManage), so it's never fetched for a view that can't show it.
  payroll?: { previsto: number; realizado: number; previstoContrato: number; pixKey: string | null };
  payoutYear?: number;
  payoutMonth?: number;
  payoutEntries?: PayoutEntryData[];
}) {
  return (
    <div>
      <Link
        href={basePath}
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Voltar para professores
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <TeacherAvatarUpload
            userId={teacher.userId}
            name={teacher.user.name}
            avatarUrl={teacher.user.avatarUrl}
            editable={canManage}
          />
          <div>
            <h1 className="text-xl font-semibold">{teacher.user.name}</h1>
            <p className="text-sm text-muted-foreground">@{teacher.user.username}</p>
            {teacher.user.email && (
              <p className="text-xs text-muted-foreground">{teacher.user.email}</p>
            )}
            <div className="mt-1.5 flex flex-wrap gap-1">
              {teacher.specialties.map((s) => (
                <Badge key={s} variant="outline">
                  {s}
                </Badge>
              ))}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {teacher.googleCalendarUrl && (
            <Button variant="outline" size="sm" asChild>
              <a href={teacher.googleCalendarUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> Google Calendar
              </a>
            </Button>
          )}
          {canManage && <TeacherActiveSwitch userId={teacher.userId} active={teacher.user.active} />}
          {canManage && (
            <>
              <TeacherFormDialog
                teacher={{
                  id: teacher.id,
                  name: teacher.user.name,
                  username: teacher.user.username,
                  email: teacher.user.email,
                  phone: teacher.user.phone,
                  specialties: teacher.specialties,
                  hourlyRate: Number(teacher.hourlyRate),
                  hourlyRateHistory: parseValueHistory(teacher.hourlyRateHistory),
                  admissionDate: teacher.admissionDate.toISOString().slice(0, 10),
                  endDate: teacher.endDate?.toISOString().slice(0, 10),
                  birthDate: teacher.birthDate?.toISOString().slice(0, 10),
                  birthDateYearUnknown: teacher.birthDateYearUnknown,
                  pixKey: teacher.pixKey,
                  googleCalendarUrl: teacher.googleCalendarUrl,
                  notes: teacher.notes,
                }}
              />
              <DeleteTeacherButton teacherId={teacher.id} redirectTo={basePath} />
            </>
          )}
          <ViewCredentialsButton userId={teacher.userId} />
          {canManage && <SetPasswordButton userId={teacher.userId} />}
        </div>
      </div>

      <div className="mb-6">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Disponibilidade</h2>
        <CalendarView
          canManageLessons={canManage}
          isTeacherView={false}
          teacherIds={[teacher.id]}
          showViewSwitcher={false}
        />
      </div>

      {canManage && payroll && payoutYear !== undefined && payoutMonth !== undefined && (
        <Card className="mb-6">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle>Pagamento de professores</CardTitle>
            <div className="flex items-center gap-3">
              <MonthNav basePath={`${basePath}/${teacher.id}`} year={payoutYear} month={payoutMonth} />
              <Link
                href={`/admin/financial/gastos/professores/${teacher.id}?month=${payoutYear}-${String(payoutMonth + 1).padStart(2, "0")}`}
                className="text-xs text-muted-foreground hover:text-foreground hover:underline"
              >
                Ver em Financeiro
              </Link>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap items-start gap-6">
            <div>
              <p className="text-xs text-muted-foreground">Previsto por contrato</p>
              <p className="font-medium">{formatCurrency(payroll.previstoContrato)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Previsto por hora</p>
              <p className="font-medium">{formatCurrency(payroll.previsto)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Acumulado</p>
              <p className="font-medium">{formatCurrency(payroll.realizado)}</p>
            </div>
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Realizado</p>
              <TeacherPayoutCell
                teacherId={teacher.id}
                year={payoutYear}
                month={payoutMonth}
                previsto={payroll.previsto}
                entries={payoutEntries ?? []}
              />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">PIX</p>
              <p className="font-medium">{payroll.pixKey || "—"}</p>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="mb-6 grid grid-cols-4 gap-3 lg:grid-cols-8">
        <StatCard
          compact
          label="Alunos ativos"
          value={String(teacher.students.filter((s) => s.status === "ACTIVE").length)}
          icon={Users}
        />
        <StatCard
          compact
          label="Aulas esperadas (mês)"
          value={String(teacher.expectedLessonsThisMonth)}
          icon={CalendarCheck2}
        />
        <StatCard
          compact
          label="Aulas realizadas (mês)"
          value={String(teacher.actualLessonsThisMonth)}
          icon={GraduationCap}
          accent
        />
        <StatCard
          compact
          label="Valor/hora"
          value={formatCurrency(teacher.hourlyRate.toString())}
          icon={GraduationCap}
        />
        <StatCard
          compact
          label="Cancelamento Aluno (mês)"
          value={String(teacher.canceledByStudentThisMonth)}
          icon={XCircle}
        />
        <StatCard
          compact
          label="Cancelamento Professor (mês)"
          value={String(teacher.canceledByTeacherThisMonth)}
          icon={XCircle}
        />
        <StatCard compact label="Reposições (mês)" value={String(teacher.makeupThisMonth)} icon={Repeat} />
        <StatCard
          compact
          label="Horas trabalhadas (mês)"
          value={`${teacher.hoursTaughtThisMonth.toFixed(1)}h`}
          icon={Clock}
        />
        <StatCard
          compact
          label="Aulas realizadas (total)"
          value={String(teacher.completedTotal)}
          icon={GraduationCap}
        />
      </div>

      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {canManage && (
          <Card>
            <CardHeader>
              <CardTitle>Previsto vs. acumulado (12 meses)</CardTitle>
            </CardHeader>
            <CardContent>
              <TeacherPayTrendChart data={trend} />
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Aulas agendadas vs. dadas (12 meses)</CardTitle>
          </CardHeader>
          <CardContent>
            <TeacherLessonsChart data={trend} />
          </CardContent>
        </Card>
        <Card className={canManage ? "lg:col-span-2" : undefined}>
          <CardHeader>
            <CardTitle>Alunos ativos ao longo do tempo</CardTitle>
          </CardHeader>
          <CardContent>
            <TeacherActiveStudentsChart data={trend} />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Alunos</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {teacher.students.map((s) => (
              <Link
                key={s.id}
                href={`${studentsBasePath}/${s.id}`}
                className="flex items-center justify-between rounded-md px-2 py-2 text-sm hover:bg-secondary"
              >
                <span>{s.user.name}</span>
                <Badge variant={studentStatusVariant[s.status]}>{studentStatusLabel[s.status]}</Badge>
              </Link>
            ))}
            {teacher.students.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Nenhum aluno atribuído ainda.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Dados profissionais</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Row label="Admissão" value={formatDate(teacher.admissionDate)} />
            <Row label="Término" value={teacher.endDate ? formatDate(teacher.endDate) : "—"} />
            <Row
              label="Data de nascimento"
              value={
                teacher.birthDate
                  ? teacher.birthDateYearUnknown
                    ? formatCalendarDayMonth(teacher.birthDate)
                    : formatCalendarDate(teacher.birthDate)
                  : "—"
              }
            />
            <Row label="Observações" value={teacher.notes || "—"} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Horários bloqueados</CardTitle>
          </CardHeader>
          <CardContent>
            {/* Set by the teacher themselves on their own Agenda — read-only
                here. Visual-only (not enforced against scheduling). */}
            {parseBlockedSlots(teacher.blockedSlots).length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum horário bloqueado.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {parseBlockedSlots(teacher.blockedSlots).map((b, i) => (
                  <li key={i} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{WEEKDAY_ABBR[b.weekday]}</Badge>
                      <span>
                        {b.start}
                        {b.end ? `–${b.end}` : ""}
                      </span>
                      {b.tipo && (
                        <Badge variant="secondary">{blockTypeLabel[b.tipo] ?? b.tipo}</Badge>
                      )}
                    </div>
                    {b.observacoes && (
                      <p className="pl-1 text-xs text-muted-foreground">{b.observacoes}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

const WEEKDAY_ABBR = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function parseBlockedSlots(
  value: unknown
): { weekday: number; start: string; end: string; tipo?: string; observacoes?: string }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (e): e is { weekday: number; start: string; end: string; tipo?: string; observacoes?: string } =>
        typeof e === "object" && e !== null && typeof (e as Record<string, unknown>).weekday === "number"
    )
    .map((e) => ({
      weekday: e.weekday,
      start: typeof e.start === "string" ? e.start : "",
      end: typeof e.end === "string" ? e.end : "",
      tipo: typeof e.tipo === "string" && e.tipo ? e.tipo : undefined,
      observacoes: typeof e.observacoes === "string" && e.observacoes ? e.observacoes : undefined,
    }))
    .sort((a, b) => a.weekday - b.weekday);
}

function parseValueHistory(value: unknown): ValueHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (e): e is { amount: number; from?: string; until?: string } =>
        typeof e === "object" && e !== null && typeof (e as Record<string, unknown>).amount === "number"
    )
    .map((e) => ({
      amount: e.amount,
      from: typeof e.from === "string" && e.from ? e.from : undefined,
      until: typeof e.until === "string" && e.until ? e.until : undefined,
    }));
}
