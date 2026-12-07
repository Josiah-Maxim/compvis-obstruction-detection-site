import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../globals.css";
import { fontVariables } from "@/lib/fonts";
import { Toaster } from "@/components/ui/sonner";
export const metadata: Metadata = { title: "ROADS: Roadside Obstruction Analysis and Detection System", description: "Civic obstruction field audit workspace" };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" className={fontVariables}><body className="min-h-screen bg-paper text-ink font-sans antialiased">{children}<Toaster /></body></html>;
}
