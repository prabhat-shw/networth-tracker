// The security headers as the browser enforces them (#291, ADR-0122): a script running in the
// page, or in a worker, can't reach a third-party origin. The other specs check the reverse:
// `expectNoLeaks` fails if the app itself broke the policy anywhere on the way.
import { expect, type Page, test } from "@playwright/test";

/** Never resolves (RFC 2606). The policy must refuse it before any lookup. */
const THIRD_PARTY = "https://third-party.invalid";

/** Runs `act` in the page and returns the directives it broke, with the blocked address. */
const violations = (page: Page, act: string) =>
  page.evaluate(
    async ([source, origin]) => {
      const seen: string[] = [];
      const note = (e: SecurityPolicyViolationEvent) =>
        seen.push(`${e.effectiveDirective} ${e.blockedURI}`);
      document.addEventListener("securitypolicyviolation", note);
      const el = (tag: "img" | "script" | "iframe") => {
        const node = document.createElement(tag);
        node.src = `${origin}/x`;
        document.body.append(node);
      };
      if (source === "fetch") await fetch(`${origin}/x`).catch(() => {});
      else if (source === "beacon") navigator.sendBeacon(`${origin}/x`, "x");
      else if (source === "inline") {
        const node = document.createElement("script");
        node.textContent = "window.__ran = true";
        document.body.append(node);
      } else el(source as "img");
      await new Promise((r) => setTimeout(r, 500));
      document.removeEventListener("securitypolicyviolation", note);
      return seen;
    },
    [act, THIRD_PARTY],
  );

test("a page can't send to, or load from, a third party", async ({ page }) => {
  const sent: string[] = [];
  page.on("response", (r) => sent.push(r.url()));
  await page.goto("/");
  await expect(page.getByLabel("Email")).toBeVisible();
  for (const [act, directive] of [
    ["fetch", "connect-src"],
    ["beacon", "connect-src"],
    ["img", "img-src"],
    ["script", "script-src-elem"],
    ["iframe", "frame-src"],
  ])
    expect(await violations(page, act), act).toEqual([
      expect.stringMatching(`^${directive} ${THIRD_PARTY}`),
    ]);
  expect(await violations(page, "inline")).toEqual(["script-src-elem inline"]);
  expect(await page.evaluate(() => "__ran" in window)).toBe(false);
  expect(sent.filter((u) => u.startsWith(THIRD_PARTY))).toEqual([]);
});

test("a worker can't send anything, even to its own origin", async ({
  page,
  baseURL,
}) => {
  await page.goto("/");
  // A worker obeys its own script's headers, so any of the app's chunks will do.
  const chunk = await page
    .locator('script[src*="/_next/static/"]')
    .first()
    .getAttribute("src");
  const started = page.waitForEvent("worker");
  await page.evaluate((src) => {
    new Worker(src as string);
  }, chunk);
  const worker = await started;
  for (const target of [`${THIRD_PARTY}/x`, `${baseURL}/api/version`]) {
    const blocked = await worker.evaluate(
      (url) =>
        new Promise<string>((resolve) => {
          self.addEventListener(
            "securitypolicyviolation",
            (e) => resolve((e as SecurityPolicyViolationEvent).blockedURI),
            { once: true },
          );
          fetch(url).then(
            () => resolve("sent"),
            () => setTimeout(() => resolve("failed, not blocked"), 1000),
          );
        }),
      target,
    );
    expect(blocked).toBe(target);
  }
});

test("every kind of response carries its headers", async ({ page }) => {
  const csp = async (path: string) => {
    const { headers } = await page.request
      .get(path)
      .then((r) => ({ headers: r.headers() }));
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("no-referrer");
    expect(headers["strict-transport-security"], path).toContain("max-age=");
    expect(headers["permissions-policy"], path).toContain("camera=()");
    return headers["content-security-policy"];
  };
  const nonce = /'nonce-([^']+)'/;
  const pages = ["/", "/accounts", "/goals", "/import", "/insights", "/nope"];
  const nonces = new Set<string | undefined>();
  for (const path of pages) {
    const policy = await csp(path);
    expect(policy, path).toContain("frame-ancestors 'none'");
    nonces.add(nonce.exec(policy)?.[1]);
  }
  expect(nonces.size).toBe(pages.length);
  expect(await csp("/api/version")).toContain("default-src 'none'");
  await page.goto("/");
  const chunk = await page
    .locator('script[src*="/_next/static/"]')
    .first()
    .getAttribute("src");
  expect(await csp(chunk as string)).toContain("default-src 'none'");
});

test("pages render with no violation, the 404 included", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.text().includes("Content Security Policy")) errors.push(m.text());
  });
  for (const path of ["/", "/accounts", "/import", "/settings"]) {
    await page.goto(path);
    await expect(page.getByLabel("Email")).toBeVisible();
  }
  await page.goto("/nope");
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
