import { expect, test } from "@playwright/test";
import { TranslationSession } from "../src/renderer/reader/translation-session";
import type { DocumentTree } from "../src/shared/document/tree";
import { buildReaderProjection } from "../src/shared/reader/projection";
import type { TranslationProjection } from "../src/shared/translation/contracts";

const tree: DocumentTree = {
  documentFormatVersion: 1,
  paperId: "paper",
  sections: { body: { id: "body", title: "", parentSectionId: null, childSectionIds: [], unitIds: ["abstract"] } },
  blocks: [{ id: "block", kind: "unit", sectionId: "body", unitId: "abstract" }],
  units: { abstract: { id: "abstract", kind: "abstract", sectionId: "body", sentenceIds: ["first"] } },
  sentences: {
    first: {
      id: "first",
      unitId: "abstract",
      content: [{ kind: "text", text: "The paper describes a new algorithm." }],
    },
  },
  atoms: {},
};
const paper = { root: "A", revisionId: "v1", tree, projection: buildReaderProjection(tree) };
const gap: TranslationProjection = {
  baseRevision: "v1",
  language: "zh",
  sourceLanguage: null,
  translationRevision: null,
  units: [],
  task: null,
  running: false,
};
const cached: TranslationProjection = {
  ...gap,
  translationRevision: "published",
  units: [
    {
      unitId: "abstract",
      sentences: [
        {
          sentenceId: "first",
          status: "ready",
          content: [{ kind: "text", text: "论文描述了一种新算法。" }],
          sourceSha256: "0".repeat(64),
          translationSha256: "1".repeat(64),
          generator: { provider: "controlled", model: "test", promptVersion: 1, schemaVersion: 1 },
        },
      ],
    },
  ],
};

function open() {
  const session = new TranslationSession();
  session.document(paper);
  return session;
}

function issued<T>(request: T | null): T {
  if (!request) throw new Error("未发出预期请求");
  return request;
}

test("translation 更正原文语言后只在主动选择或补译时启动，新版本不沿用旧判断", () => {
  const session = open();
  const empty = { ...gap, language: "en" } satisfies TranslationProjection;
  expect(session.read(issued(session.select("en")), empty)).toBeNull();
  expect(session.maintain("fill-gaps")).toBeNull();
  session.correctSource("other");
  expect(session.read(issued(session.select("zh")), gap)).toBeNull();
  expect(session.maintain({ kind: "full" })).toBeNull();
  session.correctSource("zh");
  const request = issued(session.read(issued(session.select("en")), empty));
  expect(request).toMatchObject({ type: "coreTranslationStart", language: "en", sourceLanguage: "zh" });
  session.failed(request, "缺少模型配置");
  expect(session.maintain("fill-gaps")).toMatchObject({ type: "coreTranslationFillGaps", sourceLanguage: "zh" });
  session.document({ ...paper, revisionId: "v2" });
  expect(session.read(issued(session.select("en")), { ...empty, baseRevision: "v2" })).toBeNull();
});

test("translation 同版焦点刷新以最新读取决定启动，旧读取迟到不重复启动", () => {
  const session = open();
  const first = issued(session.select("zh"));
  session.document({ ...paper, projection: buildReaderProjection(tree) });
  const latest = issued(session.refresh(paper));
  const start = issued(session.read(latest, gap));
  expect(start).toEqual({ type: "coreTranslationStart", root: "A", language: "zh", expectedBaseRevision: "v1" });
  expect(session.read(first, gap)).toBeNull();
  expect(session.read(issued(session.refresh(paper)), gap)).toBeNull();
  expect(session.snapshot().status).toContain("可能产生模型费用");
  const late = issued(session.refresh(paper));
  session.completed(start, { status: "finished", units: [], projection: cached });
  expect(session.read(late, { ...gap, running: true })).toBeNull();
  expect(session.snapshot()).toMatchObject({ waiting: false, running: false, status: "", view: { gaps: 0 } });
});

test("translation 焦点刷新读到已发布译文时零启动，较早的缺口不覆盖译文", () => {
  const session = open();
  const first = issued(session.select("zh"));
  const latest = issued(session.refresh(paper));
  expect(session.read(first, gap)).toBeNull();
  expect(session.read(latest, cached)).toBeNull();
  expect(session.snapshot().view?.units[0].sentences[0].parts[0]).toMatchObject({ text: "论文描述了一种新算法。" });
  expect(session.snapshot().waiting).toBe(false);
});

test("translation 同一正文的两次刷新交叠，迟到的旧译文不覆盖新译文", () => {
  const session = open();
  session.read(issued(session.select("zh")), cached);
  const early = issued(session.refresh(paper));
  const latest = issued(session.refresh(paper));
  const updated = structuredClone(cached);
  updated.translationRevision = "retranslated";
  updated.units[0].sentences[0].content = [{ kind: "text", text: "论文介绍了一种新算法。" }];
  expect(session.read(latest, updated)).toBeNull();
  expect(session.read(early, cached)).toBeNull();
  expect(session.snapshot().view?.units[0].sentences[0].parts[0]).toMatchObject({ text: "论文介绍了一种新算法。" });
});

test("translation 语言互切后仅最后一次选择可启动，回到运行中语言不重新生成", () => {
  const session = open();
  const first = issued(session.select("zh"));
  const english = issued(session.select("en"));
  const last = issued(session.select("zh"));
  expect(session.read(first, gap)).toBeNull();
  expect(session.failed(english, "迟到的英文错误")).toBeNull();
  expect(session.snapshot().status).toContain("正在读取译文");
  const start = issued(session.read(last, gap));
  expect(session.select(null)).toBeNull();
  expect(session.read(issued(session.select("zh")), { ...gap, running: true })).toBeNull();
  expect(session.snapshot()).toMatchObject({ waiting: false, running: true });
  expect(session.completed(start, { status: "finished", units: [], projection: cached })).toBeNull();
  expect(session.snapshot().running).toBe(true);
  expect(session.read(issued(session.refresh(paper)), cached)).toBeNull();
  expect(session.snapshot()).toMatchObject({ waiting: false, running: false, status: "", view: { gaps: 0 } });
});

test("translation 准备期间切回同一语言仍能停止，原启动失败可见", () => {
  const session = open();
  const start = issued(session.read(issued(session.select("zh")), gap));
  session.select(null);
  expect(session.read(issued(session.select("zh")), gap)).toBeNull();
  expect(session.snapshot()).toMatchObject({ waiting: true, running: false });
  session.failed(start, "无法加载模型");
  expect(session.snapshot()).toMatchObject({ waiting: false, running: false, status: "无法加载模型" });
});

test("translation 终态通知先于命令回执，停止入口和生成提示随运行时结束", () => {
  const session = open();
  const start = issued(session.read(issued(session.select("zh")), gap));
  session.read(issued(session.refresh(paper)), { ...gap, running: true });
  expect(session.snapshot()).toMatchObject({ waiting: false, running: true });
  expect(session.snapshot().status).toContain("可能产生模型费用");
  session.read(issued(session.refresh(paper)), cached);
  expect(session.snapshot()).toMatchObject({ running: false, waiting: false, status: "" });
  session.completed(start, { status: "skipped", reason: "busy", projection: { ...gap, running: true } });
  expect(session.snapshot()).toMatchObject({ running: false, waiting: false, status: "", view: { gaps: 0 } });
});

test("translation 运行时已忙的回执保留停止入口，终态刷新清除运行提示", () => {
  const session = open();
  const start = issued(session.read(issued(session.select("zh")), gap));
  session.completed(start, { status: "skipped", reason: "busy", projection: { ...gap, running: true } });
  expect(session.snapshot()).toMatchObject({ waiting: false, running: true });
  expect(session.snapshot().status).toContain("已有翻译任务在运行");
  expect(session.read(issued(session.refresh(paper)), gap)).toBeNull();
  expect(session.snapshot()).toMatchObject({ running: false, waiting: false, status: "" });
});

test("translation 刷新跨过最后一次提交，完成回执能清掉刷新读到的旧缺口", () => {
  const session = open();
  const start = issued(session.read(issued(session.select("zh")), gap));
  session.read(issued(session.refresh(paper)), { ...gap, running: true });
  session.read(issued(session.refresh(paper)), gap);
  const late = issued(session.refresh(paper));
  session.completed(start, { status: "finished", units: [], projection: cached });
  session.read(late, { ...gap, running: true });
  expect(session.snapshot()).toMatchObject({ waiting: false, running: false, status: "", view: { gaps: 0 } });
});

for (const next of [
  { ...paper, revisionId: "v2" },
  { ...paper, root: "B" },
]) {
  test(`translation 进入 ${next.root}/${next.revisionId} 后旧授权、旧队列和迟到结果均失效`, () => {
    const session = open();
    const start = issued(session.read(issued(session.select("zh")), gap));
    const late = issued(session.refresh(paper));
    expect(session.maintain({ kind: "unit", unitId: "abstract" })).toBeNull();
    session.document(next);
    expect(session.read(late, cached)).toBeNull();
    expect(session.completed(start, { status: "finished", units: [], projection: cached })).toBeNull();
    expect(session.snapshot().view).toBeNull();
    expect(session.refresh(paper)).toBeNull();
    expect(session.read(issued(session.refresh(next)), { ...gap, baseRevision: next.revisionId })).toBeNull();
    expect(session.snapshot()).toMatchObject({ running: false, waiting: false, view: { gaps: 1 } });
    expect(session.maintain({ kind: "unit", unitId: "abstract" })).toMatchObject({
      type: "coreTranslationRetranslate",
      root: next.root,
      language: "zh",
      expectedBaseRevision: next.revisionId,
    });
  });
}

test("translation 排队动作只在原语言落定后执行一次，不转移到其他语言", () => {
  const session = open();
  const action = { kind: "unit", unitId: "abstract" } satisfies { kind: "unit"; unitId: string };
  session.read(issued(session.select("zh")), { ...gap, running: true });
  expect(session.maintain(action)).toBeNull();
  expect(session.read(issued(session.select("en")), { ...gap, language: "en" })).toBeNull();
  expect(session.snapshot().status).toContain("目标语言与原文相同");
  session.read(issued(session.select("zh")), { ...gap, running: true });
  expect(session.read(issued(session.refresh(paper)), cached)).toBeNull();
  const run = issued(session.maintain(action));
  expect(
    session.completed(run, { status: "skipped", reason: "busy", projection: { ...cached, running: true } }),
  ).toBeNull();
  expect(session.maintain(action)).toBeNull();
  const retry = issued(session.read(issued(session.refresh(paper)), cached));
  expect(retry).toMatchObject({ type: "coreTranslationRetranslate", language: "zh", scope: action });
  expect(session.completed(retry, { status: "finished", units: [], projection: cached })).toBeNull();
  expect(session.snapshot().status).toBe("单元重译完成。");
});

test("translation 最新读取失败或启动失败均可重试，迟到的旧读取不再触发生成", () => {
  const session = open();
  const first = issued(session.select("zh"));
  session.failed(issued(session.refresh(paper)), "译文不可读");
  expect(session.read(first, gap)).toBeNull();
  expect(session.snapshot()).toMatchObject({ waiting: false, running: false, status: "译文不可读" });
  const retry = issued(session.read(issued(session.select("zh")), gap));
  session.failed(retry, "模型未配置");
  expect(session.snapshot()).toMatchObject({ waiting: false, running: false, status: "模型未配置" });
  expect(session.read(issued(session.refresh(paper)), gap)).toBeNull();
  expect(session.snapshot().status).toBe("模型未配置");
});

test("translation 显式停止取消队列，迟到的任务回执不抹去停止提示", () => {
  const session = open();
  const run = issued(session.read(issued(session.select("zh")), gap));
  expect(session.maintain({ kind: "full" })).toBeNull();
  const stop = issued(session.stop());
  expect(stop).toEqual({ type: "coreTranslationStop", root: "A", language: "zh" });
  expect(session.read(issued(session.stopped(stop)), gap)).toBeNull();
  expect(session.completed(run, { status: "finished", units: [], projection: cached })).toBeNull();
  expect(session.snapshot().status).toContain("已停止翻译");
  expect(session.snapshot()).toMatchObject({ waiting: false, running: false, view: { gaps: 1 } });
});
