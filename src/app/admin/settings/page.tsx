import { requireUser } from "@/lib/auth";
import { SettingsPage } from "@/components/settings/settings-page";
import { listSchoolBreaks } from "@/server/queries/school-breaks";

export default async function AdminSettingsPage() {
  const [user, schoolBreaks] = await Promise.all([requireUser(), listSchoolBreaks()]);
  return (
    <SettingsPage
      userId={user.id}
      name={user.name}
      email={user.username ?? user.email ?? ""}
      phone={user.phone}
      avatarUrl={user.avatarUrl}
      role={user.role}
      schoolBreaks={schoolBreaks}
    />
  );
}
