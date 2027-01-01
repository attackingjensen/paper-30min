import { realpath } from "node:fs/promises";
import path from "node:path";
import { correctionScope } from "./correction-scope.js";
import { documentContextLabel, type ChatAttachment } from "../shared/chat-input.js";
import type { AgentCommand, AgentIntent, Project, PdfSource, ProjectHead } from "../shared/contracts.js";
import { selectionContext, type ChatSelection } from "../shared/chat-selection.js";
import { relativePath } from "./reading-state.js";
import { readAnnotationStore } from "./annotations/store.js";
import { validateSelection } from "./annotations/commands.js";
import { readCurrentContent, readCurrentRevisionMetadata, withProjectWriteLock } from "./project-core.js";
import { readTranslationProjection } from "./translation/store.js";
import { documentOutline } from "./document-tool.js";
import type { ProjectService } from "./project-service.js";
import { ProductSkills } from "./product-skills.js";
import type { SourceRevisionIdentity } from "../shared/source-evidence.js";

function sourceRevision({
  projectId,
  paperId,
  revisionId,
  sourceSnapshotId,
}: SourceRevisionIdentity): SourceRevisionIdentity {
  return { projectId, paperId, revisionId, sourceSnapshotId };
}

export async function checkedSelections(
  current: Awaited<ReturnType<typeof readCurrentContent>>,
  selections: readonly ChatSelection[],
) {
  const { revision, root } = current;
  const verified = [];
  for (const item of selections) {
    if (item?.projectId !== revision.projectId || item.paperId !== revision.paperId)
      throw new Error("选区来自其他工程或论文。");
    const { selection, tree } = await validateSelection(root, item.selection, current);
    let translated;
    if (item.blockTranslation) {
      if (selection.originalAnchors[0].kind !== "block") throw new Error("译文块锚点无效。");
      translated = await readTranslationProjection(root, revision.revisionId, item.blockTranslation.language);
      if (
        !translated.translationRevision ||
        translated.translationRevision !== item.blockTranslation.translationRevision
      )
        throw new Error("译文块已更新。");
    }
    const excerpt = selectionContext(tree, selection, translated);
    if (item.excerpt !== excerpt) throw new Error("选区摘录已变化。");
    verified.push({
      selection,
      excerpt,
      ...(translated?.translationRevision && {
        blockTranslation: { language: translated.language, translationRevision: translated.translationRevision },
      }),
    });
  }
  return verified;
}

export async function chatMaterials(
  projects: ProjectService,
  root: string,
  skills: ProductSkills,
): Promise<ChatAttachment[]> {
  const project = (await projects.dispatch({ type: "refresh", root })) as Project;
  return [
    ...project.files
      .filter((file) => !file.directory && /\.(md|txt|pdf)$/i.test(file.path))
      .map((file) => ({ kind: "document" as const, value: file.path, label: file.path })),
    ...(await skills.list()).map((skill) => ({ kind: "skill" as const, value: skill.id, label: skill.name })),
  ];
}

export async function checkResultPath(root: string, relative: string) {
  let current = root;
  for (const part of relative.split("/")) {
    current = path.join(current, part);
    try {
      if ((await realpath(current)) !== current) throw new Error("成果路径与磁盘不一致，请核对目录和文件名的大小写。");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
  }
}

async function prepareIntent(
  projects: ProjectService,
  root: string,
  intent: AgentIntent,
  selections: ChatSelection[],
  revision: string | null | undefined,
) {
  if (!selections.length || !intent) throw new Error("请先附上本轮操作的选区。");
  if (selections.some((item) => item?.blockTranslation)) throw new Error("整块译文无法精确定位，请重新选择译句。");
  if (intent.kind === "correction") {
    if (
      !["local", "source"].includes(intent.basis) ||
      selections.some((item) => item?.selection?.view?.kind !== "source")
    )
      throw new Error("修正原文需要本轮明确选择原文对象。");
    return;
  }
  if (intent.kind === "annotation") {
    if (selections.length !== 1) throw new Error("批注只支持一个选区。");
    if (!revision) throw new Error("请打开当前正文。");
    const { hash } = await readAnnotationStore(root, revision);
    return {
      baseline: hash,
      instruction: "本轮请求在所选范围创建批注，请用 create_annotation 提交纯文本，等待读者确认。",
    };
  }
  if (intent.kind !== "result" || !["note", "explanation", "memory"].includes(intent.format))
    throw new Error("无效的本轮操作。");
  const target = relativePath(intent.path);
  if (!target.isWellFormed() || target.length > 4096) throw new Error("成果路径无效。");
  if (!/\.(md|markdown)$/i.test(target) || target.split("/").some((part) => part.toLowerCase() === "node_modules"))
    throw new Error("请选择工程内普通 Markdown 路径。");
  const project = await projects.agentProject(root);
  const file = await projects.inspectAgentWrite(project, path.join(root, target), "");
  await checkResultPath(project.root, target);
  const format = { note: "笔记", explanation: "精解", memory: "记忆卡片" }[intent.format];
  return {
    baseline: file?.version ?? null,
    instruction: `本轮请求${file ? "更新" : "新建"}${format}，路径 ${JSON.stringify(target)}。使用 save_result 提交${file ? "前先 read 该文件。" : "。"}系统会为所有选区添加回链，写入前等待读者确认。`,
  };
}

export async function prepareChatInput(
  projects: ProjectService,
  root: string,
  { text, tab, intent, attachments = [], selections = [] }: Extract<AgentCommand, { type: "send" }>,
  skills = new ProductSkills(),
) {
  if (tab !== undefined && (typeof tab !== "string" || tab.length > 4096)) throw new Error("当前页签无效。");
  if (!Array.isArray(attachments) || !Array.isArray(selections) || attachments.length + selections.length > 50)
    throw new Error("每条消息最多包含 50 个附件。");
  const sections = [text];
  const pdfs = new Map<string, string>();
  const seen = new Set<string>();
  for (const item of attachments) {
    if (!item || typeof item.value !== "string" || item.value.length > 4096) throw new Error("聊天附件无效。");
    const key = `${item.kind}:${item.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (item.kind === "document") {
      const project = (await projects.dispatch({ type: "refresh", root })) as Project;
      if (!project.files.some((file) => !file.directory && file.path === item.value))
        throw new Error(`指定文档已缺失或移动：${item.value}`);
      const pdf = /\.pdf$/i.test(item.value);
      const version = pdf
        ? ((await projects.dispatch({ type: "readPdf", root, path: item.value })) as PdfSource).sha256
        : (await projects.readAgentFile(root, path.resolve(root, item.value))).version;
      if (pdf) pdfs.set(item.value, version);
      const identity = project.manifest.paper.path === item.value ? project.manifest.paper.id : undefined;
      sections.push(
        `指定工程文档：${JSON.stringify(item.value)}${identity ? `（文档 ID：${identity}）` : ""}，发送时 SHA-256 ${version}。按需读取，未附加全文；后续读取若版本变化应说明。`,
      );
    } else if (item.kind === "skill") {
      const skill = await skills.read(item.value);
      sections.push(
        `本轮指定产品 Skill：${skill.name}（${item.value}，SHA-256 ${skill.version}）。以下是本轮指令原文；材料须按需读取，不得假称已提供。\n\n<skill name=${JSON.stringify(skill.name)}>\n${skill.content}\n</skill>`,
      );
    } else throw new Error("未知的聊天附件类型。");
  }
  const { currentRevision } = (await projects.dispatch({ type: "projectHead", root })) as ProjectHead;
  const action =
    intent === undefined ? undefined : await prepareIntent(projects, root, intent, selections, currentRevision);
  if (action) sections.push(action.instruction);
  const prompt = sections.join("\n\n");
  if (!selections.length && (!currentRevision || tab === undefined))
    return {
      prompt,
      hasDocument: !!currentRevision,
      pdfs,
      contextStart: undefined,
      selections: [],
      intent: undefined,
      baseline: undefined,
      sourceRevision: currentRevision
        ? sourceRevision(await readCurrentRevisionMetadata(root, currentRevision))
        : undefined,
    };
  async function prepare() {
    if (!currentRevision) throw new Error("正文未发布。");
    const current = await readCurrentContent(root, currentRevision);
    const verified = await checkedSelections(current, selections);
    const checked = verified.map((item) => ({
      ...item,
      projectId: current.revision.projectId,
      paperId: current.revision.paperId,
    }));
    const context = {
      tab: tab ?? "未打开页签",
      projectId: current.revision.projectId,
      paperId: current.revision.paperId,
      revisionId: currentRevision,
      sourceSnapshotId: current.revision.sourceSnapshotId,
      ...documentOutline(current.documents.document),
      selections: verified,
      ...(intent?.kind === "correction" && {
        correction: { basis: intent.basis, ...correctionScope(current.documents, checked) },
      }),
    };
    return {
      prompt: prompt + documentContextLabel + JSON.stringify(context),
      hasDocument: true,
      pdfs,
      contextStart: prompt.length,
      selections: checked,
      intent,
      baseline: action?.baseline,
      sourceRevision: sourceRevision(current.revision),
    };
  }
  if (!selections.length) return prepare();
  try {
    return await withProjectWriteLock(root, prepare, "operation");
  } catch (error) {
    throw new Error("工程、正文或译文与选区不符。请移除旧选区并重新选取，输入已保留。", { cause: error });
  }
}
