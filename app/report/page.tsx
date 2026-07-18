import { PublicReportForm } from "@/components/public-report-form";

export const metadata = {
  title: "Report an emergency condition · MOSAIC",
  description: "Send a disaster condition to the MOSAIC prototype command center."
};

export default function ReportPage() {
  return <PublicReportForm />;
}
