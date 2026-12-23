import { once } from "node:events";
import { commitRevision } from "../../dist/main/project-core.js";
import { ProjectService } from "../../dist/main/project-service.js";

const [root, config] = process.argv.slice(2);
const service = new ProjectService(config);
while (true) {
  const [command] = await once(process, "message");
  if (command === "stop") break;
  if (command === "open") {
    const project = await service.dispatch({ type: "open", root });
    process.send({ current: project.core.manifest.paper.currentRevision });
    continue;
  }
  if (command === "close") {
    await service.dispatch({ type: "closeProject", root });
    process.send({ closed: true });
    continue;
  }

  const start = performance.now();
  try {
    const result = await commitRevision(command.input, {
      async onCommitPoint(point, { revisionId }) {
        if (!command.pause || point !== "before-current-replace") return;
        process.send({ ready: revisionId, elapsedMs: performance.now() - start });
        await once(process, "message");
      },
    });
    process.send({ published: result.revisionId, elapsedMs: performance.now() - start });
  } catch (error) {
    process.send({ rejected: String(error), elapsedMs: performance.now() - start });
  }
}
await service.close();
process.disconnect();
