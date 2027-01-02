import { defineConfig } from "@playwright/test";
import baseConfig, { testOutputRoot } from "./playwright.config";

const interactive = process.env.PAPER30MIN_TEST_WINDOW === "visible" || process.env.PAPER30MIN_REAL_MODEL === "1";

export default defineConfig({
  ...baseConfig,
  testMatch: [/.*-electron\.spec\.ts$/, /.*desktop\.spec\.ts$/],
  globalSetup: "./scripts/prepare-electron.mjs",
  workers: interactive ? 1 : 2,
  fullyParallel: !interactive,
  projects: [{ name: "desktop" }],
  reporter: [["list"], ["json", { outputFile: `${testOutputRoot}/timing/electron.json` }], ["html", { open: "never" }]],
  outputDir: `${testOutputRoot}/electron`,
});
