import Link from "next/link";
import { redirect } from "next/navigation";
import { signUp } from "@/app/actions/auth";
import { AuthForm } from "@/components/AuthForm";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Create account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = "/" } = await searchParams;
  if (await getCurrentUser()) redirect("/");
  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <h1 className="text-3xl font-extrabold">Create your account</h1>
      <p className="mb-6 mt-1 text-muted">Free. Quizzes you&apos;ve already played on this device come with you.</p>
      <AuthForm mode="signup" action={signUp} next={next} />
      <p className="mt-4 text-center text-xs text-muted">
        By creating an account you agree to how we handle data in our <Link href="/privacy" className="underline">privacy notice</Link>.
      </p>
    </div>
  );
}
