import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ClientBoot } from "@/components/ClientBoot";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "World Knowledge Quiz — a new challenge every two hours", template: "%s · World Knowledge Quiz" },
  description: "A fresh general-knowledge quiz every two hours. Learn something new about the world, one question at a time.",
  applicationName: "World Knowledge Quiz",
  appleWebApp: { capable: true, title: "World Quiz", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/180" },
};

export const viewport: Viewport = {
  themeColor: "#0b1d4a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" className="flex-1">
          {children}
        </main>
        <footer className="border-t border-line bg-white">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted">
            <p>World Knowledge Quiz · New quiz every two hours (00:00, 02:00, 04:00 … UTC)</p>
            <nav aria-label="Footer" className="flex gap-4">
              <Link href="/quizzes" className="hover:text-ink">Archive</Link>
              <Link href="/privacy" className="hover:text-ink">Privacy</Link>
            </nav>
          </div>
        </footer>
        <ClientBoot />
      </body>
    </html>
  );
}
