"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/", label: "Play", icon: "M5 3.5v17l14-8.5z", match: (p: string) => p === "/" },
  { href: "/quizzes", label: "Archive", icon: "M4 5h16M4 5v14h16V5M9 10h6", match: (p: string) => p.startsWith("/quizzes") },
  { href: "/history", label: "History", icon: "M12 7v5l3 2M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9z", match: (p: string) => p.startsWith("/history") || p.startsWith("/results") },
  { href: "/settings", label: "Profile", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0", match: (p: string) => p.startsWith("/settings") || p.startsWith("/sign") },
];

/** App-style tab bar on phones. Hidden on larger screens and while taking a quiz. */
export function BottomNav() {
  const pathname = usePathname();
  if (pathname.startsWith("/quiz/") || pathname.startsWith("/admin")) return null;
  return (
    <nav
      aria-label="Primary"
      className="on-dark fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-navy pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      <ul className="grid grid-cols-4">
        {ITEMS.map((item) => {
          const active = item.match(pathname);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${active ? "text-white" : "text-sky/70"}`}
              >
                <svg aria-hidden viewBox="0 0 24 24" className={`h-6 w-6 ${active ? "text-coral" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={item.icon} fill={item.label === "Play" && active ? "currentColor" : "none"} />
                </svg>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
