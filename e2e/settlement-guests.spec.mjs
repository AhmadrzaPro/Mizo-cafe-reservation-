// Deposits owed to a café, from both sides, and deleting a guest's data.
import { api, bookThroughPage, createCafe, expect, signInOwner, test } from "./fixtures.mjs";

const IBAN = "IR820540102680020817909002";

test("a café gives its Sheba, and the platform owner records a payout to it", async ({
  page,
  request,
}) => {
  test.slow();
  const cafe = await createCafe(request),
    // One of its own, so deleting it never touches another test's guest.
    mobile = `0935${String(Date.now()).slice(-7)}`;
  await signInOwner(page, cafe);
  const settings = await api(page, "GET", `${cafe.api}/settings`);
  await api(page, "PUT", `${cafe.api}/settings`, {
    ...settings,
    cafeName: cafe.name,
    branchName: "مرکزی",
    depositEnabled: true,
    depositAmountRials: 500000,
    depositMode: "fixed",
    depositPeakOnly: false,
  });
  const origin = test.info().project.use.baseURL;
  await page.route("https://sandbox.zarinpal.com/**", (route) =>
    route.fulfill({
      status: 303,
      headers: {
        location: `${origin}/api/payments/zarinpal/callback?Authority=${route.request().url().split("/").pop()}&Status=OK`,
      },
    }),
  );
  const code = await bookThroughPage(page, cafe, { mobile });
  await page.locator("#floorPanel [data-pay]").click();
  await expect(page.locator("#paymentReturn")).toContainText("پرداخت با موفقیت انجام شد");
  for (const status of ["arrived", "completed"])
    await api(page, "PATCH", `${cafe.api}/operations/reservations/${code}`, { status });

  page.on("dialog", (dialog) => dialog.accept());
  await page.goto(cafe.url);
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
  await page.locator(".payments-feature").click();
  await expect(page.locator("#settlementDue")).toHaveText(/^۵۰[,٬]۰۰۰ تومان$/);
  await page.locator("#payoutHolder").fill("مالک کافه");
  await page.locator("#payoutIban").fill(IBAN);
  await page.locator("#savePayoutAccount").click();
  await expect(page.locator("#savePayoutAccount")).toHaveText("ذخیره شد ✓");

  await page.setExtraHTTPHeaders({ "oai-authenticated-user-id": "platform-owner" });
  await page.goto("/saas-admin");
  const row = page.locator(".saas-settlement-row").filter({ hasText: cafe.name });
  await expect(row).toContainText("IR82 0540");
  await expect(row.locator("input[name=amount]")).toHaveValue("۵۰٬۰۰۰");
  const reference = String(Date.now());
  await row.locator("input[name=reference]").fill(reference);
  await row.getByRole("button", { name: "ثبت واریز" }).click();
  await expect(row.locator("form")).toHaveCount(0);
  await page.locator("#saasPayouts summary").click();
  await expect(
    page.locator("#saasPayoutList article").filter({ hasText: reference }),
  ).toBeVisible();

  // The same guest then asks for their data to be deleted.
  await page.locator("#saasGuestMobile").fill(mobile);
  await page.locator("#saasGuestFind").click();
  await expect(page.locator("#saasGuestResult")).toContainText(cafe.name);
  await page.getByRole("button", { name: "حذف همه‌ی اطلاعات" }).click();
  await expect(page.locator("#saasGuestResult")).toContainText("حذف شد");
});

test.describe(() => {
  test.use({ expectConflict: true });
  test("the owner deletes a guest from the customer club, once their booking is over", async ({
    page,
    request,
  }) => {
    const cafe = await createCafe(request);
    await signInOwner(page, cafe);
    const code = await bookThroughPage(page, cafe, { name: "نیلوفر آزمون" });
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto(cafe.url);
    await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
    await page.locator("#openLoyalty").click();
    const guest = page.locator("#loyaltyList article").filter({ hasText: "نیلوفر آزمون" }),
      erase = guest.getByRole("button", { name: "حذف اطلاعات" });
    await erase.click();
    await expect(page.locator("#loyaltyError")).toContainText("رزرو باز");
    await api(page, "PATCH", `${cafe.api}/operations/reservations/${code}`, {
      status: "cancelled",
    });
    await erase.click();
    await expect(guest).toHaveCount(0);
    await expect(page.locator("#loyaltyError")).toBeEmpty();
  });
});
