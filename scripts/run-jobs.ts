/*
 * Run the publisher + notification queue once (for system cron / managed schedulers),
 * or forever with --loop (a standalone worker process).
 *   npm run jobs          # one pass
 *   npm run jobs -- --loop
 */
import { closePool } from "../src/lib/db";
import { runJobs } from "../src/lib/jobs";

async function main() {
  const loop = process.argv.includes("--loop");
  do {
    try {
      const result = await runJobs();
      console.log(JSON.stringify({ ts: new Date().toISOString(), ...result }));
    } catch (err) {
      console.error(err);
      if (!loop) process.exitCode = 1;
    }
    if (loop) await new Promise((r) => setTimeout(r, 30_000));
  } while (loop);
  await closePool();
}

main();
