import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/montserrat";
import "@fontsource-variable/space-grotesk";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import "./landing.css";
import "./dashboard.css";
import "./report.css";

export const metadata = {
  title: "MOSAIC · Live Hazard Operations",
  description: "Multimodal Operations System for Alert Integration & Coordination"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
