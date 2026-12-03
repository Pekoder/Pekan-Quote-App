const STYLES: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700",
  in_review: "bg-amber-100 text-amber-800",
  approved: "bg-blue-100 text-blue-800",
  published: "bg-good-bg text-good",
  retired: "bg-slate-200 text-slate-600",
  pending: "bg-amber-100 text-amber-800",
  missed: "bg-bad-bg text-bad",
  sent: "bg-good-bg text-good",
  failed: "bg-bad-bg text-bad",
  expired: "bg-slate-200 text-slate-600",
  retry: "bg-amber-100 text-amber-800",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${STYLES[status] ?? "bg-slate-100"}`}>
      {status.replace("_", " ")}
    </span>
  );
}
