import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <p className="text-5xl" aria-hidden>🧭</p>
      <h1 className="mt-4 text-2xl font-extrabold">We couldn&apos;t find that</h1>
      <p className="mt-2 text-muted">The page or quiz you&apos;re looking for isn&apos;t available.</p>
      <Link href="/" className="btn-primary mt-6">Go to the current quiz</Link>
    </div>
  );
}
