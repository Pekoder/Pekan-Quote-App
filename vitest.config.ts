import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    // Integration tests share one database, so run files sequentially.
    fileParallelism: false,
    // Tests are written against two-hour slots; the app default is five.
    env: { WKQ_SILENT_LOGS: "true", RELEASE_INTERVAL_HOURS: "2" },
  },
});
