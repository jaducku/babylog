import { sql } from "./db.js";

export type Outcome = "ok" | "user_error" | "rejected" | "server_error";

/**
 * Per-request record of one tool call. Holds only metadata: never the
 * arguments, the result or an error message, which can contain user data.
 */
export class CallAudit {
  private written = false;
  private readonly start = Date.now();

  constructor(
    private readonly userId: string,
    readonly tool: string,
    private readonly client: string | null,
  ) {}

  record(outcome: Outcome, errorCode: string | null = null): void {
    if (this.written) return;
    this.written = true;
    const duration = Date.now() - this.start;
    sql`
      insert into tool_calls (user_id, tool, outcome, error_code, duration_ms, client)
      values (${this.userId}, ${this.tool.slice(0, 64)}, ${outcome}, ${errorCode}, ${duration}, ${this.client})
    `.catch((err) => logError("audit insert failed", err));
  }
}

/** The client name from a User-Agent, trimmed to something useful and short. */
export function clientName(userAgent: string | undefined): string | null {
  if (!userAgent) return null;
  return userAgent.split(/[\s(]/)[0]!.slice(0, 64) || null;
}

/**
 * Log an error without anything that could carry user data: postgres.js errors
 * have `query`, `parameters` and `detail`, which we leave out.
 */
export function logError(context: string, err: unknown): void {
  const e = err as { name?: string; code?: string; message?: string; stack?: string };
  const where = e.stack?.split("\n").slice(1, 4).map((l) => l.trim()).join(" | ");
  console.error(JSON.stringify({ level: "error", context, name: e.name, code: e.code, where }));
}

/** Drop tool call history older than 90 days, now and then every 6 hours. */
export function startRetention(): void {
  const purge = () =>
    sql`delete from tool_calls where at < now() - interval '90 days'`.catch((err) => logError("retention", err));
  void purge();
  setInterval(purge, 6 * 60 * 60_000).unref();
}
