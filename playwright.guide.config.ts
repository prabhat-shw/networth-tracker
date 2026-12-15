// User-guide screenshots (#230, ADR-0087): `pnpm guide:shots`. Same throwaway stack as the E2E
// specs (compose.e2e.yml, production build on :3100), so every screenshot shows a synthetic
// household made for the run. Kept apart from `pnpm e2e`: it writes files, it asserts little.
import { defineConfig, devices } from "@playwright/test";
import { E2E_ENV, E2E_ORIGIN } from "./e2e/env";

export default defineConfig({
  testDir: "guide",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
  reporter: "list",
  // A step that can't happen fails at its own line instead of eating the whole test timeout.
  // `bypassCSP`: the shots inject styles (hiding the test probe and the caret), which the CSP
  // blocks (ADR-0122). The E2E suite runs with the policy on.
  use: { baseURL: E2E_ORIGIN, actionTimeout: 30_000, bypassCSP: true },
  projects: [
    {
      name: "chrome",
      use: { ...devices["Desktop Chrome"], channel: "chrome" },
    },
  ],
  webServer: {
    command: "pnpm db:migrate && pnpm build && pnpm start -p 3100",
    url: `${E2E_ORIGIN}/api/health`,
    env: E2E_ENV,
    reuseExistingServer: true,
    timeout: 300_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
