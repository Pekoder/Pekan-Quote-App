export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.ENABLE_INTERNAL_SCHEDULER === "true") {
    const { startInternalScheduler } = await import("./lib/jobs");
    startInternalScheduler();
  }
}
