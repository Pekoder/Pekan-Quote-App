import Link from "next/link";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin(); // server-side authorization for every admin page
  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <nav aria-label="Admin" className="mb-6 flex flex-wrap gap-2 text-sm font-semibold">
        <Link href="/admin" className="rounded-lg bg-white px-3 py-2 shadow-sm hover:bg-slate-50">Dashboard &amp; schedule</Link>
        <Link href="/admin/notifications" className="rounded-lg bg-white px-3 py-2 shadow-sm hover:bg-slate-50">Delivery logs</Link>
      </nav>
      {children}
    </div>
  );
}
