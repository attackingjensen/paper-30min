import { test, expect } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import { PNG } from "pngjs";
import {
  commitRevision,
  createProject,
  publishSourceSnapshot,
  readRevisionDocument,
  readCurrentRevisionId,
} from "../src/main/project-core";
import { ProjectService } from "../src/main/project-service";
import { SourceReadTask } from "../src/main/source-task";
import { createSourceTools } from "../src/main/source-tools";
import { createCorrectionTool } from "../src/main/agent-correction";
import { reviewCandidate, decideCandidate } from "../src/main/correction-candidate";
import { mutateAnnotation } from "../src/main/annotations/commands";
import { reviewItems } from "../src/shared/correction-review";
import type { AgentTurn } from "../src/main/agent-turn";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";

const html = '<p id="other">other</p><p id="S1.p1">' + "a".repeat(12500) + "Next unit.</p>";
const image = PNG.sync.write(new PNG({ width: 2, height: 2 }));
const sha256 = createHash("sha256").update(image).digest("hex");
const asset = { path: `assets/${sha256}.png`, mime: "image/png", sha256 };
let service: ProjectService;
test.afterEach(async () => {
  await service.close();
});

async function setup(parent: string) {
  await fs.mkdir(parent, { recursive: true });
  service = new ProjectService(path.join(parent, "config.json"));
  const { root, manifest } = await createProject({ parent, name: "correction" });
  const source = await publishSourceSnapshot({
    root,
    files: { "document.html": Buffer.from(html), [asset.path]: image },
    metadata: { kind: "arxiv", baseId: "1706.03762", version: 1 },
  });
  const tree = testSelectionTree(manifest.paper.id);
  tree.units[ids.secondUnit].sourceAliases = ["S1.p1"];
  const figure = randomUUID();
  tree.blocks.push({
    kind: "figure",
    id: figure,
    sectionId: ids.section,
    asset: null,
    captionUnitId: null,
    warning: "脱落",
  });
  const original = structuredClone(tree);
  original.blocks[2] = { kind: "figure", id: figure, sectionId: ids.section, asset, captionUnitId: null };
  const { revisionId, projectId, paperId, sourceSnapshotId } = await commitRevision({
    root,
    baseRevision: null,
    sourceSnapshotId: source.sourceSnapshotId,
    files: {
      "document.json": Buffer.from(JSON.stringify(tree)),
      "source-base.json": Buffer.from(JSON.stringify(original)),
      "tombstones.json": Buffer.from("[]"),
      "changeset.json": Buffer.from('{"baseRevision":null}'),
      [asset.path]: { bytes: image, mime: asset.mime },
    },
  });
  const identity = { revisionId, projectId, paperId, sourceSnapshotId, sessionId: randomUUID(), taskId: randomUUID() };
  const task = new SourceReadTask(await service.agentProject(root), service, identity, () => true);
  const turn: AgentTurn = {
    intent: { kind: "correction", basis: "source" },
    source: task,
    selections: [
      {
        projectId,
        paperId,
        excerpt: "",
        selection: {
          baseRevision: revisionId,
          view: { kind: "source" },
          originalAnchors: tree.blocks.map(({ id }) => ({ kind: "block" as const, blockId: id })),
        },
      },
    ],
    async approve(action) {
      expect(action.preview).toContain(revisionId);
    },
  };
  const tool = createCorrectionTool(() => turn, []);
  const reads = createSourceTools(() => task, true, []);
  const propose = async (input: Parameters<typeof tool.execute>[1]) =>
    (await tool.execute("edit", input, undefined, undefined, {} as never)).details;
  const read = async (offset: number, limit: number) => {
    const { details } = await reads[0].execute("html", { offset, limit } as never, undefined, undefined, {} as never);
    if (!("evidence" in details)) throw new Error("HTML read failed");
    return details.evidence.evidenceId;
  };
  return { root, turn, read, propose, revisionId, figure, reads };
}

test("Agent 原文候选核对本轮 HTML 连续覆盖，关联变化阻止旧发布，重新核对后只发布一次", async () => {
  const { root, read, propose, revisionId } = await setup(test.info().outputPath("project"));
  const edit = {
    type: "unit-text" as const,
    unitId: ids.secondUnit,
    start: 0,
    expected: "Next unit.",
    text: "Last unit.",
  };
  const first = await read(0, 10000),
    end = await read(10000, 6000);
  const gap = await read(10001, 6000),
    other = await read(0, 8);
  for (const evidenceIds of [[], [randomUUID()], [first], [other], [first, gap], [other, end, first]])
    expect((await propose({ edit, evidenceIds })).failed).toBe(true);
  const result = await propose({ edit, evidenceIds: [end, first] });
  expect(result.failed).toBe(false);
  if (result.failed) throw new Error("未提交");
  const address = { root, candidateId: result.candidateId };
  const preview = await reviewCandidate(address, true);
  expect(preview.evidence.map((e) => e.evidenceId)).toEqual([end, first]);
  expect(preview.impact.annotations).toBe(0);
  expect(preview.change.after).toContain("Last unit.");
  const publish = {
    ...address,
    action: "publish" as const,
    expectedImpact: preview.impact,
    confirmed: reviewItems(preview),
  };
  await expect(decideCandidate({ ...publish, confirmed: [] })).rejects.toThrow("逐项");
  await mutateAnnotation(root, revisionId, {
    action: "create",
    kind: "highlight",
    comment: "",
    selection: {
      baseRevision: revisionId,
      originalAnchors: [{ kind: "sentence", unitId: ids.secondUnit, sentenceId: ids.thirdSentence }],
      view: { kind: "source" },
    },
  });
  const failed = await decideCandidate(publish);
  expect(failed.status).toBe("failed");
  expect(failed.impact.annotations).toBe(1);
  expect(await readCurrentRevisionId(root)).toBe(revisionId);
  expect((await reviewCandidate(address, false)).reason).toContain("关联");
  const published = await decideCandidate({
    ...publish,
    expectedImpact: failed.impact,
    confirmed: reviewItems(failed),
  });
  expect(published.status).toBe("published");
  expect(published.impact).toEqual(failed.impact);
  expect((await reviewCandidate(address, false)).impact).toEqual(failed.impact);
  expect(await readCurrentRevisionId(root)).toBe(preview.revisionId);
  expect(
    (await readRevisionDocument(root, preview.revisionId, "document")).sentences[ids.thirdSentence].content,
  ).toEqual([{ kind: "text", text: "Last unit." }]);
  await expect(decideCandidate(publish)).rejects.toThrow();
});

test("Agent 重新计算编号的损坏候选也不能越过命令、影响和证据校验", async () => {
  const { root, turn, propose, revisionId } = await setup(test.info().outputPath("project"));
  turn.intent = { kind: "correction", basis: "local" };
  const result = await propose({
    edit: { type: "unit-text", unitId: ids.secondUnit, start: 0, expected: "Next unit.", text: "Long unit." },
  });
  if (result.failed) throw new Error("未生成候选");
  const directory = path.join(root, ".paper30min/corrections");
  const { candidate } = JSON.parse(await fs.readFile(path.join(directory, result.candidateId + ".json"), "utf8"));
  for (const invalid of [
    { edit: { type: "unit-delete", unitId: ids.secondUnit, expected: "Next unit." } },
    { impact: { ...candidate.impact, annotations: -1 } },
    { evidence: [{ coverage: null }] },
    { identity: { ...candidate.identity, sessionId: null } },
  ]) {
    const changed = { ...candidate, ...invalid };
    const candidateId = createHash("sha256").update(JSON.stringify(changed)).digest("hex");
    await fs.writeFile(path.join(directory, candidateId + ".json"), JSON.stringify({ candidate: changed }), {
      flag: "wx",
    });
    await expect(reviewCandidate({ root, candidateId }, false)).rejects.toThrow("候选记录已损坏");
  }
  expect(await readCurrentRevisionId(root)).toBe(revisionId);
});

test("Agent 换图只接受与目标匹配的实际资产，拒绝后不能发布，其他候选独立", async () => {
  const { root, turn, propose, revisionId, figure, reads } = await setup(test.info().outputPath("project"));
  const edit = { type: "figure-asset" as const, blockId: figure, sha256: asset.sha256 };
  expect((await propose({ edit })).failed).toBe(true);
  const { details } = await reads[1].execute("image", { path: asset.path } as never, undefined, undefined, {} as never);
  if (!("evidence" in details)) throw new Error("图片读取失败");
  const evidenceIds = [details.evidence.evidenceId];
  expect((await propose({ edit: { ...edit, sha256: "a".repeat(64) }, evidenceIds })).failed).toBe(true);
  const result = await propose({ edit, evidenceIds });
  if (result.failed) throw new Error("图片候选失败");
  const address = { root, candidateId: result.candidateId };
  const preview = await reviewCandidate(address, true);
  expect(preview.change.images?.replacement.sha256).toBe(asset.sha256);
  turn.intent = { kind: "correction", basis: "local" };
  const other = await propose({
    edit: { type: "unit-move", unitId: ids.secondUnit, anchorId: ids.unit, position: "before" },
  });
  if (other.failed) throw new Error("移动候选失败");
  const move = { root, candidateId: other.candidateId };
  const rejected = await decideCandidate({ ...move, action: "reject" });
  expect((await reviewCandidate(move, true)).status).toBe("rejected");
  await expect(
    decideCandidate({ ...move, action: "publish", confirmed: reviewItems(rejected), expectedImpact: rejected.impact }),
  ).rejects.toThrow("拒绝");
  expect(await readCurrentRevisionId(root)).toBe(revisionId);
  const published = await decideCandidate({
    ...address,
    action: "publish",
    confirmed: reviewItems(preview),
    expectedImpact: preview.impact,
  });
  expect(published.status).toBe("published");
  expect((await readRevisionDocument(root, published.revisionId, "document")).blocks[2]).toMatchObject({
    asset: { sha256: asset.sha256 },
  });
  expect((await readRevisionDocument(root, revisionId, "document")).blocks[2]).toMatchObject({ asset: null });
});
