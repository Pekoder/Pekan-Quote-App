import Link from "next/link";
import { signOut } from "@/app/actions/auth";
import { DeleteAccountForm, ProfileForm } from "@/components/ProfileForms";
import { PushSettings } from "@/components/PushSettings";
import { getCurrentUser } from "@/lib/auth";
import { vapidPublicKey } from "@/lib/push";

export const dynamic = "force-dynamic";
export const metadata = { title: "Profile & settings" };

export default async function SettingsPage() {
  const user = await getCurrentUser();
  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <h1 className="text-3xl font-extrabold">Profile &amp; settings</h1>

      <section className="card" aria-labelledby="notif-h">
        <h2 id="notif-h" className="mb-4 text-lg font-bold">Notifications</h2>
        <PushSettings vapidKey={vapidPublicKey()} accountAlerts={user ? user.quizAlerts : null} />
      </section>

      {user ? (
        <>
          <section className="card" aria-labelledby="profile-h">
            <h2 id="profile-h" className="mb-4 text-lg font-bold">Account</h2>
            <ProfileForm displayName={user.displayName} email={user.email} timezone={user.timezone} zones={Intl.supportedValuesOf("timeZone")} />
          </section>

          <section className="card flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Sign out</h2>
              <p className="text-sm text-muted">Signed in as {user.email}</p>
            </div>
            <form action={signOut}>
              <button className="btn-ghost">Sign out</button>
            </form>
          </section>

          <section className="card" aria-labelledby="privacy-h">
            <h2 id="privacy-h" className="text-lg font-bold">Privacy</h2>
            <p className="mb-4 mt-1 text-sm text-muted">
              Read how we use your data in our <Link href="/privacy" className="underline">privacy notice</Link>.
            </p>
            <DeleteAccountForm />
          </section>
        </>
      ) : (
        <section className="card">
          <h2 className="text-lg font-bold">You&apos;re playing as a guest</h2>
          <p className="mt-1 text-muted">Sign in to sync your history and streak across devices.</p>
          <div className="mt-4 flex gap-2">
            <Link href="/signin?next=/settings" className="btn-primary">Sign in</Link>
            <Link href="/signup?next=/settings" className="btn-ghost">Create account</Link>
          </div>
        </section>
      )}
    </div>
  );
}
