import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "validation-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = join(root, "app/scripts/validation.mjs");
  const dir = join(root, "tmp/validation/R6");
  mkdirSync(join(root, "app/scripts"), { recursive: true });
  copyFileSync(new URL("./validation.mjs", import.meta.url), script);
  writeFileSync(join(root, "app/package.json"), JSON.stringify({ version: "2.0.0" }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const run = (...args) =>
    execFileSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8", stdio: "pipe" });
  const file = join(dir, ".validation.json");
  const mark = (fields) => writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file)), ...fields }));
  run("init", "R6");
  return { root, dir, run, mark };
}

const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();

await test("预览只读，合并和正式发布分别起算，重复清理安全", (t) => {
  const { dir, run, mark } = setup(t);
  writeFileSync(join(dir, "decisions.tsv"), "keep");
  mark({ pr: "208", mergedAt: ago(6) });
  assert.match(run("preview"), /scratch/);
  assert.ok(existsSync(join(dir, "scratch")));
  run("gc");
  assert.ok(!existsSync(join(dir, "scratch")));
  assert.ok(existsSync(join(dir, "evidence")));
  mark({ mergedAt: ago(50) });
  run("gc");
  assert.ok(!existsSync(join(dir, "evidence")));
  assert.ok(existsSync(join(dir, "summary")));
  mark({ publishedAt: ago(29) });
  run("gc");
  assert.ok(existsSync(join(dir, "decisions.tsv")));
  mark({ publishedAt: ago(30) });
  run("gc");
  run("gc");
  assert.ok(!existsSync(dir));
});

await test("拒绝路径穿越、重复登记，保留未登记目录和额外文件", (t) => {
  const { dir, run, mark } = setup(t);
  assert.throws(() => run("init", "../other"));
  assert.throws(() => run("init", "R6"));
  mkdirSync(join(dir, "../other"));
  writeFileSync(join(dir, "extra"), "keep");
  run("gc");
  assert.ok(existsSync(join(dir, "scratch")));
  run("finish", "R6");
  assert.ok(!existsSync(join(dir, "scratch")));
  mark({ pr: "208", mergedAt: ago(45), publishedAt: ago(31) });
  run("gc");
  assert.ok(existsSync(join(dir, "extra")));
  assert.ok(existsSync(join(dir, "../other")));
});

await test("拒绝损坏的登记、链接和已跟踪文件", (t) => {
  const { dir, root, run, mark } = setup(t);
  mark({ mergedAt: "bad" });
  assert.throws(() => run("gc"));
  mark({ pr: "208", mergedAt: ago(10) });
  symlinkSync(join(root, "app"), join(dir, "scratch/link"), "junction");
  assert.throws(() => run("gc"));
  assert.ok(existsSync(join(root, "app/package.json")));
  execFileSync("git", ["add", "-f", "tmp/validation/R6/.validation.json"], { cwd: root });
  assert.throws(() => run("finish", "R6"), /已跟踪/);
});

await test("检查完整批次后才删除，嵌套 Git 工作树阻止清理", (t) => {
  const { dir, run, mark } = setup(t);
  mark({ pr: "208", mergedAt: ago(7) });
  writeFileSync(join(dir, "scratch/result"), "keep");
  writeFileSync(join(dir, "evidence/.git"), "gitdir: other");
  assert.throws(() => run("gc"), /Git 工作树/);
  assert.ok(existsSync(join(dir, "scratch/result")));
  run("finish", "R6");
  assert.ok(existsSync(join(dir, "evidence/.git")));
});
