import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/montserrat";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import "./landing.css";
import "./dashboard.css";
import "./report.css";

export const metadata = {
  title: "MOSAIC · Two-way emergency reporting for teams that aren't 911",
  description: "The operator-reviewed reporting line that speaks every reporter's language in both directions. Built for campus and community emergency teams, not 911."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
