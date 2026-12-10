import {
  CalendarClock,
  CircleAlert,
  AlertTriangle,
  Cake,
  Phone,
  Receipt,
  ReceiptText,
} from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import {
  getAttendanceAlerts,
  getBirthdayAlerts,
  getContactAlerts,
  getPaymentAlertCounts,
  getExpenseDueAlerts,
} from "@/server/queries/alerts";

export default async function AdminAlertsPage() {
  const [alerts, birthdayAlerts, contactAlerts, paymentCounts, expenseCounts] = await Promise.all([
    getAttendanceAlerts(),
    getBirthdayAlerts(),
    getContactAlerts(),
    getPaymentAlertCounts(),
    getExpenseDueAlerts(),
  ]);
  const contactDueCount = contactAlerts.filter((a) => a.isDue).length;
  const hasRedAlert = alerts.some((a) => a.severity === "RED");

  return (
    <div>
      <PageHeader title="Alertas" description="Tudo que precisa da sua atenção, num só lugar." />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Cobranças"
          value={String(paymentCounts.upcomingChargesCount)}
          icon={CalendarClock}
          tone={paymentCounts.upcomingChargesCount > 0 ? "warning" : undefined}
          href="/admin/financial/cobrancas"
        />
        <StatCard
          label="Pagamentos atrasados"
          value={String(paymentCounts.latePaymentsCount)}
          icon={CircleAlert}
          tone={paymentCounts.latePaymentsCount > 0 ? "danger" : undefined}
          href="/admin/financial/atrasados"
        />
        <StatCard
          label="Contas a pagar"
          value={String(expenseCounts.dueSoonCount)}
          icon={Receipt}
          tone={expenseCounts.dueSoonCount > 0 ? "warning" : undefined}
          href="/admin/financial/gastos/vencer"
        />
        <StatCard
          label="Contas atrasadas"
          value={String(expenseCounts.overdueCount)}
          icon={ReceiptText}
          tone={expenseCounts.overdueCount > 0 ? "danger" : undefined}
          href="/admin/financial/gastos/atrasados"
        />
        <StatCard
          label="Alertas de frequência"
          value={String(alerts.length)}
          icon={AlertTriangle}
          tone={alerts.length === 0 ? undefined : hasRedAlert ? "danger" : "warning"}
          href="/admin/alerts/frequencia"
        />
        <StatCard
          label="Aniversários hoje"
          value={String(birthdayAlerts.length)}
          icon={Cake}
          tone={birthdayAlerts.length > 0 ? "success" : undefined}
          href="/admin/alerts/birthdays"
        />
        <StatCard
          label="Alunos para entrar em contato"
          value={String(contactDueCount)}
          icon={Phone}
          tone={contactDueCount > 0 ? "warning" : undefined}
          href="/admin/alerts/contact"
        />
      </div>
    </div>
  );
}
