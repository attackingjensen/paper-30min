import { appendFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export default class ElectronShards {
  onBegin({ rootDir }, suite) {
    const { ELECTRON_DURATIONS, SHARD, SHARD_COUNT, RUNNER_TEMP, GITHUB_OUTPUT } = process.env;
    const tests = suite.allTests().map((test) => ({
      id: test.id,
      path: test.titlePath().slice(1),
      file: relative(rootDir, test.location.file),
    }));
    const lists = ElectronShards.plan(tests, JSON.parse(ELECTRON_DURATIONS), Number(SHARD_COUNT));
    if (!lists) {
      console.warn("::warning::Cannot balance the complete Electron suite. Using native Playwright sharding.");
      return;
    }
    const file = join(RUNNER_TEMP, "electron-tests.txt");
    const selected = lists[Number(SHARD) - 1];
    console.log(`Duration-balanced shard ${SHARD}/${SHARD_COUNT}: ${selected.length} of ${tests.length} tests`);
    writeFileSync(file, selected.join("\n"));
    appendFileSync(GITHUB_OUTPUT, `selection=--test-list=${file}\n`);
  }

  onError(error) {
    console.error(error.stack ?? error.message);
  }

  static plan(tests, durations, count) {
    const known = tests.map(({ id }) => durations[id]).filter(Number.isFinite);
    if (!known.length || tests.length < count) return null;
    known.sort((a, b) => a - b);
    const middle = Math.floor(known.length / 2);
    const median = known.length % 2 ? known[middle] : (known[middle - 1] + known[middle]) / 2;

    // Playwright trims each token and matches title paths by component prefix, not equality.
    const lines = new Set();
    const prefixes = new Set();
    const byId = new Map();
    for (const { id, path, file } of tests) {
      if (byId.has(id) || path[1] !== file || path.some((s) => !s || s !== s.trim() || /[›\r\n]/.test(s))) return null;
      let line = `[${path[0]}] › ${file.replaceAll("\\", "/")}`;
      for (let i = 2; i < path.length; i++) {
        if (lines.has(line)) return null;
        prefixes.add(line);
        line += ` › ${path[i]}`;
      }
      if (lines.has(line) || prefixes.has(line)) return null;
      lines.add(line);
      byId.set(id, { id, line, duration: durations[id] ?? median });
    }

    const shards = Array.from({ length: count }, () => ({ load: 0, lines: [] }));
    const ordered = [...byId.values()].sort((a, b) => b.duration - a.duration || a.id.localeCompare(b.id));
    for (const { line, duration } of ordered) {
      const lightest = shards.reduce((a, b) => (a.load <= b.load ? a : b));
      lightest.lines.push(line);
      lightest.load += duration;
    }
    return shards.map((shard) => shard.lines);
  }
}
