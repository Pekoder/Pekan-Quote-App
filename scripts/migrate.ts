/* Apply SQL migrations in db/migrations in filename order. Usage: npm run db:migrate */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { closePool, pool } from "../src/lib/db";
import { ensureRuntimeSchema } from "../src/lib/schema";

export async function migrate() {
  const dir = join(process.cwd(), "db", "migrations");
  const client = await pool().connect();
  try {
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    await client.query("SELECT pg_advisory_lock(727272)");
    const applied = new Set((await client.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      if (applied.has(file)) continue;
      await client.query("BEGIN");
      try {
        await client.query(readFileSync(join(dir, file), "utf8"));
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        console.log(`applied ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(727272)").catch(() => {});
    client.release();
  }
  await ensureRuntimeSchema(true);
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  migrate()
    .then(() => console.log("migrations up to date"))
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(closePool);
}
