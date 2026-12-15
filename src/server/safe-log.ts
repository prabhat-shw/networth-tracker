/**
 * What an error may say in the server log (#338, ADR-0126). A failed query's message carries
 * its parameters (an email, a session token, an IP), Postgres and SMTP messages quote values
 * back, and Next.js prints an uncaught error whole. So a message is never logged unless it is
 * a `ConfigError`: only the type, the codes, the query text with `$1` placeholders, and where
 * in the code it happened.
 */
import { DrizzleQueryError } from "drizzle-orm";

/** A setup mistake. Its message is a fixed sentence of ours, so it may be logged. */
export class ConfigError extends Error {
  override name = "ConfigError";
}

const MAX_QUERY_CHARS = 500;
const MAX_FRAMES = 8;
/** Error codes are short words (`ECONNREFUSED`, `23505`, `EAUTH`); anything else is dropped. */
const CODE = /^[A-Za-z0-9_]{1,40}$/;

const code = (e: unknown): string | undefined => {
  const c = (e as { code?: unknown } | null | undefined)?.code;
  return typeof c === "string" && CODE.test(c) ? c : undefined;
};

/** The stack's own lines only: the message above them can hold anything. */
function frames(e: Error): string[] {
  const stack = e.stack ?? "";
  const at = stack.startsWith(`${e.name}: ${e.message}`)
    ? stack.slice(e.name.length + 2 + e.message.length)
    : stack.startsWith(`Error: ${e.message}`)
      ? stack.slice(7 + e.message.length)
      : "";
  return at
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("at "))
    .slice(0, MAX_FRAMES);
}

export interface SafeError {
  error: string;
  code?: string;
  message?: string;
  query?: string;
  at?: string[];
}

export function describeError(e: unknown): SafeError {
  if (!(e instanceof Error)) return { error: typeof e };
  // Not `constructor.name`: the production build shortens class names.
  const kind = e instanceof DrizzleQueryError ? "DrizzleQueryError" : e.name;
  const out: SafeError = { error: CODE.test(kind) ? kind : "Error" };
  const c = code(e) ?? code(e.cause);
  if (c) out.code = c;
  if (e instanceof ConfigError) out.message = e.message;
  if (e instanceof DrizzleQueryError)
    out.query = e.query.slice(0, MAX_QUERY_CHARS);
  const at = frames(e);
  if (at.length > 0) out.at = at;
  return out;
}

const write = (line: object) => console.error(JSON.stringify(line));

/**
 * Wraps a route handler: an error it throws is logged by `describeError` and answered with a
 * plain 500, so Next.js never sees it. Every route that touches the database uses this.
 */
export function safeRoute<A extends unknown[]>(
  handler: (request: Request, ...rest: A) => Response | Promise<Response>,
): (request: Request, ...rest: A) => Promise<Response> {
  return async (request, ...rest) => {
    try {
      return await handler(request, ...rest);
    } catch (e) {
      write({ event: "route-error", ...describeError(e) });
      return Response.json(
        { error: "server error" },
        { status: 500, headers: { "cache-control": "no-store" } },
      );
    }
  };
}

/** A sign-in mail that could not be sent. The person asking isn't told (ADR-0127). */
export const logMailFailure = (e: unknown) =>
  write({ event: "mail-failed", ...describeError(e) });

/**
 * Better Auth's `logger.log`. It passes errors as extra arguments, and for some database
 * errors passes the message itself, parameters included, so those are cut from the text.
 */
export function authLog(
  level: "debug" | "info" | "warn" | "error",
  message: unknown,
  ...args: unknown[]
): void {
  const text = String(message);
  write({
    event: "auth-log",
    level,
    message: text.startsWith("Failed query:")
      ? text.split("\nparams:")[0].slice(0, MAX_QUERY_CHARS)
      : text,
    errors: args.filter((a) => a instanceof Error).map(describeError),
  });
}
