import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";

export async function SiteHeader() {
  const user = await getCurrentUser();
  return (
    <header className="on-dark bg-navy text-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-2.5 font-bold tracking-tight">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={36} height={36} className="rounded-lg" />
          <span className="text-base leading-tight sm:text-lg">
            World Knowledge <span className="text-sun">Quiz</span>
          </span>
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1 text-sm font-medium sm:gap-2">
          <Link href="/quizzes" className="hidden rounded-lg px-3 py-2 hover:bg-white/10 sm:inline-block">Archive</Link>
          <Link href="/history" className="rounded-lg px-3 py-2 hover:bg-white/10">History</Link>
          {user?.isAdmin && <Link href="/admin" className="rounded-lg px-3 py-2 hover:bg-white/10">Admin</Link>}
          {user ? (
            <Link href="/settings" className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/10" aria-label={`Profile and settings for ${user.displayName}`}>
              <span aria-hidden className="grid h-8 w-8 place-items-center rounded-full bg-sun font-bold text-navy">
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
            </Link>
          ) : (
            <Link href="/signin" className="whitespace-nowrap rounded-lg bg-white/10 px-3 py-2 hover:bg-white/20">Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
