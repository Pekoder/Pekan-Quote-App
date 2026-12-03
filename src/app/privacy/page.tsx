export const metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-2xl space-y-5 px-4 py-8 leading-relaxed [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-bold [&_li]:ml-5 [&_li]:list-disc">
      <h1 className="text-3xl font-extrabold">Privacy notice</h1>
      <p className="text-muted">We collect only what we need to run the quiz.</p>

      <h2>What we store</h2>
      <ul>
        <li><strong>Account (optional):</strong> display name, email, a securely hashed password (never the password itself) and your timezone, used to calculate daily streaks.</li>
        <li><strong>Guest play:</strong> a random identifier in a cookie on your device, so your results and history work without an account.</li>
        <li><strong>Quiz attempts:</strong> which answers you chose and your score, so we can show results, history and streaks.</li>
        <li><strong>Notification subscriptions:</strong> if you turn on alerts, your browser gives us a push address and encryption keys. We use these only to tell you a new quiz is ready.</li>
      </ul>

      <h2>Notifications</h2>
      <p>
        Alerts are strictly opt-in. We explain what they are before your browser asks for permission and won&apos;t keep asking if you say no.
        You can turn alerts off at any time in Settings or in your browser. We send at most one alert per new quiz (up to every two hours).
      </p>

      <h2>Analytics</h2>
      <p>
        We record anonymous product events (for example &quot;quiz started&quot;, &quot;notification opened&quot;) without your name, email or
        individual answers, to understand whether the product works. Event data is kept for up to 13 months.
      </p>

      <h2>Your controls</h2>
      <ul>
        <li>Turn notifications off for one device or your whole account in Settings.</li>
        <li>Delete your account — and with it your history and subscriptions — at any time from Settings.</li>
        <li>Clear this site&apos;s cookies to remove guest data from your device.</li>
      </ul>

      <h2>Sharing</h2>
      <p>We don&apos;t sell your data. Shared results contain only the quiz name and score, never your account details.</p>
    </article>
  );
}
