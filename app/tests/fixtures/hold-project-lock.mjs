import { once } from "node:events";
import { withProjectWriteLock } from "../../src/main/project-writer.ts";

await withProjectWriteLock(process.argv[2], async () => {
  process.send("locked");
  await once(process, "disconnect");
});
