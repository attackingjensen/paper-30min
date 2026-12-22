import { test, expect } from "@playwright/test";
import { summarize } from "../scripts/runtime-summary.mjs";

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
      cachedMs: 4,
      idleCpu: 0,
      agentBytes: 150,
      translationBytes: 20,
      closedKiB: 64,
      peakKiB: 128,
      exitMs: 3,
      restoreMs: 1,
    },
    samples: [{ at: 1 }, { at: 2 }],
    frames: { times: Array.from({ length: 25 }, (_, i) => i * 16), top: 32 },
  };
}

test("运行时基线分别汇总两种工程，拒绝缺样、空壳、分组错误和无效帧", () => {
  const plain = sample("ordinary");
  const long = sample("long");
  expect(summarize([plain, long], 1).long.frameMs).toEqual({ n: 24, min: 16, p50: 16, p95: 16, max: 16 });
  expect(() => summarize([plain], 1)).toThrow("Incomplete baseline");
  expect(() => summarize([plain, plain], 1)).toThrow("Missing ordinary");
  expect(() => summarize([plain, { ...long, metrics: { coldMs: 1 } }], 1)).toThrow("Invalid warmMs");
  expect(() => summarize([plain, { ...long, cachedRequests: 1 }], 1)).toThrow("Unexpected model requests");
  expect(() => summarize([plain, { ...long, requests: 0 }], 1)).toThrow("Unexpected model requests");
  expect(() => summarize([plain, { ...long, frames: { times: [], top: 0 } }], 1)).toThrow("Incomplete timeline");
});
