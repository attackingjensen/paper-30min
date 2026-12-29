import { test, expect } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { writeLegacyProject } from "./legacy-project";
import { ProjectService } from "../src/main/project-service";
import { createProjectTools } from "../src/main/agent-tools";
import { prepareShell } from "../src/main/agent-shell";
import { createLocalPowerShellOperations } from "@earendil-works/pi-coding-agent";
import { createProject } from "../src/main/project-core";
import type { AgentTurn } from "../src/main/agent-turn";
import type { AgentAction } from "../src/shared/contracts";

function allow(actions: AgentAction[] = []): AgentTurn {
  return {
    selections: [],
    async approve(action) {
      actions.push(action);
    },
  };
}

test("旧 Agent 的 write 在同一路径换工程后不得创建文件", { tag: "@good" }, async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-agent-session-"));
  const service = new ProjectService(path.join(parent, "config.json"));
  try {
    const { root } = await createProject({ parent, name: "shared" });
    await service.dispatch({ type: "open", root });
    const turn = allow();
    const writer = async () =>
      createProjectTools(
        await service.agentProject(root),
        service,
        () => true,
        [],
        () => turn,
      ).find((tool) => tool.name === "write")!;
    const old = await writer();
    await service.dispatch({ type: "closeProject", root });
    await fs.rename(root, path.join(parent, "original"));
    await createProject({ parent, name: "shared" });
    await service.dispatch({ type: "open", root });
    const write = (tool: typeof old, content: string) =>
      tool.execute(
        "call",
        { path: "notes/result.md", content },
        new AbortController().signal,
        undefined,
        undefined as any,
      );
    const file = path.join(root, "notes/result.md");
    expect((await write(old, "A")).details).toMatchObject({ failed: true });
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
    await write(await writer(), "B");
    expect(await fs.readFile(file, "utf8")).toBe("B");
  } finally {
    await service.close();
    await fs.rm(parent, { recursive: true, force: true });
  }
});

test("公共工程写入保护基线、取消与所有权", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-tool-files-"));
  const service = new ProjectService(path.join(directory, "config.json"));
  try {
    const root = await writeLegacyProject(path.resolve("tests/fixtures/sample_paper.pdf"), directory, "project");
    await service.dispatch({ type: "open", root });
    const file = path.join(root, "notes", "note.md");
    await fs.writeFile(file, "Original\r\n");
    const actions: AgentAction[] = [];
    let turn = allow(actions);
    const tools = createProjectTools(
      await service.agentProject(root),
      service,
      () => true,
      [],
      () => turn,
    );
    const run = (name: string, args: unknown, signal = new AbortController().signal) =>
      tools.find((tool) => tool.name === name)!.execute("call", args, signal, undefined, undefined as any);
    await run("read", { path: "notes/note.md" });
    await fs.writeFile(file, "External\r\n");
    const conflict = await run("edit", {
      path: "notes/note.md",
      edits: [{ oldText: "Original", newText: "Agent" }],
    });
    expect(conflict.details).toMatchObject({
      failed: true,
      conflict: {
        base: "Original\r\n",
        current: "External\r\n",
        proposed: "Agent\r\n",
      },
    });
    expect(await fs.readFile(file, "utf8")).toBe("External\r\n");
    await run("read", { path: "notes/note.md" });
    await run("edit", {
      path: "notes/note.md",
      edits: [{ oldText: "External", newText: "Edited" }],
    });
    expect(await fs.readFile(file, "utf8")).toBe("Edited\r\n");
    await run("write", {
      path: "notes/new/note.md",
      content: "New\r\n",
    });
    expect(await fs.readFile(path.join(root, "notes/new/note.md"), "utf8")).toBe("New\r\n");
    const corrected = await run("write", {
      path: "text/parsed.md",
      content: "changed",
    });
    expect(corrected.details).not.toMatchObject({ failed: true });
    const blocked = await run("write", { path: "text/images/original.png", content: "bad" });
    expect(blocked.details).toMatchObject({ failed: true });
    const controller = new AbortController();
    controller.abort();
    await expect(service.writeAgentFile(root, file, "late", null, controller.signal)).rejects.toThrow();
    expect(await fs.readFile(file, "utf8")).toContain("Edited");
    await fs.symlink(path.join(root, "text"), path.join(root, "notes/link"), "junction");
    const link = await run("write", {
      path: "notes/link/parsed.md",
      content: "bad",
    });
    expect(link.details).toMatchObject({ failed: true });
    expect(await fs.readFile(path.join(root, "text/parsed.md"), "utf8")).toBe("changed");
    expect(actions.map(({ kind, target }) => [kind, target])).toEqual([
      ["edit", "notes/note.md"],
      ["write", "notes/new/note.md"],
      ["write", "text/parsed.md"],
    ]);
    expect(actions[0].preview).toContain("-External");
    expect(actions[0].preview).toContain("+Edited");
    await run("read", { path: "notes/note.md" });
    turn = allow(actions);
    expect((await run("write", { path: "notes/note.md", content: "other turn" })).details).toMatchObject({
      failed: true,
    });
    expect(actions).toHaveLength(3);
    await run("read", { path: "notes/note.md" });
    turn.approve = async () => {
      await service.agentProject(root);
      await fs.writeFile(file, "changed during approval");
    };
    expect((await run("write", { path: "notes/note.md", content: "rejected" })).details).toMatchObject({
      failed: true,
      conflict: { current: "changed during approval", proposed: "rejected" },
    });
    expect(await fs.readFile(file, "utf8")).toBe("changed during approval");
    const next = { path: "notes/canceled.md", content: "do not save" };
    turn.approve = async () => {
      throw new Error("拒绝并停止");
    };
    expect((await run("write", next)).details).toMatchObject({ failed: true });
    await expect(fs.stat(path.join(root, next.path))).rejects.toMatchObject({ code: "ENOENT" });
    const stop = new AbortController();
    turn.approve = async () => stop.abort();
    expect((await run("write", next, stop.signal)).details).toMatchObject({ failed: true });
    await expect(fs.stat(path.join(root, next.path))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await service.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("PowerShell 只执行本次确认的本地脚本，拒绝越界、换稿和覆盖", async () => {
  const parent = test.info().outputPath("shell");
  await fs.mkdir(parent, { recursive: true });
  const service = new ProjectService(path.join(parent, "config.json"));
  try {
    const root = await writeLegacyProject(path.resolve("tests/fixtures/sample_paper.pdf"), parent, "test");
    await service.dispatch({ type: "open", root });
    const actions: AgentAction[] = [];
    const turn = allow(actions);
    const shell = createProjectTools(
      await service.agentProject(root),
      service,
      () => true,
      [],
      () => turn,
    ).find((tool) => tool.name === "bash")!;
    const run = (command: string) =>
      shell.execute("call", { command }, new AbortController().signal, undefined, undefined as any);
    if (process.platform !== "win32") {
      await expect(run("Write-Output hello")).rejects.toThrow(/Windows/);
      return;
    }
    const file = path.join(root, "tmp/test.ps1");
    const command = "& ./tmp/test.ps1";
    const input = path.join(root, "notes/numbers.csv");
    const output = path.join(root, "notes/calculation.csv");
    await fs.writeFile(input, "value\n2\n3\n");
    await fs.writeFile(file, "Set-Content sources/new.txt bad");
    await expect(run(command)).rejects.toThrow();
    await expect(run("Set-Content ../escape.md bad")).rejects.toThrow();
    await expect(run("Set-Content notes/numbers.csv bad")).rejects.toThrow();
    await expect(run("Get-Content notes/numbers.csv > paper30min.json")).rejects.toThrow();
    await expect(run("Invoke-WebRequest https://example.invalid/")).rejects.toThrow();
    await expect(run("$file='notes/new.txt'; Set-Content $file changed")).rejects.toThrow();
    await expect(
      run(
        "Start-Process -FilePath powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile','-Command','Set-Content notes/new.txt changed'",
      ),
    ).rejects.toThrow();
    const child = (source: string) =>
      `Start-Process -FilePath powershell.exe -ArgumentList '-NoProfile','-Command','${source}' -Wait`;
    for (const source of [
      "Get-Content notes/numbers.csv",
      "Invoke-WebRequest https://example.invalid/",
      "Start-Process -FilePath powershell.exe",
      '& ("Write-" + "Output") 42',
    ])
      await expect(run(child(source))).rejects.toThrow();
    expect(actions).toEqual([]);
    const script =
      "$rows = Import-Csv -LiteralPath notes/numbers.csv; $sum = ($rows | ForEach-Object { [int]$_.value * [int]$_.value } | Measure-Object -Sum).Sum; Set-Content -LiteralPath notes/calculation.csv -Value @('metric,value', ('sum_squares,' + $sum)); Write-Output $sum";
    await fs.writeFile(file, script);
    turn.approve = async (action) => {
      actions.push(action);
      await fs.writeFile(file, "Set-Content notes/calculation.csv changed");
    };
    await expect(run(command)).rejects.toThrow(/已改变/);
    await expect(fs.stat(output)).rejects.toMatchObject({ code: "ENOENT" });
    expect(actions).toEqual([
      {
        kind: "shell",
        target: root,
        preview: command + "\n\ntmp/test.ps1\n" + script,
      },
    ]);
    await fs.writeFile(file, script);
    turn.approve = async (action) => {
      actions.push(action);
    };
    await run(command);
    expect(await fs.readFile(output, "utf8")).toContain("sum_squares,13");
    expect(actions).toHaveLength(2);
    const calculation = child(
      "1..5 | Where-Object { $_ -gt 2 } | Sort-Object -Descending | ForEach-Object { $_ * $_ }",
    );
    const result = await run(calculation);
    expect(result.content).toMatchObject([{ text: expect.stringMatching(/25\s+16\s+9/) }]);
    expect(actions[2].preview).toBe(calculation);
    const longScript = `# ${"x".repeat(40000)}
$values = Import-Csv -LiteralPath 'notes/样本 (1).csv' | Where-Object { [int]$_.value -gt 1 } | Sort-Object value -Descending
Set-Content -LiteralPath 'notes/结果 (2).txt' -Value $values.value`;
    const sample = path.join(root, "notes/样本 (1).csv");
    const scriptPath = "tmp/计算 (1).ps1";
    const invoke = `& './${scriptPath}'`;
    await fs.writeFile(sample, "value\n1\n");
    await fs.writeFile(path.join(root, scriptPath), "\ufeff" + longScript);
    turn.approve = async (action) => {
      actions.push(action);
      await fs.writeFile(sample, "value\n2\n1\n3\n");
    };
    await expect(run(invoke)).rejects.toThrow(/已改变/);
    expect(actions[3].preview).toBe(invoke + "\n\n" + scriptPath + "\n" + longScript);
    turn.approve = async (action) => {
      actions.push(action);
    };
    await run(invoke);
    expect(await fs.readFile(path.join(root, "notes/结果 (2).txt"), "utf8")).toMatch(/^3\r?\n2\r?\n$/);
    expect(await run("Set-Content notes/large.txt ('甲' * 700000)")).toMatchObject({
      isError: true,
      content: [{ text: expect.stringContaining("2 MiB") }],
    });
    await expect(fs.stat(path.join(root, "notes/large.txt"))).rejects.toMatchObject({ code: "ENOENT" });
    const lateInput = await prepareShell(
      "Set-Content notes/recheck.txt (Get-Content notes/numbers.csv)",
      await service.agentProject(root),
      service,
      {},
    );
    await lateInput.recheck();
    await fs.writeFile(input, "value\n99\n");
    const logs: Buffer[] = [];
    const late = await createLocalPowerShellOperations().exec(
      "$ErrorActionPreference='Stop'\n" + lateInput.code,
      root,
      {
        env: {},
        onData: (chunk) => logs.push(chunk),
      },
    );
    expect(late.exitCode).not.toBe(0);
    expect(Buffer.concat(logs).toString()).toContain("输入已改变");
    await expect(fs.stat(path.join(root, "notes/recheck.txt"))).rejects.toMatchObject({ code: "ENOENT" });
    const spawned = await run(
      "$p = Start-Process -FilePath powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile','-Command','Start-Sleep -Seconds 40' -PassThru; Write-Output ('child=' + $p.Id)",
    );
    expect(spawned.content).toMatchObject([{ text: expect.stringMatching(/child=\d+/) }]);
  } finally {
    await service.close();
  }
});
