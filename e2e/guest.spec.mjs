// The visitor is asked who they are on arriving: their name and figure, the host's greeting at the
// door, and a record of the visit (web/src/guest.js, worker/src/visitors.js).
import { api, createCafe, expect, test } from "./fixtures.mjs";

test.use({ askGuest: true, reducedMotion: "no-preference" });

test("a new visitor is asked their name and figure before the entrance, once per device", async ({
  page,
  request,
}) => {
  const cafe = await createCafe(request);
  await page.goto(cafe.url);
  const dialog = page.locator("#guestDialog");
  await expect(dialog).toBeVisible();
  await expect(page.locator("#guestCafe")).toContainText(cafe.name);
  await page.locator("#guestForm button[type=submit]").click();
  await expect(page.locator("#guestError")).toContainText("اسمتان");
  await page.locator("#guestName").fill("  سارا  ");
  await page.locator("#guestForm button[type=submit]").click();
  await expect(page.locator("#guestError")).toContainText("خانم");
  await page.locator("label:has(input[value=female])").click();
  await page.locator("#guestForm button[type=submit]").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#floorScene")).toHaveAttribute("data-guest", "female");
  await page.locator("#floorIntroSkip").click();
  await expect(page.locator("#floorTimeLabel")).toHaveText(/[۰-۹]/);

  // The visit is recorded, and the device keeps the token that counts a return visit.
  const key = `mizo.guest-token:${cafe.slug}/main`;
  await expect
    .poll(() => page.evaluate((k) => localStorage.getItem(k), key))
    .toMatch(/^[0-9a-f]{64}$/);
  const token = await page.evaluate((k) => localStorage.getItem(k), key);
  await page.reload();
  await expect(page.locator("#floorTimeLabel")).toHaveText(/[۰-۹]/);
  await expect(dialog).toBeHidden();
  await expect(page.locator("#floorScene")).toHaveAttribute("data-guest", "female");
  const again = await api(page, "POST", `${cafe.api}/visitors`, {
    name: "سارا",
    gender: "female",
    token,
  });
  expect(again.returning).toBe(true);
});

test("a visitor may come in without saying, and change it later while walking", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const cafe = await createCafe(request);
  await page.goto(cafe.url);
  await expect(page.locator("#guestDialog")).toBeVisible();
  await page.locator("#guestSkip").click();
  await expect(page.locator("#guestDialog")).toBeHidden();
  await page.locator("#floorIntroSkip").click();
  await expect(page.locator("#floorTimeLabel")).toHaveText(/[۰-۹]/);
  await expect(page.locator("#floorScene")).toHaveAttribute("data-ready", "true");
  await page.locator("#floorWalk").click();
  await expect(page.locator("#floorApp")).toHaveAttribute("data-view", "walk", { timeout: 15000 });
  await page.locator("#floorGuestEdit").click();
  await expect(page.locator("#guestDialog")).toBeVisible();
  await page.locator("#guestName").fill("علی");
  await page.locator("label:has(input[value=male])").click();
  await page.locator("#guestForm button[type=submit]").click();
  await expect(page.locator("#floorScene")).toHaveAttribute("data-guest", "male");
  await expect(page.locator("#floorGuestEdit")).toHaveText("علی");
});
