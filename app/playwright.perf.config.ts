import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
process.env.PAPER30MIN_TEST_WINDOW = "hidden";
export default defineConfig({
  ...base,
  testMatch: /\.perf\.ts$/,
  outputDir: "test-results/runtime-perf",
  reporter: "list",
  use: { trace: "off" },
});
