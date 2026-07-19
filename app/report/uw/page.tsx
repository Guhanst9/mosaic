import { PublicReportForm } from "@/components/public-report-form";

export const metadata = {
  title: "Report to UW Seattle Campus Safety · MOSAIC",
  description: "Send a campus condition report to the UW Seattle MOSAIC workspace."
};

export default function UwReportPage() {
  return <PublicReportForm workspaceSlug="uw-seattle" heading="Report to UW Seattle Campus Safety" />;
}
