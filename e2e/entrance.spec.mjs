// The café's entrance film and walking through the café in first person (web/src/floor3d/).
import { createCafe, expect, test } from "./fixtures.mjs";

test.use({ reducedMotion: "no-preference" });

/** Opens the café and skips its entrance; returns once the booking view is up. */
async function enter(page, cafe) {
  await page.goto(cafe.url);
  await expect(page.locator("#floorIntro")).toBeVisible();
  await page.locator("#floorIntroSkip").click();
  await expect(page.locator("#floorIntro")).toBeHidden();
  await expect(page.locator("#floorTimeLabel")).toHaveText(/[۰-۹]/);
}

test("the café opens with its entrance, which can be skipped and plays once a visit", async ({
  page,
  request,
}) => {
  const cafe = await createCafe(request);
  await page.goto(cafe.url);
  await expect(page.locator("#floorIntro")).toBeVisible();
  await expect(page.locator("#floorIntroName")).toHaveText(cafe.name);
  // The booking controls wait for the film.
  await expect(page.locator("#floorDayBtn")).toBeHidden();
  await expect(page.locator("#floorScene")).toHaveAttribute("data-scenery", /street/);
  await page.locator("#floorIntroSkip").click();
  await expect(page.locator("#floorIntro")).toBeHidden();
  await expect(page.locator("#floorApp")).toHaveAttribute("data-view", "iso");
  await expect(page.locator("#floorScene")).toHaveAttribute("data-scenery", "");
  await expect(page.locator("#floorDayBtn")).toBeVisible();
  await page.locator('.tlabel[data-state="free"]').first().click();
  await expect(page.locator("#floorPanel .status")).toContainText("آزاد است");
  // Seen once this visit: a reload goes straight to the floor.
  await page.reload();
  await expect(page.locator("#floorTimeLabel")).toHaveText(/[۰-۹]/);
  await expect(page.locator("#floorIntro")).toBeHidden();
  // No film this time, and still nothing drawn over the floor plan.
  await expect(page.locator("#floorScene")).toHaveAttribute("data-ready", "true");
  await expect(page.locator("#floorScene")).toHaveAttribute("data-scenery", "");
  await expect(page.locator("#floorApp")).not.toHaveClass(/intro/);
});

test("customers walk through the café in first person and pick a table there", async ({
  page,
  request,
  isMobile,
}) => {
  // The walk in through the door alone takes 7 seconds, and the way back to the plan more.
  test.setTimeout(60_000);
  const cafe = await createCafe(request);
  await enter(page, cafe);
  await page.locator("#floorWalk").click();
  await expect(page.locator("#floorApp")).toHaveAttribute("data-view", "walk", { timeout: 15000 });
  await expect(page.locator("#floorWalkHud")).toBeVisible();
  await expect(page.locator("#floorScene")).toHaveAttribute("data-scenery", "street walls ceiling");
  await expect(page.locator(".walk-stick")).toBeVisible({ visible: isMobile });
  await expect(page.locator("#floorWalk")).toBeHidden();
  if (!isMobile) {
    await page.keyboard.down("KeyS");
    await page.waitForTimeout(400);
    await page.keyboard.up("KeyS");
  }
  // Only the labels in view can be tapped.
  await page.locator('.tlabel[data-state="free"]:visible').first().click();
  await expect(page.locator("#floorPanel .status")).toContainText("آزاد است");
  await expect(page.locator("#floorApp")).toHaveAttribute("data-view", "walk");
  await page.locator("#floorPanel [data-close]").first().click();
  await page.locator("#floorWalkExit").click();
  await expect(page.locator("#floorApp")).toHaveAttribute("data-view", "iso", { timeout: 15000 });
  await expect(page.locator("#floorWalk")).toBeVisible();
  await expect(page.locator("#floorScene")).toHaveAttribute("data-scenery", "");
});
