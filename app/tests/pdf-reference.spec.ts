import { expect, test } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { preparePdfReference } from "../src/main/pdf/reference";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { ProjectService } from "../src/main/project-service";
import { releaseProjectWriter } from "../src/main/project-writer";
import { referencePath, type PdfReferenceChoice } from "../src/shared/pdf-reference";
import { testRevisionFiles } from "./fixtures/document-tree";

let sandbox: string;
let root: string;
let baseRevision: string;
let service: ProjectService;
let paperId: string;

test.beforeEach(async () => {
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-reference-"));
  const project = await createProject({ parent: sandbox, name: "对照" });
  root = project.root;
  paperId = project.manifest.paper.id;
  const { sourceSnapshotId } = await publishSourceSnapshot({
    root,
    metadata: { kind: "arxiv", baseId: "2401.01234", version: 2, canonicalId: "2401.01234v3" },
    files: { "paper.html": Buffer.from("<article>Paper</article>") },
  });
  const revision = await commitRevision({
    root,
    files: testRevisionFiles(project.manifest.paper.id, "已发布正文"),
    sourceSnapshotId,
    baseRevision: null,
  });
  baseRevision = revision.revisionId;
  service = new ProjectService(path.join(sandbox, "preferences.json"));
});

test.afterEach(async () => {
  await service.close();
  await releaseProjectWriter(root);
  await fs.rm(sandbox, { recursive: true, force: true });
});

function prepare(choice: PdfReferenceChoice, expected = baseRevision) {
  return preparePdfReference(
    { type: "corePdfReference", root, operationId: randomUUID(), baseRevision: expected, choice },
    new AbortController().signal,
  );
}

function pagesPdf(count: number) {
  const kids = Array.from({ length: count }, (_, i) => `${i + 3} 0 R`);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${count} /Kids [${kids.join(" ")}] >>`,
    ...kids.map(() => "<< /Type /Page /MediaBox [0 0 60 60] /Parent 2 0 R >>"),
  ];
  let pdf = "%PDF-1.4\n";
  let xref = "0000000000 65535 f \n";
  for (const [index, content] of objects.entries()) {
    xref += `${String(pdf.length).padStart(10, "0")} 00000 n \n`;
    pdf += `${index + 1} 0 obj\n${content}\nendobj\n`;
  }
  const size = objects.length + 1;
  return pdf + `xref\n0 ${size}\n${xref}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
}

test("对照允许 1000 页，超过页数或 100 MiB 时拒绝，解析仍拒绝超过 50 MiB", async () => {
  const source = path.join(sandbox, "分页.pdf");
  const local = { kind: "local", source } as const;
  await fs.writeFile(source, pagesPdf(1000));
  const saved = await prepare(local);
  expect(saved.reference.kind).toBe("local");
  await fs.writeFile(source, pagesPdf(1001));
  await expect(prepare(local)).rejects.toThrow(/1000 页/);
  await fs.truncate(source, 100 * 1024 * 1024 + 1);
  await expect(prepare(local)).rejects.toThrow(/100 MiB/);
  const onePage = pagesPdf(1);
  const xref = onePage.indexOf("xref\n");
  const largeOffset = 50 * 1024 * 1024;
  const handle = await fs.open(source, "w");
  try {
    await handle.write(onePage.slice(0, xref));
    await handle.write(onePage.slice(xref).replace(`startxref\n${xref}`, `startxref\n${largeOffset}`), largeOffset);
  } finally {
    await handle.close();
  }
  const large = await prepare(local);
  expect(large.source.bytes.byteLength).toBeGreaterThan(largeOffset);
  await expect(snapshotLocalPdf({ root, source })).resolves.toMatchObject({
    ok: false,
    diagnostic: { code: "pdf-budget-exceeded" },
  });
});

test("自选副本独立于外部文件，拒绝错址、被替换、缺失和未配对的内部读取", async () => {
  const source = path.join(sandbox, "选中.pdf");
  const original = pagesPdf(1);
  await fs.writeFile(source, original);
  const { reference } = await prepare({ kind: "local", source });
  const relative = referencePath(reference);
  const file = path.join(root, relative);
  const read = (path = relative) => service.dispatch({ type: "readPdf", root, path, reference });
  await fs.writeFile(source, pagesPdf(2));
  await expect(read()).resolves.toMatchObject({ sha256: reference.sha256 });
  expect(await fs.readFile(file, "utf8")).toBe(original);
  await expect(read("../选中.pdf")).rejects.toThrow(/地址或身份无效/);
  await expect(service.dispatch({ type: "readPdf", root, path: relative })).rejects.toThrow(/受管对照/);
  await fs.writeFile(file, pagesPdf(2));
  await expect(read()).rejects.toThrow(/摘要不符/);
  await fs.unlink(file);
  await expect(read()).rejects.toThrow(/找不到/);
});

test("HTML 工程只复用精确匹配版本的已登记原件，重开不沿用其他版本", async () => {
  const pdf = Buffer.from(pagesPdf(1));
  const sha256 = createHash("sha256").update(pdf).digest("hex");
  for (const version of [1, 2]) {
    const { sourceSnapshotId } = await publishSourceSnapshot({
      root,
      metadata: {
        kind: "pdf",
        sha256,
        pageCount: 1,
        originalName: "paper.pdf",
        arxiv: { baseId: "2401.01234", version, pdfUrl: `https://arxiv.org/pdf/2401.01234v${version}` },
      },
      files: { "paper.pdf": pdf },
    });
    const html = await publishSourceSnapshot({
      root,
      metadata: { kind: "arxiv", baseId: "2401.01234", version },
      files: { "paper.html": Buffer.from("<article>Paper</article>") },
    });
    const { revisionId } = await commitRevision({
      root,
      baseRevision,
      files: testRevisionFiles(paperId, "已发布正文", baseRevision),
      sourceSnapshotId: html.sourceSnapshotId,
    });
    baseRevision = revisionId;
    const { reference } = await prepare({ kind: "auto" });
    expect(reference).toMatchObject({ kind: "arxiv", canonicalId: `2401.01234v${version}`, sha256 });
    expect(referencePath(reference)).toBe(`sources/${sourceSnapshotId}/paper.pdf`);
    await expect(
      service.dispatch({ type: "readPdf", root, path: referencePath(reference), reference }),
    ).resolves.toMatchObject({ sha256 });
  }
});

test("来源版本自相矛盾或请求基线已过期时，拒绝自动对照", async () => {
  await expect(prepare({ kind: "auto" })).rejects.toThrow(/固定版本/);
  await expect(prepare({ kind: "auto" }, randomUUID())).rejects.toThrow(/正文版本已变化/);
});
