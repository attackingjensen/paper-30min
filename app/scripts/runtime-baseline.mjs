import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cpus, release } from "node:os";
import { basename, join } from "node:path";
import { calibrate, summarize } from "./runtime-summary.mjs";

const calibration = process.argv.includes("--calibrate");
const directory = calibration ? "test-results/runtime-calibration" : "test-results/runtime-perf";
const run = JSON.parse(readFileSync(join(directory, ".last-run.json"), "utf8"));
if (run.status !== "passed" || !Array.isArray(run.failedTests) || run.failedTests.length)
  throw Error("Unsuccessful baseline run");
const samples = readdirSync(directory, { recursive: true })
  .filter((name) => basename(name) === "sample.json")
  .map((name) => JSON.parse(readFileSync(join(directory, name), "utf8")));
const summary = calibration ? calibrate(samples) : summarize(samples, 5);
const environment = {
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  platform: process.platform,
  release: release(),
  cpu: cpus()[0].model,
  node: process.version,
};
const report = {
  environment,
  [calibration ? "calibration" : "summary"]: summary,
};
writeFileSync(join(directory, "summary.json"), JSON.stringify(report, null, 2));
console.log(environment);
for (const [name, metrics] of Object.entries(summary)) {
  console.log(name);
  if (!calibration) {
    console.table(metrics);
    continue;
  }
  const table = {};
  for (const [key, { a, b, noise, reviewAbove }] of Object.entries(metrics)) {
    table[key] = { aP50: a.p50, bP50: b.p50, noise, reviewAbove };
  }
  console.table(table);
}
