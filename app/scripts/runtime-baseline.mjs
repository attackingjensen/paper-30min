import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cpus, release } from "node:os";
import { join } from "node:path";
import { summarize } from "./runtime-summary.mjs";

const repeats = 5;
const directory = "test-results/runtime-perf";
const samples = readdirSync(directory, { recursive: true })
  .filter((name) => name.endsWith("sample.json"))
  .map((name) => JSON.parse(readFileSync(join(directory, name), "utf8")));
const summary = summarize(samples, repeats);
const environment = {
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  platform: process.platform,
  release: release(),
  cpu: cpus()[0].model,
  node: process.version,
};
writeFileSync(join(directory, "summary.json"), JSON.stringify({ environment, summary }, null, 2));
console.log(environment);
for (const [name, metrics] of Object.entries(summary)) {
  console.log(name);
  console.table(metrics);
}
