import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "FinSight AI — Clarity for every financial decision",
  description:
    "Your financial workspace, intelligently connected. Analyze transactions, reconcile invoices, and turn documents into decisions with FinSight AI.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
