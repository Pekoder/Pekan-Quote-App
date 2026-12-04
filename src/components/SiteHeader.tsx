import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";

export async function SiteHeader() {
  const user = await getCurrentUser();
  return (
    <header className="on-dark sticky top-0 z-40 bg-navy text-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2.5 sm:py-3">
        <Link href="/" className="flex min-w-0 items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={34} height={34} className="shrink-0 rounded-lg" />
          <span className="truncate font-display text-[17px] font-bold leading-none tracking-tight sm:text-lg">
            World Knowledge <span className="text-coral">Quiz</span>
          </span>
        </Link>
        <nav aria-label="Main" className="flex shrink-0 items-center gap-1 text-sm font-semibold sm:gap-2">
          <Link href="/catch-up" className="hidden rounded-lg px-3 py-2 hover:bg-white/10 sm:inline-block">Catch up</Link>
          <Link href="/quizzes" className="hidden rounded-lg px-3 py-2 hover:bg-white/10 sm:inline-block">Archive</Link>
          <Link href="/history" className="hidden rounded-lg px-3 py-2 hover:bg-white/10 sm:inline-block">History</Link>
          {user?.isAdmin && <Link href="/admin" className="rounded-lg px-2.5 py-2 hover:bg-white/10 sm:px-3">Admin</Link>}
          {user ? (
            <Link href="/settings" className="flex items-center rounded-full p-0.5 hover:bg-white/10" aria-label={`Profile and settings for ${user.displayName}`}>
              <span aria-hidden className="grid h-8 w-8 place-items-center rounded-full bg-coral font-display font-bold text-navy">
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
            </Link>
          ) : (
            <Link href="/signin" className="whitespace-nowrap rounded-full bg-white px-4 py-2 text-navy hover:bg-sky">Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
