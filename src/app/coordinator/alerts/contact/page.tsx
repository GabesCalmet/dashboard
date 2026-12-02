import { ContactAlertsView } from "@/components/alerts/contact-alerts-view";
import { getContactAlerts } from "@/server/queries/alerts";

export default async function CoordinatorContactAlertsPage() {
  const alerts = await getContactAlerts();
  return <ContactAlertsView alerts={alerts} studentsBasePath="/coordinator/students" />;
}
