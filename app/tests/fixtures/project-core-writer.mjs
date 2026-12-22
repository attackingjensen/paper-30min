import { once } from "node:events";
import { commitRevision } from "../../dist/main/project-core.js";

process.send("started");
const [input] = await once(process, "message");
try {
  const result = await commitRevision(input, {
    async onCommitPoint(point, { revisionId }) {
      if (point !== "before-current-replace") return;
      process.send({ ready: revisionId });
      await once(process, "message");
    },
  });
  process.send({ published: result.revisionId });
} catch (error) {
  process.send({ rejected: String(error) });
} finally {
  process.disconnect();
}
