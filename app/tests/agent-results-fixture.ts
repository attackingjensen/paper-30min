import { expect } from "@playwright/test";
import path from "node:path";
import { createProject, publishSourceSnapshot } from "../src/main/project-core";
import { choose, page, sandbox } from "./desktop-fixture";
import { publish, type Request } from "./agent-fixture";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";

const button = (name: string) => page.getByRole("button", { name, exact: true });
const approval = () => page.getByRole("region", { name: "确认本次操作" });
const intent = () => page.getByLabel("本轮操作");
const note = "notes/发现.md";
const save = (content: string, target = note, replaceText?: string) => ({
  tool: "save_result",
  args: { path: target, content, replaceText },
});
const card = (name = "save_result") => page.locator(`[data-tool="${name}"]`).last();

async function open(root: string) {
  await choose(root);
  await button("打开工程文件夹").click();
  await expect(page.locator(".full-reader")).toBeVisible();
}

async function setup() {
  const { root, manifest } = await createProject({ parent: sandbox, name: "授权成果" });
  const tree = testSelectionTree(manifest.paper.id);
  tree.atoms = {};
  tree.sections[ids.section].title = "Findings";
  tree.sentences[ids.sentence].content = [{ kind: "text", text: "The first result." }];
  tree.sentences[ids.secondSentence].content = [{ kind: "text", text: "Second finding." }];
  const { sourceSnapshotId } = await publishSourceSnapshot({
    root,
    files: { "document.html": Buffer.from("<p>Findings</p>") },
  });
  const revisionId = await publish(root, sourceSnapshotId, tree);
  await open(root);
  return { root, revisionId, file: path.join(root, note) };
}

async function select(start = 4, end = 9) {
  const sentence = page.locator(`.full-reader [data-sentence-id="${ids.sentence}"] [data-start="0"]`);
  await sentence.evaluate(
    (el, [from, to]) => {
      const node = el.firstChild!;
      getSelection()!.setBaseAndExtent(node, from, node, to);
    },
    [start, end],
  );
  await page.getByRole("toolbar", { name: "选区操作" }).getByRole("button", { name: "提问" }).click();
  await expect(intent()).toHaveValue("discussion");
}

async function send(target = note, format = "note") {
  await intent().selectOption("result");
  await page.getByLabel("成果类型").selectOption(format);
  await page.getByLabel("成果路径").fill(target);
  await button("发送消息").click();
}

async function done(requests: Request[], count: number) {
  await expect.poll(() => requests.length, { timeout: 30000 }).toBe(count);
  await expect(button("停止回复")).toHaveCount(0, { timeout: 30000 });
  await expect(approval()).toHaveCount(0);
  expect(requests).toHaveLength(count);
}

export { button, approval, intent, note, save, card, open, setup, select, send, done };
