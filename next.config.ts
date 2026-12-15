import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { NextConfig } from "next";
import {
  assertDeploySafe,
  isDemoMode,
  isStaging,
} from "./src/lib/deploy-guard";
import { COMMON_HEADERS, RESOURCE_CSP } from "./src/lib/security-headers";

// Fails the Vercel build unless DEMO_MODE=true (ADR-0006).
assertDeploySafe(process.env);

const pkg = JSON.parse(readFileSync("./package.json", "utf8")) as {
  version: string;
};

/**
 * Build identity is baked in here so a running tab can prove which build it is.
 * In Docker the repo's .git is not present, so the SHA arrives as a build arg.
 */
function resolveGitSha(): string {
  if (process.env.GIT_SHA) return process.env.GIT_SHA.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
}

/**
 * `nwt-e2e-probe` is the E2E record probe only in builds made with NEXT_PUBLIC_E2E=1
 * (ADR-0036); every other build resolves it to a stub, so the probe is never bundled.
 * tsconfig maps the name to the stub for type-checking.
 */
const e2eProbe =
  process.env.NEXT_PUBLIC_E2E === "1"
    ? "./src/features/e2e/record-probe.tsx"
    : "./src/features/e2e/probe-stub.tsx";

const nextConfig: NextConfig = {
  turbopack: { resolveAlias: { "nwt-e2e-probe": e2eProbe } },
  // Required by the Docker runner stage (ADR-0006). Not on Vercel: Next 16.3 standalone
  // skips next-server.js.nft.json, which Vercel's builder needs (vercel/next.js#96646).
  output: isStaging(process.env) ? undefined : "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  // Pages get their CSP, with a nonce, from src/proxy.ts (ADR-0122). The dev server's own
  // scripts need more than RESOURCE_CSP allows, so that one is for real builds only.
  headers: async () => [
    { source: "/:path*", headers: COMMON_HEADERS },
    ...(process.env.NODE_ENV === "development"
      ? []
      : ["/api/:path*", "/_next/static/:path*"].map((source) => ({
          source,
          headers: [{ key: "Content-Security-Policy", value: RESOURCE_CSP }],
        }))),
  ],
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
    NEXT_PUBLIC_GIT_SHA: resolveGitSha(),
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
    NEXT_PUBLIC_DEMO_MODE: String(isDemoMode(process.env)),
  },
};

export default nextConfig;
