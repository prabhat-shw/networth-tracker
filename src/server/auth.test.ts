import { createServer } from "node:net";
import { passkey as passkeyPlugin } from "@better-auth/passkey";
import { memoryAdapter } from "better-auth/adapters/memory";
import { getAuthTables } from "better-auth/db";
import { emailOTP } from "better-auth/plugins/email-otp";
import { getTableColumns, type Table } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { emailHash as scriptEmailHash } from "../../scripts/invite.mjs";
import {
  createAuth,
  LINK_TTL_S,
  RATE_LIMITS,
  signInLink,
  smtpMailer,
  smtpOptions,
} from "./auth";
import * as schema from "./db/schema";
import { emailHash, type InviteStore, normaliseEmail } from "./invites";

const ORIGIN = "https://nwt.example";
const INVITED = "Asha@Example.com";

function setup() {
  const invited = new Set([normaliseEmail(INVITED)]);
  const consumed: string[] = [];
  const invites: InviteStore = {
    isInvited: async (e) => invited.has(normaliseEmail(e)),
    consume: async (e) => {
      invited.delete(normaliseEmail(e));
      consumed.push(normaliseEmail(e));
    },
    // The bootstrap claim is covered against Postgres (auth.pg.test.ts).
    mayBootstrap: async () => false,
    claimOwner: async () => false,
  };
  const mail: { to: string; otp: string; link: string }[] = [];
  const db: Record<string, unknown[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
    passkey: [],
    rateLimit: [],
  };
  const auth = createAuth({
    database: memoryAdapter(db),
    invites,
    sendMail: async (to, _s, text) => {
      mail.push({
        to,
        otp: /\b(\d{6})\b/.exec(text)?.[1] ?? "",
        link: /#link=(\S+)/.exec(text)?.[1] ?? "",
      });
    },
    origin: ORIGIN,
    secret: "test-secret-test-secret-test-secret-32",
    rateLimitStorage: "memory",
  });
  let ip = 1;
  const post = (path: string, body: unknown, from = `10.0.0.${ip++}`) =>
    auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: ORIGIN,
          "x-forwarded-for": from,
        },
        body: JSON.stringify(body),
      }),
    );
  const sendOtp = (email: string, from?: string) =>
    post("/email-otp/send-verification-otp", { email, type: "sign-in" }, from);
  const signIn = (email: string, otp: string) =>
    post("/sign-in/email-otp", { email, otp });
  const sendLink = (email: string, from?: string) =>
    post("/sign-in/magic-link", { email }, from);
  const openLink = (token: string, from = `10.1.0.${ip++}`) =>
    auth.handler(
      new Request(`${ORIGIN}/api/auth/magic-link/verify?token=${token}`, {
        headers: { origin: ORIGIN, "x-forwarded-for": from },
      }),
    );
  return {
    db,
    mail,
    invited,
    consumed,
    post,
    sendOtp,
    signIn,
    sendLink,
    openLink,
  };
}

describe("invite-only sign-in", () => {
  it("an invited address gets a code, signs in, and the invite is consumed", async () => {
    const t = setup();
    expect((await t.sendOtp(INVITED)).status).toBe(200);
    expect(t.mail).toHaveLength(1);

    const res = await t.signIn(INVITED, t.mail[0].otp);
    expect(res.status).toBe(200);
    expect(t.db.user).toHaveLength(1);
    expect(t.consumed).toEqual([normaliseEmail(INVITED)]);

    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/__Secure-/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("an uninvited address gets the same answer, no mail and no account", async () => {
    const t = setup();
    const res = await t.sendOtp("stranger@example.com");
    expect(res.status).toBe(200);
    expect(t.mail).toHaveLength(0);
    expect((await t.signIn("stranger@example.com", "123456")).ok).toBe(false);
    expect(t.db.user).toHaveLength(0);
  });

  it("the account is refused if the invite is gone by the time the code is used", async () => {
    const t = setup();
    await t.sendOtp(INVITED);
    t.invited.clear();
    const res = await t.signIn(INVITED, t.mail[0].otp);
    expect(res.status).toBe(403);
    expect(t.db.user).toHaveLength(0);
  });

  it("offers no open sign-up path", async () => {
    const t = setup();
    const signUp = await t.post("/sign-up/email", {
      email: "x@example.com",
      password: "password123456",
      name: "x",
    });
    expect(signUp.ok).toBe(false);
    const passkeyReg = await t.post("/passkey/generate-register-options", {});
    expect(passkeyReg.ok).toBe(false);
    expect(t.db.user).toHaveLength(0);
  });
});

describe("rate limiting", () => {
  it("throttles OTP requests per client", async () => {
    const t = setup();
    const { max } = RATE_LIMITS["/email-otp/send-verification-otp"];
    for (let i = 0; i < max; i++)
      expect((await t.sendOtp(INVITED, "10.9.9.9")).status).toBe(200);
    expect((await t.sendOtp(INVITED, "10.9.9.9")).status).toBe(429);
  });
});

describe("schema", () => {
  it("Drizzle tables carry exactly Better Auth's fields", () => {
    const expected = getAuthTables({
      rateLimit: { enabled: true, storage: "database" },
      plugins: [
        emailOTP({ sendVerificationOTP: async () => {} }),
        passkeyPlugin(),
      ],
    });
    const tables: Record<string, Table> = schema;
    for (const [model, def] of Object.entries(expected)) {
      const cols = Object.keys(getTableColumns(tables[model])).sort();
      expect(cols, model).toEqual(["id", ...Object.keys(def.fields)].sort());
    }
  });

  it("invites hash the normalised address the same way as the CLI", async () => {
    const a = await emailHash(" Asha@EXAMPLE.com ");
    expect(a).toEqual(await emailHash("asha@example.com"));
    expect(await scriptEmailHash(" Asha@EXAMPLE.com ")).toEqual(a);
  });
});

describe("magic link (ADR-0039)", () => {
  it("mails an invited address a fragment link that signs in once", async () => {
    const t = setup();
    expect((await t.sendLink(INVITED)).status).toBe(200);
    expect(t.mail).toHaveLength(1);
    const token = decodeURIComponent(t.mail[0].link);
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(signInLink(`${ORIGIN}/ignored`, "a b")).toBe(
      `${ORIGIN}/#link=a%20b`,
    );

    const res = await t.openLink(t.mail[0].link);
    expect(res.status).toBe(200);
    expect(await res.json()).toHaveProperty("session");
    expect(res.headers.get("set-cookie") ?? "").toMatch(/HttpOnly/i);
    expect(t.db.user).toHaveLength(1);
    expect(t.consumed).toEqual([normaliseEmail(INVITED)]);

    // One use only; the stored token is hashed, never the token itself.
    const again = await t.openLink(t.mail[0].link);
    expect(again.status).toBe(302);
    expect(again.headers.get("location")).toMatch(/error=INVALID_TOKEN/);
    expect(JSON.stringify(t.db.verification)).not.toContain(token);
  });

  it("an uninvited address gets the same answer, no mail and no account", async () => {
    const t = setup();
    const res = await t.sendLink("stranger@example.com");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: true });
    expect(t.mail).toHaveLength(0);
    expect(t.db.user).toHaveLength(0);
  });

  it("refuses the account if the invite is gone when the link is opened", async () => {
    const t = setup();
    expect((await t.sendLink(INVITED, "10.7.7.1")).status).toBe(200);
    t.invited.clear();
    const res = await t.openLink(t.mail[0].link);
    expect(res.ok).toBe(false);
    expect(res.headers.get("set-cookie") ?? "").not.toMatch(/session_token/);
    expect(t.db.user).toHaveLength(0);
  });

  it("expires after LINK_TTL_S and throttles link requests per client", async () => {
    const t = setup();
    expect((await t.sendLink(INVITED, "10.7.7.2")).status).toBe(200);
    const [row] = t.db.verification as { expiresAt: Date }[];
    const ttl = (row.expiresAt.getTime() - Date.now()) / 1000;
    expect(ttl).toBeGreaterThan(LINK_TTL_S - 5);
    expect(ttl).toBeLessThanOrEqual(LINK_TTL_S);

    const { max } = RATE_LIMITS["/sign-in/magic-link"];
    for (let i = 0; i < max; i++)
      expect((await t.sendLink(INVITED, "10.8.8.8")).status).toBe(200);
    expect((await t.sendLink(INVITED, "10.8.8.8")).status).toBe(429);
  });
});

describe("mail transport (ADR-0125)", () => {
  it("requires TLS for every mail server but one on this machine", () => {
    for (const port of ["587", "465", "25", undefined])
      expect(
        smtpOptions({ SMTP_HOST: "smtp.example.com", SMTP_PORT: port }),
      ).toMatchObject({ requireTLS: true, secure: port === "465" });
    expect(smtpOptions({ SMTP_HOST: "127.0.0.1" }).requireTLS).toBe(false);
  });

  it("sends neither the password nor the mail when the server offers no TLS", async () => {
    const seen: string[] = [];
    const server = createServer((socket) => {
      socket.on("error", () => {});
      socket.write("220 plain\r\n");
      socket.on("data", (d) => {
        seen.push(d.toString());
        const hello = /^EHLO/i.test(d.toString());
        socket.write(hello ? "250-plain\r\n250 AUTH PLAIN\r\n" : "502 no\r\n");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.2", r));
    const { port } = server.address() as { port: number };
    const send = smtpMailer({
      NODE_ENV: "test",
      // Loopback, but not one of the exempt spellings, so TLS is required.
      SMTP_HOST: "127.0.0.2",
      SMTP_PORT: String(port),
      SMTP_USER: "user",
      SMTP_PASS: "pass",
      SMTP_FROM: "a@example.test",
    });
    try {
      await expect(
        send("b@example.test", "x", "code 123456"),
      ).rejects.toThrow();
    } finally {
      server.close();
    }
    expect(seen.join("")).toMatch(/STARTTLS/);
    expect(seen.join("")).not.toMatch(/AUTH|123456/);
  });
});

describe("sign-in mail in the background (ADR-0127)", () => {
  it("answers before it looks at the address or sends anything", async () => {
    const jobs: (() => Promise<void>)[] = [];
    const looked: string[] = [];
    const db = {
      user: [],
      session: [],
      account: [],
      verification: [],
      passkey: [],
      rateLimit: [],
    };
    const auth = createAuth({
      database: memoryAdapter(db),
      invites: {
        isInvited: async (e) => {
          looked.push(e);
          return true;
        },
        consume: async () => {},
        mayBootstrap: async () => false,
        claimOwner: async () => false,
      },
      sendMail: async () => {
        throw new Error(`550 <${INVITED}> unknown`);
      },
      origin: ORIGIN,
      secret: "test-secret-test-secret-test-secret-00",
      rateLimitStorage: "memory",
      background: (job) => void jobs.push(job),
    });
    for (const [path, body] of [
      ["email-otp/send-verification-otp", { type: "sign-in" }],
      ["sign-in/magic-link", {}],
    ] as const) {
      const res = await auth.handler(
        new Request(`${ORIGIN}/api/auth/${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ email: INVITED, ...body }),
        }),
      );
      expect(res.status).toBe(200);
    }
    expect(looked).toEqual([]);
    expect(jobs).toHaveLength(2);

    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const job of jobs) await job(); // a failed mail is logged, never thrown
    expect(looked).toHaveLength(2);
    expect(logged).toHaveBeenCalledTimes(2);
    expect(String(logged.mock.calls[0])).toContain("mail-failed");
    expect(String(logged.mock.calls[0]).toLowerCase()).not.toContain(
      INVITED.toLowerCase(),
    );
    logged.mockRestore();
  });
});
