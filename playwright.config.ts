import { defineConfig } from "@playwright/test";
import { E2E_API_PORT, E2E_ORIGIN, E2E_WEB_PORT, e2eSharedEnv } from "./e2e/e2e-env.js";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 75_000,
  expect: {
    timeout: 15_000,
  },
  use: {
    baseURL: E2E_ORIGIN,
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "corepack pnpm --filter @slate/api exec tsx src/server.ts",
      url: `http://127.0.0.1:${E2E_API_PORT}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: e2eSharedEnv,
    },
    {
      command: `corepack pnpm --filter @slate/web exec vite --port ${E2E_WEB_PORT} --strictPort --host 127.0.0.1`,
      url: `${E2E_ORIGIN}/`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: e2eSharedEnv,
    },
  ],
});
