import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { ClientBoot } from "@/components/ClientBoot";
import { SiteHeader } from "@/components/SiteHeader";
import { intervalLabel } from "@/lib/config";
import "@fontsource-variable/manrope";
import "@fontsource-variable/outfit";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: `World Knowledge Quiz — a new challenge ${intervalLabel()}`, template: "%s · World Knowledge Quiz" },
  description: `A fresh general-knowledge quiz ${intervalLabel()}. Learn something new about the world, one question at a time.`,
  applicationName: "World Knowledge Quiz",
  appleWebApp: { capable: true, title: "World Quiz", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/180" },
};

export const viewport: Viewport = {
  themeColor: "#050f2a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] sm:pb-0">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" className="flex-1">
          {children}
        </main>
        <footer className="border-t border-line bg-white">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted">
            <p>World Knowledge Quiz · New quiz {intervalLabel()} · Some questions from <a href="https://opentdb.com" className="underline hover:text-ink" rel="noopener">Open Trivia DB</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/" className="underline hover:text-ink" rel="noopener license">CC BY-SA 4.0</a>)</p>
            <nav aria-label="Footer" className="flex gap-4">
              <Link href="/catch-up" className="hover:text-ink">Catch up</Link>
              <Link href="/quizzes" className="hover:text-ink">Archive</Link>
              <Link href="/privacy" className="hover:text-ink">Privacy</Link>
            </nav>
          </div>
        </footer>
        <BottomNav />
        <ClientBoot />
      </body>
    </html>
  );
}
