import assert from "node:assert/strict";
import test from "node:test";
import ElectronShards from "./electron-shards.mjs";

function spec(id, ...titles) {
  const file = "sub\\desktop.spec.ts";
  return { id, file, path: ["desktop", file, ...titles] };
}

const line = (title) => `[desktop] › sub/desktop.spec.ts › ${title}`;

await test("八片按耗时互补，每个用例只出现一次，发现顺序不影响分配", () => {
  const ids = Array.from({ length: 16 }, (_, index) => String(index + 1));
  const tests = ids.map((id) => spec(id, id));
  const durations = Object.fromEntries(ids.map((id) => [id, Number(id)]));
  const lists = ElectronShards.plan(tests, durations, 8);
  const entries = lists.flat();
  assert.equal(entries.length, ids.length);
  assert.deepEqual(new Set(entries), new Set(ids.map(line)));
  for (const list of lists) {
    assert.equal(
      list.reduce((sum, entry) => sum + Number(entry.split(" › ").at(-1)), 0),
      17,
    );
  }
  assert.deepEqual(ElectronShards.plan(tests.reverse(), durations, 8), lists);
});

await test("只用当前用例估算中位数，保留新增用例的完整分组路径，同耗时按 id 打破平局", () => {
  const tests = [spec("a", "慢"), spec("b", "快"), spec("c", "组", "新增 > 1"), spec("d", "新增 2")];
  const durations = { a: 10, b: 2, deleted: 100 };
  const lists = [
    [line("慢"), line("快")],
    [line("组 › 新增 > 1"), line("新增 2")],
  ];
  assert.deepEqual(ElectronShards.plan(tests, durations, 2), lists);
  assert.deepEqual(ElectronShards.plan(tests.reverse(), durations, 2), lists);
});

await test("历史为空、用例全部改名或不足以填满分片时使用原生分片", () => {
  const tests = [spec("a", "同名"), spec("b", "同名 2")];
  assert.equal(ElectronShards.plan(tests, {}, 2), null);
  assert.equal(ElectronShards.plan(tests, { deleted: 1 }, 2), null);
  assert.equal(ElectronShards.plan(tests, { a: 1 }, 3), null);
  assert.deepEqual(ElectronShards.plan(tests, { a: 1 }, 2), [[line("同名")], [line("同名 2")]]);
});

await test("无法精确匹配、重复或分组前缀冲突时整批回退，与发现顺序无关", () => {
  const first = spec("a", "组");
  for (const conflict of [
    spec("a", "另一项"),
    spec("b", "组"),
    spec("b", "组", "子项"),
    spec("b", "组 › 子项"),
    spec("b", "换\n行"),
    spec("b", " 尾空格 "),
    spec("b", ""),
    { ...spec("b", "辅助函数注册"), file: "helper.ts" },
  ]) {
    assert.equal(ElectronShards.plan([first, conflict], { a: 1 }, 2), null);
    assert.equal(ElectronShards.plan([conflict, first], { a: 1 }, 2), null);
  }
});
