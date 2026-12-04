"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const ITEMS = [
  { href: "/", label: "Play", icon: "M5 3.5v17l14-8.5z", match: (p: string) => p === "/" },
  { href: "/catch-up", label: "Catch up", icon: "M3 12a9 9 0 1 0 2.6-6.4M3 4v4.5h4.5M12 7.5V12l3 2", match: (p: string) => p.startsWith("/catch-up") },
  { href: "/quizzes", label: "Archive", icon: "M4 5h16M4 5v14h16V5M9 10h6", match: (p: string) => p.startsWith("/quizzes") },
  { href: "/history", label: "History", icon: "M4 20V11M10 20V5M16 20v-6M21 20H3", match: (p: string) => p.startsWith("/history") || p.startsWith("/results") },
  { href: "/settings", label: "Profile", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0", match: (p: string) => p.startsWith("/settings") || p.startsWith("/sign") },
];

/** Count of released quizzes this player hasn't answered yet; refreshed on every navigation. */
export function useMissedCount(pathname: string): number {
  const [missed, setMissed] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/catchup", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { missed: 0 }))
      .then((d: { missed?: number }) => live && setMissed(d.missed ?? 0))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pathname]);
  return missed;
}

/** App-style tab bar on phones. Hidden on larger screens and while taking a quiz. */
export function BottomNav() {
  const pathname = usePathname();
  const missed = useMissedCount(pathname);
  if (pathname.startsWith("/quiz/") || pathname.startsWith("/admin")) return null;
  return (
    <nav
      aria-label="Primary"
      className="on-dark fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-navy pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      <ul className="grid grid-cols-5">
        {ITEMS.map((item) => {
          const active = item.match(pathname);
          const badge = item.href === "/catch-up" && missed > 0 ? missed : 0;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                aria-label={badge ? `${item.label}, ${badge} missed ${badge === 1 ? "quiz" : "quizzes"}` : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${active ? "text-white" : "text-sky/70"}`}
              >
                <span className="relative">
                  <svg aria-hidden viewBox="0 0 24 24" className={`h-6 w-6 ${active ? "text-coral" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d={item.icon} fill={item.label === "Play" && active ? "currentColor" : "none"} />
                  </svg>
                  {badge > 0 && (
                    <span aria-hidden className="absolute -right-2.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-coral px-1 text-[10px] font-extrabold leading-none text-navy ring-2 ring-navy">
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
