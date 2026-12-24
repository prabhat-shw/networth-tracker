import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "@/proxy";
import {
  COMMON_HEADERS,
  pageCsp,
  RESOURCE_CSP,
  SW_CSP,
} from "./security-headers";

const parse = (csp: string) =>
  new Map(
    csp.split("; ").map((d) => {
      const [name, ...values] = d.split(" ");
      return [name, values] as const;
    }),
  );

describe("security headers (ADR-0122)", () => {
  it("names no origin but our own in any policy", () => {
    for (const csp of [pageCsp("abc"), RESOURCE_CSP, SW_CSP])
      for (const [name, values] of parse(csp))
        for (const v of values)
          expect(v, name).toMatch(/^'(self|none|nonce-abc|wasm-unsafe-eval)'$/);
  });

  it("never relaxes scripts or styles in production", () => {
    const csp = pageCsp("abc");
    for (const weak of ["'unsafe-inline'", "'unsafe-eval'", "strict-dynamic"])
      expect(csp).not.toContain(weak);
    expect(pageCsp("abc", true)).toContain("'unsafe-eval'");
  });

  it("gives workers no network: connect-src falls back to 'none'", () => {
    const d = parse(RESOURCE_CSP);
    expect(d.get("default-src")).toEqual(["'none'"]);
    expect(d.has("connect-src")).toBe(false);
  });

  it("lets the service worker reach this origin and load nothing", () => {
    const d = parse(SW_CSP);
    expect(d.get("default-src")).toEqual(["'none'"]);
    expect(d.get("connect-src")).toEqual(["'self'"]);
    expect(d.has("script-src")).toBe(false);
  });

  it("sends each common header once", () => {
    const keys = COMMON_HEADERS.map((h) => h.key.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain("content-security-policy");
  });
});

describe("proxy", () => {
  const nonceOf = (csp: string | null) =>
    /'nonce-([^']+)'/.exec(csp ?? "")?.[1];

  it("uses a fresh nonce per request and ignores one sent by the client", () => {
    const request = () =>
      new NextRequest("http://localhost/accounts", {
        headers: { "Content-Security-Policy": "script-src 'nonce-evil'" },
      });
    const [a, b] = [proxy(request()), proxy(request())];
    const nonce = nonceOf(a.headers.get("Content-Security-Policy"));
    expect(atob(nonce ?? "")).toHaveLength(16);
    expect(nonceOf(b.headers.get("Content-Security-Policy"))).not.toBe(nonce);
    // What Next renders with is what the browser is told.
    expect(
      nonceOf(a.headers.get("x-middleware-request-content-security-policy")),
    ).toBe(nonce);
  });

  it("covers every page and skips only API routes, static files and the worker", () => {
    const matches = (path: string) =>
      new RegExp(`^${config.matcher}$`).test(path);
    for (const p of [
      "/",
      "/accounts",
      "/goals/1",
      "/apiary",
      "/nope",
      "/sw.jsx",
    ])
      expect(matches(p), p).toBe(true);
    for (const p of ["/api/health", "/_next/static/chunks/a.js", "/sw.js"])
      expect(matches(p), p).toBe(false);
  });
});
