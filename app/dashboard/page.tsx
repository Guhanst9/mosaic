import { OperationsDashboard } from "@/components/operations-dashboard";
import { requireOperatorPage } from "@/lib/server/auth";

export default async function DashboardPage() {
  const operator = await requireOperatorPage();
  return <OperationsDashboard operatorEmail={operator.email} workspace={operator.workspace} />;
}
