import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "FESTIVAL OS — Growth Command Centre", description: "Attendee growth analytics, campaign management and execution for festival marketing teams." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}
