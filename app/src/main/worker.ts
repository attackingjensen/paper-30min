import path from "node:path";
import type { Command, AgentCommand } from "../shared/contracts.js";
import { ProjectService } from "./project-service.js";
import { ProductSkills } from "./product-skills.js";
const port = process.parentPort!;
const service = new ProjectService(process.argv[2]);
const skills = new ProductSkills(path.join(path.dirname(process.argv[2]), "product-skills"));
port.on(
  "message",
  async ({
    data,
  }: {
    data: { id: number; command: Command | { type: "agent"; command: AgentCommand }; shutdown?: boolean };
  }) => {
    const { id, command } = data;
    try {
      if (data.shutdown) {
        await service.close();
        port.postMessage({ id, value: null });
        process.exit(0);
      }
      let value: unknown;
      if (command.type === "agent") {
        const action = command.command;
        if (action.type === "listSkills") value = await skills.list();
        else if (action.type === "saveSkill") value = await skills.save(action.id, action.content, action.version);
        else throw new Error("不支持此操作。");
      } else value = await service.dispatch(command);
      port.postMessage({ id, value });
    } catch (error) {
      port.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  },
);
port.postMessage({ ready: true });
