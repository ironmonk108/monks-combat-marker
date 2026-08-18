import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test/e2e",
  globalSetup: "./test/global-setup.mjs",
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: process.env.FOUNDRY_URL ?? "http://localhost:30013",
    screenshot: "only-on-failure",
    viewport: { width: 1600, height: 1000 }
  }
});
