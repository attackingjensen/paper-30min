function distribution(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const n = sorted.length;
  return {
    n,
    min: sorted[0],
    p50: sorted[Math.floor(n / 2)],
    p95: sorted[Math.ceil(n * 0.95) - 1],
    max: sorted.at(-1),
  };
}

export function summarize(samples, repeats) {
  if (samples.length !== repeats * 2) throw Error("Incomplete baseline");
  const report = {};
  for (const kind of ["ordinary", "long"]) {
    const rows = samples.filter((row) => row.kind === kind);
    if (rows.length !== repeats) throw Error("Missing " + kind);
    const keys = [
      "coldMs",
      "warmMs",
      "openMs",
      "tabMs",
      "selectionMs",
      "inputMs",
      "translationWithHoldMs",
      "firstAfterReleaseMs",
      "cachedMs",
      "idleCpu",
      "agentBytes",
      "translationBytes",
      "translationNotifications",
      "translationReads",
      "closedKiB",
      "peakKiB",
      "exitMs",
    ];
    if (kind === "long") keys.push("restoreMs");
    const frames = [];
    for (const row of rows) {
      if (row.requests !== (kind === "ordinary" ? 13 : 93) || row.cachedRequests !== 0)
        throw Error("Unexpected model requests");
      for (const key of keys) {
        const value = row.metrics[key];
        if (!Number.isFinite(value) || value < 0 || (value === 0 && key !== "idleCpu")) throw Error("Invalid " + key);
      }
      const { times, top } = row.frames;
      if (
        times.length !== 25 ||
        !times.every(Number.isFinite) ||
        !Number.isFinite(top) ||
        top <= 0 ||
        row.samples.length < 2
      )
        throw Error("Incomplete timeline");
      let last = -1;
      for (const { at, processes } of row.samples) {
        if (!Number.isFinite(at) || at < 0 || at <= last || !processes.length) throw Error("Invalid timeline");
        last = at;
        for (const { memory, cpu } of processes) {
          if (
            !Number.isFinite(memory.workingSetSize) ||
            memory.workingSetSize <= 0 ||
            !Number.isFinite(cpu.percentCPUUsage) ||
            cpu.percentCPUUsage < 0
          )
            throw Error("Invalid process");
        }
      }
      for (let i = 1; i < times.length; i++) {
        const delta = times[i] - times[i - 1];
        if (!Number.isFinite(delta) || delta <= 0) throw Error("Invalid frame");
        frames.push(delta);
      }
    }
    report[kind] = Object.fromEntries(keys.map((key) => [key, distribution(rows.map((row) => row.metrics[key]))]));
    report[kind].frameMs = distribution(frames);
  }
  return report;
}

export function calibrate(samples) {
  const groups = [[], []];
  const seen = new Set();
  for (const row of samples) {
    const { kind, round } = row;
    const key = kind + ":" + round;
    if (!Number.isInteger(round) || round < 0 || round >= 10 || seen.has(key)) throw Error("Invalid round");
    seen.add(key);
    groups[round % 2].push(row);
  }
  const [first, second] = groups.map((rows) => summarize(rows, 5));
  const report = {};
  for (const [kind, metrics] of Object.entries(first)) {
    report[kind] = {};
    for (const [key, a] of Object.entries(metrics)) {
      const b = second[kind][key];
      const noise = Math.max(a.max - a.min, b.max - b.min, Math.abs(a.p50 - b.p50));
      report[kind][key] = {
        a,
        b,
        noise,
        reviewAbove: Math.max(a.p50, b.p50) + noise,
      };
    }
  }
  return report;
}
