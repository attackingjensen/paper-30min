import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

process.env.PAPER30MIN_AUDIT = "1";
export default defineConfig({
  ...base,
  testMatch: [/\.audit\.ts$/, /\.spec\.ts$/],
  grep: /R0 audit|R0 control|project-core-writer\.spec\.ts|并发同基线提交只有一个推进 current|用户停止：未发送批次零新增请求|reader 跨句跨单元选区完整展开中间句子|从真实创建入口保存默认位置、复制 PDF|\.audit\.ts/,
  outputDir: "test-results/runtime-audit",
  reporter: [["list"], ["json", { outputFile: "test-results/runtime-audit/report.json" }]],
});
