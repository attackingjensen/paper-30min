import { once } from "node:events";
import { ProjectService } from "../../dist/main/project-service.js";

const [config] = process.argv.slice(2);
const service = new ProjectService(config);

while (true) {
  const [command] = await once(process, "message");
  if (command === "stop") break;
  try {
    process.send({ ok: true, result: await service.dispatch(command) });
  } catch (error) {
    process.send({ ok: false, error: String(error) });
  }
}
await service.close();
process.disconnect();
