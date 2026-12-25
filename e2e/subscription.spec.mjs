import { createCafe, expect, signInOwner, test } from "./fixtures.mjs";
import { faDigitsToLatin } from "./text.mjs";

test("a café pays its subscription card to card and the platform owner approves it", async ({
  page,
  browser,
  request,
}) => {
  const cafe = await createCafe(request);
  await signInOwner(page, cafe);
  await page.goto(cafe.url);
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
  await page.locator("#openSubscription").click();
  await expect(page.locator("#subscriptionCardPayment .card-number")).toContainText(
    "6219 8619 3066 4833",
  );
  // The fee line by line, the SMS quota, and a year paid at once.
  await expect(page.locator("#subscriptionBreakdown")).toContainText("شعبه اول");
  await expect(page.locator("#subscriptionSms")).toContainText("پیامک‌های ۳۰ روز اخیر");
  await page.locator("#subscriptionCardPayment input[name=months][value='12']").check();
  await page.locator("#subscriptionCardPayment input[name=reference]").fill("۷۷۷۸۸۸۹۹۹");
  await page.locator("#subscriptionCardPayment button[type=submit]").click();
  await expect(page.locator("#subscriptionCardPayment")).toContainText("777888999");
  await expect(page.locator("#subscriptionCardPayment")).toContainText("پرداخت سالانه");

  const console = await browser.newContext({
    extraHTTPHeaders: { "oai-authenticated-user-id": "platform-owner" },
  });
  const saas = await console.newPage();
  saas.on("dialog", (d) => d.accept());
  await saas.goto("/saas-admin");
  const row = saas.locator(".saas-payment-row", { hasText: cafe.name });
  await expect(row).toContainText("777888999");
  await expect(row).toContainText("سالانه (۱۲ ماه)");
  await row.locator("[data-decision=approve]").click();
  await expect(row).toHaveCount(0);
  await console.close();

  await page.goto(cafe.url);
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
  await page.locator("#openSubscription").click();
  await expect(page.locator("#subscriptionStatus")).toHaveText("فعال");
});

test("after the grace period the café's online booking pauses and the owner is told", async ({
  page,
  request,
}) => {
  const cafe = await createCafe(request);
  await signInOwner(page, cafe);
  await page.request.get(`/__e2e/trial-ended?cafe=${cafe.slug}&days=5`);
  await page.goto(cafe.url);
  await page.getByRole("button", { name: "پنل مدیر کافه" }).first().click();
  await expect(page.locator("#subscriptionNotice")).toContainText("رزرو آنلاین مشتریان بسته شده");

  const customer = await page.context().browser().newPage();
  await customer.goto(cafe.url);
  await expect(customer.locator("#floorNotice")).toHaveText(
    "رزرو آنلاین این کافه موقتاً متوقف است.",
  );
  await customer.close();
});

test("the platform console lists cafés as text, shows the price and saves a café's subscription", async ({
  browser,
  request,
}) => {
  const name = `<img src=x onerror=alert(1)> کافه ${Date.now()}`,
    cafe = await createCafe(request, name);
  const console = await browser.newContext({
    extraHTTPHeaders: { "oai-authenticated-user-id": "platform-owner" },
  });
  const saas = await console.newPage();
  await saas.goto("/saas-admin");
  await expect(saas.locator("#saasUnitPrice")).toHaveText(
    "۵٬۰۰۰٬۰۰۰ تومان شعبه اول · ۴٬۰۰۰٬۰۰۰ تومان هر شعبه دیگر",
  );
  await expect(saas.locator("#saasTerms")).toContainText("سالانه: ۱۲ ماه با قیمت ۱۰ ماه");
  const row = saas.locator(".saas-cafe-row", { hasText: cafe.name });
  await expect(row.locator("h3")).toHaveText(name);
  await expect(row.locator("img")).toHaveCount(0);
  await expect(row.locator(".saas-status")).toHaveValue("trial");

  await row.locator(".saas-status").selectOption("active");
  await row.locator(".saas-save").click();
  await expect(saas.locator("#saasError")).toHaveText("");
  await expect(
    saas.locator(".saas-cafe-row", { hasText: cafe.name }).locator(".saas-status"),
  ).toHaveValue("active");
  await saas.reload();
  await expect(
    saas.locator(".saas-cafe-row", { hasText: cafe.name }).locator(".saas-status"),
  ).toHaveValue("active");
  await console.close();
});

test("on a host without sign-in headers, the platform owner signs in to the console by SMS", async ({
  browser,
  request,
}) => {
  const cafe = await createCafe(request, `کافه کنسول ${Date.now()}`);
  const console = await browser.newContext({ extraHTTPHeaders: { "x-e2e-saas": "sms" } });
  const saas = await console.newPage();
  await saas.goto("/saas-admin");
  await expect(saas.locator("#saasSignIn")).toBeVisible();
  await expect(saas.locator("#saasConsole")).toBeHidden();

  await saas.locator("#saasMobile").fill("09121112233");
  await saas.locator("#saasSignInButton").click();
  await expect(saas.locator("#saasSignInError")).toHaveText("این شماره مدیر پلتفرم میزو نیست.");

  await saas.locator("#saasMobile").fill("۰۹۳۵۰۰۰۰۰۰۰");
  await saas.locator("#saasSignInButton").click();
  const demo = saas.locator("#saasDemoCode");
  await expect(demo).toContainText("کد ورود");
  const code = faDigitsToLatin((await demo.textContent()) || "").replace(/\D/g, "");
  await saas.locator("#saasCode").fill(code);
  await saas.locator("#saasSignInButton").click();
  await expect(saas.locator("#saasConsole")).toBeVisible();
  await expect(saas.locator(".saas-cafe-row", { hasText: cafe.name })).toBeVisible();

  // The session survives a reload, and signing out closes the console again.
  await saas.reload();
  await expect(saas.locator("#saasConsole")).toBeVisible();
  await saas.locator("#saasLogout").click();
  await expect(saas.locator("#saasSignIn")).toBeVisible();
  await saas.reload();
  await expect(saas.locator("#saasSignIn")).toBeVisible();
  await console.close();
});
