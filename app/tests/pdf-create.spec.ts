import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ProjectService } from "../src/main/project-service";
import type { CreatedPdfProject, OpenedProject } from "../src/shared/contracts";

test("pdf-import 取消和无效来源不登记工程，重名不覆盖已保存的原件", async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-create-"));
  const service = new ProjectService(path.join(parent, "preferences.json"));
  const source = path.join(parent, "input.pdf");
  const input = { parent, source, name: "论文", operationId: "create-pdf", makeDefault: true };
  const create = () => service.dispatch({ type: "create", input }) as Promise<CreatedPdfProject>;
  try {
    await fs.writeFile(source, "%PDF-1.7\ninvalid");
    await expect(create()).rejects.toThrow(/PDF/);
    const pending = create();
    await service.dispatch({ type: "cancelCreate", operationId: input.operationId });
    await expect(pending).rejects.toThrow(/取消/);
    expect(await fs.readdir(parent)).toEqual(["input.pdf"]);
    expect(await service.dispatch({ type: "preferences" })).toMatchObject({ recent: [] });

    const original = await fs.readFile("tests/fixtures/sample_paper.pdf");
    await fs.writeFile(source, original);
    const created = await create();
    expect(created.session.state).toBe("recovery");
    expect(created.core.manifest).toMatchObject({ formatVersion: 2, paper: { currentRevision: null } });
    await fs.writeFile(source, "changed");
    await expect(create()).rejects.toThrow(/同名/);
    await service.dispatch({ type: "closeProject", root: created.root });
    const reopened = (await service.dispatch({ type: "open", root: created.root })) as OpenedProject;
    expect(reopened.core?.manifest).toEqual(created.core.manifest);
    expect(reopened.pdfSourceSnapshotId).toBe(created.pdfSourceSnapshotId);
    const relative = `sources/${created.pdfSourceSnapshotId}/paper.pdf`;
    const copy = path.join(reopened.root, relative);
    expect(await fs.readFile(copy)).toEqual(original);
    const read = () => service.dispatch({ type: "readPdf", root: reopened.root, path: relative });
    await expect(read()).resolves.toMatchObject({ bytes: new Uint8Array(original) });
    original[0] ^= 1;
    await fs.writeFile(copy, original);
    await expect(read()).rejects.toThrow(/摘要/);
  } finally {
    await service.close();
    await fs.rm(parent, { recursive: true, force: true });
  }
});
