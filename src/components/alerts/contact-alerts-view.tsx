import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { ContactAlertRow } from "@/components/alerts/contact-alert-row";
import { teacherOrderIndex } from "@/lib/teacher-order";
import type { ContactAlert } from "@/server/queries/alerts";

export function ContactAlertsView({
  alerts,
  studentsBasePath,
}: {
  alerts: ContactAlert[];
  studentsBasePath: string;
}) {
  // Grouped by teacher (same fixed order as the Professores/attendance-alert
  // pages) rather than just by how overdue they are — talking to one
  // teacher about all of their students at once is easier than hunting
  // them out of a list shuffled between everyone's.
  const byTeacher = [...alerts].sort(
    (a, b) =>
      teacherOrderIndex(a.teacherName ?? "") - teacherOrderIndex(b.teacherName ?? "") ||
      (a.lastContactedAt ?? "").localeCompare(b.lastContactedAt ?? "")
  );
  const due = byTeacher.filter((a) => a.isDue);
  const contacted = byTeacher.filter((a) => !a.isDue);

  return (
    <div>
      <PageHeader
        title="Alunos para entrar em contato"
        description="Todo aluno ativo precisa de pelo menos um contato a cada 30 dias. Marcar como contatado reinicia a contagem a partir de hoje."
      />

      {alerts.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Nenhum aluno ativo no momento.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <AlertColumn title="Para contatar" alerts={due} studentsBasePath={studentsBasePath} />
          <AlertColumn
            title="Contatados (últimos 30 dias)"
            alerts={contacted}
            studentsBasePath={studentsBasePath}
          />
        </div>
      )}
    </div>
  );
}

function AlertColumn({
  title,
  alerts,
  studentsBasePath,
}: {
  title: string;
  alerts: ContactAlert[];
  studentsBasePath: string;
}) {
  return (
    <div>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
        {title}
        <span className="rounded-full bg-secondary px-2 py-0.5 text-xs">{alerts.length}</span>
      </h2>
      {alerts.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nenhum aluno aqui.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {alerts.map((alert) => (
            <ContactAlertRow
              key={alert.studentId}
              alert={alert}
              studentHref={`${studentsBasePath}/${alert.studentId}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
