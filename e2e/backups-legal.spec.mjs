// The platform owner's backups in the console, and the terms and privacy pages people reach from
// the sales page and the booking form.
import { gunzipSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures.mjs";

test("the platform owner makes a backup and downloads it", async ({ page }) => {
  await page.setExtraHTTPHeaders({ "oai-authenticated-user-id": "platform-owner" });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/saas-admin");
  const panel = page.locator("#saasBackups");
  await panel.getByRole("button", { name: "گرفتن پشتیبان همین حالا" }).click();
  await expect(page.locator("#saasBackupState")).toContainText("آخرین پشتیبان");
  await expect(panel.locator("article").first()).toContainText("دستی");
  for (const button of [
    panel.locator("article button").first(),
    panel.getByRole("button", { name: "دانلود کل داده‌ها" }),
  ]) {
    const waiting = page.waitForEvent("download");
    await button.click();
    const file = await waiting;
    expect(file.suggestedFilename()).toMatch(/^cafiew-[\d-]+\.sql\.gz$/);
    expect(gunzipSync(await readFile(await file.path())).toString()).toContain(
      "-- backup complete",
    );
  }
  await expect(page.locator("#saasError")).toBeEmpty();
});

test("the terms and privacy pages open from the sales page and read well", async ({ page }) => {
  await page.goto("/");
  await page.locator(".landing-footer").getByRole("link", { name: "قوانین" }).click();
  await expect(page.locator("h1")).toHaveText("قوانین استفاده");
  await expect(page.locator("#contact")).toContainText("شرکت نمونه");
  await page.getByRole("link", { name: "حریم خصوصی" }).click();
  await expect(page.locator("h1")).toHaveText("حریم خصوصی");
  const { scroll, client } = await page
    .locator("html")
    .evaluate((root) => ({ scroll: root.scrollWidth, client: root.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
});
