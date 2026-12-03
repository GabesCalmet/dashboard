import Link from "next/link";
import { X } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { CalendarView } from "@/components/agenda/calendar-view";
import { AgendaTabsPersistence } from "@/components/agenda/agenda-tabs-persistence";
import { listActiveTeachersForSelect, getStudentAgendaInfo } from "@/server/queries/students";
import { computeStudentSlotRange } from "@/lib/agenda-slot-range";
import { cn } from "@/lib/utils";

export default async function CoordinatorAgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ teacherIds?: string; active?: string; closed?: string; studentId?: string }>;
}) {
  const { teacherIds: teacherIdsParam, active, closed, studentId } = await searchParams;

  // See the same comment in admin/agenda/page.tsx — an independent mode
  // from the teacher tabs below, not something that mixes with them.
  if (studentId) {
    const student = await getStudentAgendaInfo(studentId);
    if (student) {
      const { slotMinTime, slotMaxTime } = computeStudentSlotRange(student.lessonSchedule);
      return (
        <div>
          <PageHeader title="Agenda" description={`Aulas de ${student.name}.`} />
          <div className="mb-4 flex flex-wrap gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent/10 px-3 py-1 text-xs text-accent">
              <span>{student.name}</span>
              <Link
                href="/coordinator/agenda"
                aria-label={`Remover filtro de ${student.name}`}
                className="hover:text-foreground"
              >
                <X className="size-3" />
              </Link>
            </div>
          </div>
          <CalendarView
            canManageLessons={false}
            isTeacherView={false}
            studentIds={[studentId]}
            slotMinTime={slotMinTime}
            slotMaxTime={slotMaxTime}
          />
        </div>
      );
    }
  }

  const teacherIds = teacherIdsParam ? teacherIdsParam.split(",").filter(Boolean) : [];
  const teachers = await listActiveTeachersForSelect();
  const filteredTeachers = teacherIds
    .map((id) => teachers.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
  // See the same comment in admin/agenda/page.tsx — only this one chip's
  // lessons actually show, the rest just stay available to switch to.
  const activeTeacher =
    filteredTeachers.find((t) => t.id === active) ?? filteredTeachers[0] ?? undefined;

  return (
    <div>
      <AgendaTabsPersistence
        basePath="/coordinator/agenda"
        teacherIds={teacherIds}
        active={activeTeacher?.id}
        explicitlyClosed={closed === "1"}
      />
      <PageHeader
        title="Agenda"
        description={activeTeacher ? `Aulas de ${activeTeacher.user.name}.` : "Todas as aulas da escola."}
      />
      {filteredTeachers.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {filteredTeachers.map((t) => {
            const isActive = t.id === activeTeacher?.id;
            const switchHref = `/coordinator/agenda?teacherIds=${teacherIds.join(",")}&active=${t.id}`;
            const remaining = teacherIds.filter((id) => id !== t.id);
            const nextActive = isActive ? remaining[0] : activeTeacher?.id;
            const removeHref =
              remaining.length > 0
                ? `/coordinator/agenda?teacherIds=${remaining.join(",")}&active=${nextActive}`
                : "/coordinator/agenda?closed=1";
            return (
              <div
                key={t.id}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs",
                  isActive ? "border-accent bg-accent/10 text-accent" : "bg-secondary text-muted-foreground"
                )}
              >
                <Link href={switchHref} className="hover:underline">
                  {t.user.name}
                </Link>
                <Link
                  href={removeHref}
                  aria-label={`Remover filtro de ${t.user.name}`}
                  className="hover:text-foreground"
                >
                  <X className="size-3" />
                </Link>
              </div>
            );
          })}
        </div>
      )}
      <CalendarView canManageLessons={false} isTeacherView={false} teacherIds={activeTeacher ? [activeTeacher.id] : []} />
    </div>
  );
}
