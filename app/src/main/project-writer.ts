import { stat } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";

const queues = new Map<string, Promise<void>>();
// 目录身份不随路径别名变化。命名管道与 Linux 抽象套接字均随进程退出释放。
async function addressOf(root: string) {
  const info = await stat(root, { bigint: true });
  if (!info.isDirectory() || !info.ino) throw new Error("无法确认工程目录身份，拒绝写入。");
  const name = "paper30min-" + info.dev + "-" + info.ino;
  return process.platform === "win32" ? "\\\\.\\pipe\\" + name : "\0" + name + "-" + info.birthtimeNs;
}

async function acquire(root: string) {
  const address = await addressOf(root);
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
  return server;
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

export function withProjectWriteLock<T>(root: string, operation: () => Promise<T>) {
  return enqueue(root, async () => {
    const server = await acquire(root);
    try {
      return await operation();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
}
