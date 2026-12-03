/** Minimal structured (JSON-lines) logger — pipe stdout to your log platform. */
type Level = "info" | "warn" | "error";

function emit(level: Level, event: string, data: Record<string, unknown> = {}) {
  if (process.env.WKQ_SILENT_LOGS === "true") return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...data });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  info: (event: string, data?: Record<string, unknown>) => emit("info", event, data),
  warn: (event: string, data?: Record<string, unknown>) => emit("warn", event, data),
  error: (event: string, data?: Record<string, unknown>) => emit("error", event, data),
};
