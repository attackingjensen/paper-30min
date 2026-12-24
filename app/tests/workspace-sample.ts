import type { Page } from "@playwright/test";

export async function measureWorkspace(page: Page, action: string, run: () => Promise<void>) {
  if (!process.env.PAPER30MIN_WORKSPACE_SAMPLE) return run();
  const start = performance.now();
  await run();
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  console.log("workspace-sample", action, Math.round(performance.now() - start));
}
