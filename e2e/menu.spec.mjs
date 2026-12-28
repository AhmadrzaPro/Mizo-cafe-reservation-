import { GUEST, api, createCafe, expect, openFloor, signInOwner, test } from "./fixtures.mjs";

const openPanel = async (page, cafe) => {
  await page.goto(cafe.url);
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
};

test("the owner writes the menu, a customer pre-orders from it, and the staff see the order", async ({
  page,
  request,
}) => {
  test.slow();
  const cafe = await createCafe(request);
  await signInOwner(page, cafe);

  // The menu: from the sample, with one price changed, one item added and one taken off sale.
  await openPanel(page, cafe);
  await page.locator("#openMenuEditor").click();
  await expect(page.locator("#menuDialog")).toBeVisible();
  await page.locator("#menuSampleFill").click();
  const latte = page.locator(".menu-row").filter({ has: page.locator('input[value="لاته"]') });
  await latte.locator('[data-field="price"]').fill("۱۴۵۰۰۰");
  await page.locator('[data-menu-add="dessert"]').click();
  const added = page.locator('[data-category="dessert"] .menu-row').last();
  await added.locator('[data-field="name"]').fill("باقلوا");
  await page.locator("#saveMenu").click();
  await expect(page.locator("#menuStatus")).toContainText("قیمت «باقلوا»");
  await added.locator('[data-field="price"]').fill("95000");
  await page
    .locator(".menu-row")
    .filter({ has: page.locator('input[value="موکا"]') })
    .locator('[data-field="available"]')
    .uncheck();
  await page.locator("#saveMenu").click();
  await expect(page.locator("#menuStatus")).toHaveText("منو ذخیره شد ✓");
  await page.locator("#menuDialog .back-btn").click();
  await expect(page.locator("#adminDialog")).toBeVisible();

  // The customer picks two lattes and a baklava, and changes their mind about one.
  await openFloor(page, cafe);
  await page.locator("#floorListToggle").click();
  await page.locator("#floorList .list-table.free").first().click();
  await page.locator("#f-name").fill("نیما");
  await page.locator("#f-phone").fill(GUEST);
  await page.locator("#f-order [data-order-toggle]").click();
  await expect(page.locator("#f-order")).not.toContainText("موکا");
  const add = (name) => page.getByRole("button", { name: `افزودن ${name}`, exact: true });
  await add("لاته").click();
  await add("لاته").click();
  await add("اسپرسو").click();
  await page.getByRole("button", { name: "کم کردن اسپرسو" }).click();
  await page.locator('#f-order [data-order-cat="dessert"]').click();
  await add("باقلوا").click();
  await expect(page.locator("#f-order .order-total")).toContainText("۳۸۵٬۰۰۰");
  await expect(page.locator("#f-name")).toHaveValue("نیما");
  await page.locator("#floorPanel [data-book]").click();
  await expect(page.locator("#floorTrackingCode")).toHaveText(/^RMA-/);
  await expect(page.locator("#floorPanel .order-list")).toContainText("۲ × لاته");
  await expect(page.locator("#floorPanel .order-list")).toContainText("۳۸۵٬۰۰۰");
  const code = (await page.locator("#floorTrackingCode").textContent()).trim(),
    booked = await page.evaluate(
      ([code, mobile]) =>
        fetch(`/api/reservations/${code}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mobile }),
        }).then((r) => r.json()),
      [code, GUEST],
    );

  // Tracking shows it too.
  await page.locator("#floorTrack").click();
  await page.locator("#trackingCode").fill(code);
  await page.locator("#trackingMobile").fill(GUEST);
  await page.locator('#trackingForm button[type="submit"]').click();
  await expect(page.locator("#trackingResult .order-list")).toContainText("باقلوا");

  // The dashboard, on the booking's day: the bar's list, and the order in the reservation.
  await openPanel(page, cafe);
  await page.locator("#openOperations").click();
  await page.locator("#opsDate").evaluate((input, date) => {
    input.dataset.iso = date;
    input.dispatchEvent(new Event("change"));
  }, booked.date);
  await expect(page.locator("#opsPreorders")).toContainText("۲× لاته");
  await expect(page.locator(".ops-reservation-row").first()).toContainText("پیش‌سفارش ۳۸۵٬۰۰۰");
  await page.locator(".ops-reservation-row").first().click();
  await expect(page.locator("#opsOrder")).toContainText("باقلوا");
});

test.describe("when the server refuses the order", () => {
  test.use({ expectConflict: true });
  test("a menu changed while a customer chooses is shown again, and nothing is lost", async ({
    page,
    request,
  }) => {
    test.slow();
    const cafe = await createCafe(request);
    await signInOwner(page, cafe);
    const item = (name, priceRials) => ({ category: "coffee", name, priceRials }),
      { items } = await api(page, "PUT", `${cafe.api}/menu`, {
        items: [item("لاته", 1400000), item("موکا", 1500000)],
      });
    await openFloor(page, cafe);
    await page.locator("#floorListToggle").click();
    await page.locator("#floorList .list-table.free").first().click();
    await page.locator("#f-name").fill("نیما");
    await page.locator("#f-phone").fill(GUEST);
    await page.locator("#f-order [data-order-toggle]").click();
    await page.getByRole("button", { name: "افزودن لاته" }).click();
    await page.getByRole("button", { name: "افزودن موکا" }).click();
    await api(page, "PUT", `${cafe.api}/menu`, { items: [items[0]] });
    await page.locator("#floorPanel [data-book]").click();
    await expect(page.locator("#f-err")).toContainText("منوی کافه تغییر کرده است");
    await expect(page.locator("#f-name")).toHaveValue("نیما");
    await expect(page.locator("#f-order .order-total")).toContainText("۱۴۰٬۰۰۰");
    await page.locator("#floorPanel [data-book]").click();
    await expect(page.locator("#floorTrackingCode")).toHaveText(/^RMA-/);

    // Pre-ordering switched off: the form no longer offers it.
    await openPanel(page, cafe);
    await page.locator("#openMenuEditor").click();
    await page.locator("#menuDialog .menu-switch .toggle").click();
    await expect(page.locator("#menuSwitchNote")).toContainText("نمایش داده نمی‌شود");
    await openFloor(page, cafe);
    await page.locator("#floorListToggle").click();
    await page.locator("#floorList .list-table.free").first().click();
    await expect(page.locator("#f-name")).toBeVisible();
    await expect(page.locator("#f-order")).toBeHidden();
  });
});
