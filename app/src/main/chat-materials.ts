import path from "node:path";
import { documentContextLabel, type ChatAttachment } from "../shared/chat-input.js";
import type { AgentCommand, Project, PdfSource, ProjectHead } from "../shared/contracts.js";
import { readCurrentContent } from "./project-core.js";
import { documentOutline } from "./document-tool.js";
import type { ProjectService } from "./project-service.js";
import { ProductSkills } from "./product-skills.js";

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
export async function prepareChatInput(
  projects: ProjectService,
  root: string,
  { text, tab, attachments = [] }: Extract<AgentCommand, { type: "send" }>,
  skills = new ProductSkills(),
) {
  if (tab !== undefined && (typeof tab !== "string" || tab.length > 4096)) throw new Error("当前页签无效。");
  if (!Array.isArray(attachments) || attachments.length > 50) throw new Error("每条消息最多包含 50 个附件。");
  const sections = [text];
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
      const version = /\.pdf$/i.test(item.value)
        ? ((await projects.dispatch({ type: "readPdf", root, path: item.value })) as PdfSource).sha256
        : (await projects.readAgentFile(root, path.resolve(root, item.value))).version;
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
  const prompt = sections.join("\n\n");
  if (!currentRevision) return { prompt, hasDocument: false };
  if (tab === undefined) return { prompt, hasDocument: true };
  const { documents, revision } = await readCurrentContent(root, currentRevision);
  const context = {
    tab,
    projectId: revision.projectId,
    paperId: revision.paperId,
    revisionId: currentRevision,
    ...documentOutline(documents.document),
  };
  return { prompt: prompt + documentContextLabel + JSON.stringify(context), hasDocument: true };
}
