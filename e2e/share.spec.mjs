import { api, createCafe, expect, openFloor, signInOwner, test } from "./fixtures.mjs";

test("the owner downloads a poster whose code outlives a new link name", async ({
  page,
  request,
}) => {
  test.slow();
  const cafe = await createCafe(request);
  await signInOwner(page, cafe);
  const link = `test-${Date.now().toString(36)}`;
  await api(page, "PATCH", "/api/cafe/link", { link });
  await openFloor(page, cafe);
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
  await page.locator("#openShare").click();
  const canvas = page.locator("#shareCanvas");
  await expect(canvas).toHaveAttribute("data-design", "poster");
  await expect(page.locator("#shareLink")).toContainText(`/${link}/`);

  // Each design has its own size, and downloads as a picture.
  await expect(canvas).toHaveAttribute("width", "2480");
  await page.locator('#shareDesigns [value="story"]').click();
  await expect(canvas).toHaveAttribute("data-design", "story");
  await expect(canvas).toHaveAttribute("height", "1920");
  await page.locator("#shareHeadline").fill("یلدا در کافه");
  await page.locator('#shareDesigns [value="qr"]').click();
  await expect(canvas).toHaveAttribute("data-design", "qr");
  await expect(page.locator("#shareHeadlineField")).toBeHidden();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#shareDownload").click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^cafiew-.+-qr\.png$/);

  // The code holds the internal address: it opens the branch whatever its link is called.
  const target = String(await canvas.getAttribute("data-link"));
  expect(target).not.toContain(link);
  await page.locator("#shareDialog .dialog-close").click();
  await expect(page.locator("#adminDialog")).toBeVisible();
  await page.goto(target);
  await expect(page.locator("#floorCafeName")).toHaveText(cafe.name);
});
