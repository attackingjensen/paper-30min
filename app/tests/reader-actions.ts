import { expect, type Page } from "@playwright/test";

export async function readerAction(
  page: Page,
  name:
    | "修正原文"
    | "来源与诊断"
    | "检查来源更新"
    | "联网刷新当前版本"
    | "离线重转快照"
    | "定位原页"
    | "PDF 解析记录与离线重转"
    | "重新上传 PDF 解析",
) {
  await page.getByRole("toolbar", { name: "内容操作" }).getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name }).click();
}

export async function selectCorrectionUnit(page: Page, id: string) {
  const unit = page.locator(`button[data-correction-unit="${id}"]`);
  await unit.click();
  await expect(unit).toHaveAttribute("aria-current", "true");
}

export async function openCorrection(page: Page, id: string) {
  await readerAction(page, "修正原文");
  await selectCorrectionUnit(page, id);
}
