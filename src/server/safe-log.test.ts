import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { BetterAuthOptions } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { DrizzleQueryError } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createAuth } from "./auth";
import { readText } from "./body";
import { authLog, ConfigError, describeError, safeRoute } from "./safe-log";

const EMAIL = "secret.person@example.com";
const TOKEN = "SESSIONTOKEN123";
const QUERY = 'select "id" from "user" where "email" = $1';
const queryError = () =>
  new DrizzleQueryError(
    QUERY,
    [EMAIL, TOKEN, `\n at ${EMAIL}`],
    Object.assign(new Error(`invalid input: "${EMAIL}"`), {
      code: "22P02",
      detail: EMAIL,
    }),
  );

let logged: string[];
beforeEach(() => {
  logged = [];
  for (const m of ["error", "warn", "info", "log"] as const)
    vi.spyOn(console, m).mockImplementation((...a) => {
      logged.push(a.map(String).join(" "));
    });
});
afterEach(() => vi.restoreAllMocks());
const log = () => logged.join("\n");
const clean = () => {
  expect(log()).not.toContain(EMAIL);
  expect(log()).not.toContain(TOKEN);
};

it("logs a failed query without its parameters and answers a plain 500", async () => {
  const res = await safeRoute(() => {
    throw queryError();
  })(new Request("http://x/"));
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: "server error" });
  clean();
  const line = JSON.parse(logged[0]);
  expect(line).toMatchObject({
    event: "route-error",
    error: "DrizzleQueryError",
    code: "22P02",
    query: QUERY,
  });
  expect(line.at[0]).toMatch(/^at /);
});

it("logs other errors by type and code, and only our own setup messages", () => {
  const smtp = Object.assign(new Error(`550 <${EMAIL}> unknown`), {
    code: "EENVELOPE",
  });
  expect(describeError(smtp)).toMatchObject({
    error: "Error",
    code: "EENVELOPE",
  });
  expect(JSON.stringify(describeError(smtp))).not.toContain(EMAIL);
  expect(describeError(EMAIL)).toEqual({ error: "string" });
  expect(describeError(new ConfigError("SMTP is not configured")).message).toBe(
    "SMTP is not configured",
  );
});

it("cuts parameters from what Better Auth logs", () => {
  const e = queryError();
  authLog("error", e.message);
  authLog("error", "Failed to run background task:", e, { email: EMAIL });
  clean();
  expect(log()).toContain("Failed to run background task:");
});

it("a sign-in request with a failing database logs no account data", async () => {
  const adapter = memoryAdapter({
    user: [],
    session: [],
    account: [],
    verification: [],
    passkey: [],
    rateLimit: [],
  });
  const auth = createAuth({
    database: (options: BetterAuthOptions) => ({
      ...adapter(options),
      create: async () => {
        throw queryError();
      },
      findOne: async () => {
        throw queryError();
      },
    }),
    invites: {
      isInvited: async () => true,
      consume: async () => {},
      mayBootstrap: async () => false,
      claimOwner: async () => false,
    },
    sendMail: async () => {},
    origin: "https://nwt.example",
    secret: "test-secret-test-secret-test-secret-00",
    rateLimitStorage: "memory",
  });
  const res = await safeRoute((r) => auth.handler(r))(
    new Request(
      "https://nwt.example/api/auth/email-otp/send-verification-otp",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://nwt.example",
        },
        body: JSON.stringify({ email: EMAIL, type: "sign-in" }),
      },
    ),
  );
  expect(res.status).toBe(500);
  expect(logged.map((l) => JSON.parse(l).event)).toContain("route-error");
  clean();
});

it("every API route is wrapped, except the two that can't leak", () => {
  const root = join(process.cwd(), "src/app/api");
  const bare = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith("route.ts"))
    .filter((f) => !readFileSync(join(root, f), "utf8").includes("safeRoute("))
    .map((f) => f.replaceAll("\\", "/"));
  expect(bare.sort()).toEqual(["health/route.ts", "version/route.ts"]);
});

it("stops reading a body at the cap when there is no Content-Length", async () => {
  let pulled = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(c) {
      pulled++;
      c.enqueue(new Uint8Array(1024).fill(97));
    },
  });
  const request = new Request("http://x/", {
    method: "POST",
    body: endless,
    duplex: "half",
  } as RequestInit);
  expect(request.headers.get("content-length")).toBeNull();
  expect(await readText(request, 4096)).toBeNull();
  expect(pulled).toBeLessThan(10);

  const post = (body: string) =>
    new Request("http://x/", { method: "POST", body });
  expect(await readText(post("é₹".repeat(10)), 50)).toBe("é₹".repeat(10));
  expect(await readText(post("é₹".repeat(10)), 49)).toBeNull();
});
