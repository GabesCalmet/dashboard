import { AlertTriangle, Cake, Phone } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { getAttendanceAlerts, getBirthdayAlerts, getContactAlerts } from "@/server/queries/alerts";

export default async function CoordinatorAlertsPage() {
  const [alerts, birthdayAlerts, contactAlerts] = await Promise.all([
    getAttendanceAlerts(),
    getBirthdayAlerts(),
    getContactAlerts(),
  ]);
  const contactDueCount = contactAlerts.filter((a) => a.isDue).length;
  const hasRedAlert = alerts.some((a) => a.severity === "RED");

  return (
    <div>
      <PageHeader title="Alertas" description="Tudo que precisa da sua atenção, num só lugar." />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Alertas de frequência"
          value={String(alerts.length)}
          icon={AlertTriangle}
          tone={alerts.length === 0 ? undefined : hasRedAlert ? "danger" : "warning"}
          href="/coordinator/alerts/frequencia"
        />
        <StatCard
          label="Aniversários hoje"
          value={String(birthdayAlerts.length)}
          icon={Cake}
          tone={birthdayAlerts.length > 0 ? "success" : undefined}
          href="/coordinator/alerts/birthdays"
        />
        <StatCard
          label="Alunos para entrar em contato"
          value={String(contactDueCount)}
          icon={Phone}
          tone={contactDueCount > 0 ? "warning" : undefined}
          href="/coordinator/alerts/contact"
        />
      </div>
    </div>
  );
}
