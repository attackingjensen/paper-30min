import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { ProjectService } from "../src/main/project-service";
import type { Command } from "../src/shared/contracts";

test("成果打开偏好支持旧配置、独立更新与拒绝非法值", async () => {
  const config = test.info().outputPath("preferences.json");
  await fs.mkdir(path.dirname(config), { recursive: true });
  const legacy = { defaultFolder: null, recent: [{ root: "previous", name: "以前的工程" }] };
  await fs.writeFile(config, JSON.stringify(legacy));
  const service = new ProjectService(config);
  try {
    expect(await service.dispatch({ type: "preferences" })).toEqual(legacy);
    await Promise.all([
      service.dispatch({ type: "setResultOpen", kind: "note", position: "side" }),
      service.dispatch({ type: "setDefault", folder: path.dirname(config) }),
      service.dispatch({ type: "setResultOpen", kind: "explanation", position: "current" }),
    ]);
    const expected = {
      ...legacy,
      defaultFolder: path.dirname(config),
      resultOpen: { note: "side", explanation: "current" },
    };
    expect(await service.dispatch({ type: "preferences" })).toEqual(expected);
    expect(JSON.parse(await fs.readFile(config, "utf8"))).toEqual(expected);
    for (const input of [
      { kind: "memory", position: "side" },
      { kind: "note", position: "new" },
    ]) {
      await expect(
        service.dispatch({ type: "setResultOpen", ...input } as Exclude<Command, { type: `core${string}` }>),
      ).rejects.toThrow("成果打开位置无效");
    }
    expect(await service.dispatch({ type: "preferences" })).toEqual(expected);
    await fs.writeFile(config, JSON.stringify({ ...expected, resultOpen: { explanation: "left" } }));
    await expect(service.dispatch({ type: "preferences" })).rejects.toThrow("本机配置已损坏");
  } finally {
    await service.close();
  }
});
