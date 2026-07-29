import { PublicReportForm } from "@/components/public-report-form";

export const metadata = {
  title: "Report to Seattle University Campus Safety · MOSAIC",
  description: "Send a campus condition report to the Seattle University MOSAIC pilot workspace."
};

export default function SeattleUReportPage() {
  return <PublicReportForm workspaceSlug="seattleu-first-hill" heading="Report to Seattle University Campus Safety" />;
}
