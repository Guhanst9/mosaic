import { PublicStatusForm } from "@/components/public-status-form";

export const metadata = {
  title: "Check report status · MOSAIC",
  description: "Look up what MOSAIC understood from your report and add an update."
};

export default function ReportStatusPage() {
  return <PublicStatusForm />;
}
