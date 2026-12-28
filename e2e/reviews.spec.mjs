import {
  GUEST,
  api,
  bookThroughPage,
  createCafe,
  expect,
  openFloor,
  signInOwner,
  test,
} from "./fixtures.mjs";

test("a guest rates a visit, and the owner shows the comment on the booking page", async ({
  page,
  request,
}) => {
  test.slow();
  const cafe = await createCafe(request);
  await signInOwner(page, cafe);

  // The owner turns the survey on.
  await page.goto(cafe.url);
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
  await page.locator("#openReviews").click();
  await expect(page.locator("#reviewsList")).toContainText("نظرسنجی را روشن کنید");
  await page.locator("#reviewsPanelDialog .toggle").click();
  await expect(page.locator("#reviewsSwitchNote")).toContainText("سهمیه‌ی پیامک");

  // A visit is finished; tracking leads to the survey.
  const code = await bookThroughPage(page, cafe, { name: "سارا احمدی" });
  await api(page, "PATCH", `${cafe.api}/operations/reservations/${code}`, { status: "completed" });
  await page.locator("#floorTrack").click();
  await page.locator("#trackingCode").fill(code);
  await page.locator("#trackingMobile").fill(GUEST);
  await page.locator('#trackingForm button[type="submit"]').click();
  await expect(page.locator("#rateVisit")).toBeVisible();
  const { reviewToken } = await api(page, "POST", `/api/reservations/${code}`, { mobile: GUEST });

  // The link of the SMS opens the same survey on its own page.
  await page.goto(`/r/${reviewToken}`);
  await expect(page.locator("#surveyBody")).toContainText("سارا احمدی، چطور بود؟");
  await expect(page.locator("#floorApp")).toBeHidden();
  await page.locator('#surveyForm button[type="submit"]').click();
  await expect(page.locator("#surveyForm .form-error")).toContainText("ستاره انتخاب کنید");
  await page.locator('#surveyForm input[value="5"]').check();
  await expect(page.locator(".star-word")).toHaveText("عالی");
  await page.locator("#surveyForm textarea").fill("لاته‌اش <b>عالی</b> بود");
  await page.locator('#surveyForm button[type="submit"]').click();
  await expect(page.locator("#surveyBody")).toContainText("ممنون از نظرتان");
  // Leaving the survey goes on to the café.
  await page.locator("#surveyDialog .dialog-close").click();
  await expect(page.locator("#floorApp")).toBeVisible();
  await expect(page.locator("#floorReviews")).toBeHidden();

  // The owner shows it; customers then see it by first name.
  await openFloor(page, cafe);
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
  await page.locator("#openReviews").click();
  await expect(page.locator("#reviewsStats")).toContainText("۱ پاسخ از ۱ نظرسنجی");
  await page.locator('#reviewsFilter [data-filter="low"]').click();
  await expect(page.locator("#reviewsList")).toContainText("نظری در این دسته نیست");
  await page.locator('#reviewsFilter [data-filter="all"]').click();
  await page.locator("#reviewsList [data-publish]").check();
  await expect(page.locator("#floorReviews")).not.toHaveAttribute("hidden", "");
  await openFloor(page, cafe);
  await page.locator("#floorReviews").click();
  await expect(page.locator("#reviewsBody article")).toContainText("لاته‌اش <b>عالی</b> بود");
  await expect(page.locator("#reviewsBody article")).toContainText("سارا");
  await expect(page.locator("#reviewsBody article")).not.toContainText("احمدی");
});
