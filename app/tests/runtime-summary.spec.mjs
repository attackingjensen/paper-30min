import { test, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { calibrate, summarize } from "../scripts/runtime-summary.mjs";

function sample(kind) {
  return {
    kind,
    requests: kind === "ordinary" ? 13 : 93,
    cachedRequests: 0,
    metrics: {
      coldMs: 10,
      warmMs: 9,
      openMs: 8,
      tabMs: 7,
      selectionMs: 6,
      inputMs: 5,
      translationWithHoldMs: 10,
      firstAfterReleaseMs: 3,
      cachedMs: 4,
      idleCpu: 0,
      agentBytes: 150,
      translationBytes: 20,
      translationNotifications: 2,
      translationReads: 4,
      closedKiB: 64,
      peakKiB: 128,
      exitMs: 3,
      restoreMs: 1,
    },
    samples: [1, 2].map((at) => ({
      at,
      processes: [{ memory: { workingSetSize: 128 / at }, cpu: { percentCPUUsage: 0 } }],
    })),
    frames: { times: Array.from({ length: 25 }, (_, i) => i * 16), top: 32 },
  };
}

test("运行时基线分别汇总两种工程，拒绝缺样、空壳、分组错误和无效帧", () => {
  const plain = sample("ordinary");
  const long = sample("long");
  expect(summarize([plain, long], 1).long.frameMs).toEqual({ n: 24, min: 16, p50: 16, p95: 16, max: 16 });
  expect(summarize([plain, long], 1).ordinary.firstAfterReleaseMs.p50).toBe(3);
  expect(summarize([plain, long], 1).long.translationNotifications.p50).toBe(2);
  expect(summarize([plain, long], 1).long.translationReads.p50).toBe(4);
  expect(() => summarize([plain], 1)).toThrow("Incomplete baseline");
  expect(() => summarize([plain, plain], 1)).toThrow("Missing ordinary");
  expect(() => summarize([plain, { ...long, metrics: { coldMs: 1 } }], 1)).toThrow("Invalid warmMs");
  expect(() => summarize([plain, { ...long, cachedRequests: 1 }], 1)).toThrow("Unexpected model requests");
  expect(() => summarize([plain, { ...long, requests: 0 }], 1)).toThrow("Unexpected model requests");
  expect(() => summarize([plain, { ...long, frames: { times: [], top: 0 } }], 1)).toThrow("Incomplete timeline");
  const invalid = sample("long");
  invalid.frames.times[0] = null;
  expect(() => summarize([plain, invalid], 1)).toThrow("Incomplete timeline");
  long.samples[1].processes[0].memory.workingSetSize = null;
  expect(() => summarize([plain, long], 1)).toThrow("Invalid process");
  long.samples[1].at = 1;
  expect(() => summarize([plain, long], 1)).toThrow("Invalid timeline");
  long.samples[1] = { at: 2, processes: [] };
  expect(() => summarize([plain, long], 1)).toThrow("Invalid timeline");
});

function rounds() {
  return Array.from({ length: 10 }, (_, round) =>
    ["ordinary", "long"].map((kind) => ({ ...sample(kind), round })),
  ).flat();
}

test("校准按轮次交替分组，取两组极差和中位数差中的最大值", () => {
  const rows = rounds();
  for (const { round, metrics } of rows) {
    metrics.openMs = round % 2 === 0 ? 10 : 20;
    metrics.inputMs = round === 0 ? 30 : 5;
    metrics.tabMs = round === 9 ? 9 : 7;
  }
  const report = calibrate(rows.reverse());
  expect(report.ordinary.openMs).toMatchObject({
    a: { n: 5, p50: 10 },
    b: { n: 5, p50: 20 },
    noise: 10,
    reviewAbove: 30,
  });
  expect(report.long.inputMs).toMatchObject({ noise: 25, reviewAbove: 30 });
  expect(report.long.tabMs).toMatchObject({ noise: 2, reviewAbove: 9 });
  expect(report.long.frameMs.a.n).toBe(120);
  expect(report.long.restoreMs.reviewAbove).toBe(1);
});

test("校准拒绝缺失、重复、越界和错组的样本", () => {
  const rows = rounds();
  expect(() => calibrate(rows.slice(1))).toThrow();
  for (const round of [2, -2, 10, 0.5, "0", undefined]) {
    expect(() => calibrate([{ ...rows[0], round }, ...rows.slice(1)])).toThrow();
  }
  expect(() => calibrate([rows[1], ...rows.slice(1)])).toThrow();
});

test("采样失败时即使文件齐全也不生成校准报告", () => {
  const info = test.info();
  const dir = info.outputPath("test-results", "runtime-calibration");
  for (const row of rounds()) {
    const folder = join(dir, row.kind + row.round);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "sample.json"), JSON.stringify(row));
  }
  const run = (status) => {
    writeFileSync(
      join(dir, ".last-run.json"),
      JSON.stringify({
        status,
        failedTests: status === "passed" ? [] : ["failed"],
      }),
    );
    return spawnSync(process.execPath, [resolve("scripts/runtime-baseline.mjs"), "--calibrate"], {
      cwd: info.outputDir,
    });
  };
  expect(run("failed").status).toBe(1);
  expect(existsSync(join(dir, "summary.json"))).toBe(false);
  expect(run("passed").status).toBe(0);
  expect(existsSync(join(dir, "summary.json"))).toBe(true);
});
