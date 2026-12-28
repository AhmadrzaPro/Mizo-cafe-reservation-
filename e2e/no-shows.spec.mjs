import { GUEST, api, bookThroughPage, createCafe, expect, signInOwner, test } from "./fixtures.mjs";

test("a guest who missed two bookings is asked for a deposit, and staff see why", async ({
  page,
  request,
}) => {
  test.slow();
  const cafe = await createCafe(request);
  await signInOwner(page, cafe);
  await page.goto(cafe.url);
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
  await page.locator(".payments-feature").click();
  await expect(page.locator("#noShowDeposit")).not.toBeChecked();
  await page.locator("#noShowDeposit").check();
  await page.locator("#savePaymentSettings").click();
  await expect(page.locator("#savePaymentSettings")).toHaveText("ذخیره شد ✓");

  for (let i = 0; i < 2; i++) {
    const code = await bookThroughPage(page, cafe);
    await expect(page.locator("#floorPanel [data-pay]")).toHaveCount(0);
    await api(page, "PATCH", `${cafe.api}/operations/reservations/${code}`, { status: "no_show" });
  }
  const last = await bookThroughPage(page, cafe),
    { date } = await api(page, "POST", `/api/reservations/${last}`, { mobile: GUEST });
  await expect(page.locator("#floorPanel")).toContainText("رزرو در انتظار پرداخت است");
  await expect(page.locator("#floorPanel")).toContainText("بدون مراجعه مانده‌اند");
  await expect(page.locator("#floorPanel [data-pay]")).toBeVisible();

  await page.locator("#floorPanel [data-close]").first().click();
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
  await page.locator("#openOperations").click();
  await page.locator("#opsDate").evaluate((input, day) => {
    input.dataset.iso = day;
    input.dispatchEvent(new Event("change"));
  }, date);
  await page.locator("#opsStatusFilter").selectOption("pending");
  await expect(page.locator("#opsReservationList")).toContainText("۲ بار نیامده");
});
