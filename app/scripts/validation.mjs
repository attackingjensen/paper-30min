import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const base = join(root, "tmp", "validation");
const [command, name, number, ...extra] = process.argv.slice(2);
const phase = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const version = /^v\d+\.\d+\.\d+$/;
const buckets = ["scratch", "evidence", "summary"];
const marker = ".validation.json";
const stat = (path) => lstatSync(path, { throwIfNoEntry: false });

function directory(path, create = false) {
  const info = stat(path);
  if (!info && create) mkdirSync(path);
  else if (info && !info.isDirectory()) throw Error("非法目录 " + path);
  return Boolean(info || create);
}

function timestamp(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    Date.parse(value) > Date.now()
  )
    throw Error("无效事件时间");
  return Date.parse(value);
}

function event(args, fields) {
  return JSON.parse(
    execFileSync("gh", [...args, "--repo", "attackingjensen/paper-30min", "--json", fields], {
      encoding: "utf8",
      timeout: 15000,
    }),
  );
}

function inspect(path, entries) {
  const info = lstatSync(path);
  if (info.isDirectory()) {
    for (const child of readdirSync(path)) {
      if (child.toLowerCase() === ".git") throw Error("保留 Git 工作树 " + path);
      inspect(join(path, child), entries);
    }
  } else if (!info.isFile()) throw Error("保留链接或特殊文件 " + path);
  entries.push([path, info.isDirectory()]);
}

function collect(dir, state, apply) {
  const due = [];
  const expired = (time, days) => Date.now() - timestamp(time) >= days * 86400000;
  if (command === "finish") due.push("scratch");
  else if (state.mergedAt) {
    due.push("scratch");
    if (expired(state.mergedAt, 7)) due.push("evidence");
    if (state.publishedAt && expired(state.publishedAt, 30)) due.push("summary", "decisions.tsv");
  }
  const entries = [];
  for (const child of due) {
    const path = join(dir, child);
    const info = stat(path);
    if (!info) continue;
    if (child === "decisions.tsv" ? !info.isFile() : !info.isDirectory()) throw Error("类型异常 " + path);
    inspect(path, entries);
    console.log(apply ? "清理" : "可清理", path);
  }
  if (!apply) return;
  for (const [path, isDirectory] of entries) {
    if (isDirectory) rmdirSync(path);
    else unlinkSync(path);
  }
  if (due.includes("summary") && readdirSync(dir).length === 1) {
    unlinkSync(join(dir, marker));
    rmdirSync(dir);
  }
}

function run() {
  const sweep = command === "gc" || command === "preview";
  const init = command === "init";
  const release = command === "released";
  const merge = command === "merged";
  if (
    extra.length ||
    (merge ? !/^[1-9]\d*$/.test(number ?? "") : number !== undefined) ||
    (sweep
      ? name !== undefined
      : !name || !(release ? version.test(name) : (init || merge || command === "finish") && phase.test(name)))
  )
    throw Error("validation: init PHASE | finish PHASE | merged PHASE PR | released vX.Y.Z | preview | gc");
  if (!directory(join(root, "tmp"), init) || !directory(base, init)) {
    if (sweep || release) return;
    throw Error("请先 init");
  }
  if (execFileSync("git", ["ls-files", "--", "tmp/validation"], { cwd: root, encoding: "utf8" }))
    throw Error("托管目录中存在已跟踪文件");
  if (init) {
    const dir = join(base, name);
    const target = "v" + JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).version;
    if (!version.test(target)) throw Error("请指定正式版本");
    const branch = execFileSync("git", ["branch", "--show-current"], { cwd: root, encoding: "utf8" }).trim();
    mkdirSync(dir);
    writeFileSync(join(dir, marker), JSON.stringify({ phase: name, version: target, branch }), { flag: "wx" });
    for (const bucket of buckets) mkdirSync(join(dir, bucket));
    console.log(dir);
    return;
  }
  let publishedAt;
  if (release) {
    const data = event(["release", "view", name], "isDraft,isPrerelease,publishedAt");
    if (data.isDraft !== false || data.isPrerelease !== false) throw Error("需要正式发布");
    timestamp(data.publishedAt);
    publishedAt = data.publishedAt;
  }
  for (const id of sweep || release ? readdirSync(base) : [name]) {
    const dir = join(base, id);
    const file = join(dir, marker);
    if (!phase.test(id) || !stat(dir)?.isDirectory() || !stat(file)?.isFile()) {
      if (sweep || release) continue;
      throw Error("未登记 " + id);
    }
    if (lstatSync(file).nlink !== 1) throw Error("登记文件有硬链接 " + id);
    const state = JSON.parse(readFileSync(file));
    if (
      state.phase !== id ||
      !version.test(state.version) ||
      (state.mergedAt !== undefined && (!/^[1-9]\d*$/.test(state.pr) || !timestamp(state.mergedAt))) ||
      (state.publishedAt !== undefined && timestamp(state.publishedAt) < timestamp(state.mergedAt))
    )
      throw Error("登记异常 " + id);
    if (merge) {
      const data = event(["pr", "view", number], "baseRefName,headRefName,mergedAt");
      if (
        data.baseRefName !== "main" ||
        (state.pr ? state.pr !== number : !state.branch || state.branch !== data.headRefName)
      )
        throw Error("PR 不匹配");
      timestamp(data.mergedAt);
      state.pr = number;
      state.mergedAt = data.mergedAt;
    }
    if (release && state.version === name && state.mergedAt && timestamp(state.mergedAt) <= timestamp(publishedAt))
      state.publishedAt = publishedAt;
    if (merge || (release && state.publishedAt)) writeFileSync(file, JSON.stringify(state));
    collect(dir, state, command !== "preview");
  }
}
run();
