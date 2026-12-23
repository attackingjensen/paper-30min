import { stat } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { once } from "node:events";

const queues = new Map<string, Promise<void>>();
const writers = new Map<string, { address: string; server: Server; retained: number; closing: boolean }>();

// 目录身份不随路径别名变化。命名管道与 Linux 抽象套接字均随进程退出释放。
async function addressOf(root: string) {
  const info = await stat(root, { bigint: true });
  if (!info.isDirectory() || !info.ino) throw new Error("无法确认工程目录身份，拒绝写入。");
  const name = "paper30min-" + info.dev + "-" + info.ino;
  return process.platform === "win32" ? "\\\\.\\pipe\\" + name : "\0" + name + "-" + info.birthtimeNs;
}

async function acquire(root: string) {
  const address = await addressOf(root);
  const held = writers.get(root);
  if (held) {
    if (held.address !== address) throw new Error("工程目录已更换，请关闭工程后重新打开。");
    return held;
  }
  const server = createServer((connection) => connection.destroy());
  try {
    server.listen(address);
    await once(server, "listening");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EADDRINUSE" || code === "EACCES")
      throw new Error("工程已被其他实例占用，请在另一实例关闭工程后重试。", { cause: error });
    throw error;
  }
  server.unref();
  const writer = { address, server, retained: 0, closing: false };
  writers.set(root, writer);
  return writer;
}

async function enqueue<T>(root: string, operation: () => Promise<T>): Promise<T> {
  const previous = queues.get(root) ?? Promise.resolve();
  const result = previous.then(operation);
  const tail = result.then(
    () => undefined,
    () => undefined,
  );
  queues.set(root, tail);
  try {
    return await result;
  } finally {
    if (queues.get(root) === tail) queues.delete(root);
  }
}

/** root 必须是规范路径。取得写入权后才读基线，操作结束后保留到工程关闭。 */
export function withProjectWriteLock<T>(
  root: string,
  operation: () => Promise<T>,
  duration: "session" | "operation" = "session",
) {
  return enqueue(root, async () => {
    const fresh = !writers.has(root);
    const writer = await acquire(root);
    let keep = false;
    try {
      const result = await operation();
      keep = duration === "session";
      if (keep) writer.closing = false;
      return result;
    } finally {
      if (fresh && !keep) await release(root);
    }
  });
}

// Agent 会话由 SDK 异步落盘，不能把整个对话放进队列（工具还要在同一工程写文件）。
export function retainProjectWriter(root: string) {
  return enqueue(root, async () => {
    const held = await acquire(root);
    held.closing = false;
    held.retained++;
    return () =>
      enqueue(root, async () => {
        held.retained--;
        if (held.closing) await release(root);
      });
  });
}

async function release(root: string) {
  const held = writers.get(root);
  if (!held) return;
  if (held.retained) {
    held.closing = true;
    return;
  }
  await new Promise<void>((resolve) => held.server.close(() => resolve()));
  writers.delete(root);
}

export function releaseProjectWriter(root: string) {
  return enqueue(root, () => release(root));
}
