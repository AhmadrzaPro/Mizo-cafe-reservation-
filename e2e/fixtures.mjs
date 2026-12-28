// Shared browser-test helpers. Every page fails its test on a script error, a console error or a
// Content-Security-Policy violation.
import { test as base, expect } from "@playwright/test";

export { expect };

export const GUEST = "09121110000";

export const test = base.extend({
  // Whether the café page asks the visitor who they are. Off by default: this device already
  // answered, so the question does not stand in the way of every other test.
  askGuest: [false, { option: true }],
  // Whether the test has the server refuse a request: Chrome logs the 409 as a console error.
  expectConflict: [false, { option: true }],
  page: async ({ page, askGuest, expectConflict }, use) => {
    const problems = [];
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      if (expectConflict && /status of 409/.test(message.text())) return;
      problems.push(`console: ${message.text()}`);
    });
    // Runs in the page, where the CSP reports violations as events.
    await page.addInitScript(() =>
      globalThis.document.addEventListener("securitypolicyviolation", (event) =>
        console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`),
      ),
    );
    if (!askGuest) await knownGuest(page);
    await use(page);
    expect(problems, "the page logged errors").toEqual([]);
  },
});

/**
 * Makes a page, or every page of a browser context, a device whose visitor already said who they
 * are, so the café page does not ask.
 */
export function knownGuest(target) {
  return target.addInitScript(() =>
    globalThis.localStorage.setItem(
      "mizo.guest",
      JSON.stringify({ name: "مهمان آزمون", gender: "female" }),
    ),
  );
}

let cafes = 0;
/**
 * Creates a café through the public setup API and returns its slug, owner and URLs. Each café gets
 * its own owner mobile, because setup allows only a few new cafés per owner.
 */
export async function createCafe(
  request,
  // The workers share one server: the same name twice would mix their cafés up in the console.
  name = `کافه آزمون ${test.info().workerIndex}-${++cafes}`,
) {
  const owner = `0912${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
  const response = await request.post("/api/setup", {
    data: {
      cafeName: name,
      city: "تهران",
      branchName: "مرکزی",
      ownerMobile: owner,
      ownerName: "مالک",
    },
  });
  expect(response.status()).toBe(201);
  const data = await response.json();
  return {
    name,
    owner,
    slug: data.cafe.slug,
    branchId: data.branches[0].id,
    url: `/?cafe=${data.cafe.slug}`,
    api: `/api/cafes/${data.cafe.slug}/branches/main`,
  };
}

/**
 * Calls the API from inside the page, so the browser's own (Secure) session cookie is sent. The
 * test request context does not send Secure cookies to http://127.0.0.1.
 */
export async function api(page, method, path, body) {
  if (page.url() === "about:blank") await page.goto("/");
  const result = await page.evaluate(
    async ([method, path, body]) => {
      const response = await fetch(path, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, data: await response.json() };
    },
    [method, path, body],
  );
  expect(result.status, `${method} ${path}`).toBeLessThan(300);
  return result.data;
}

/** Signs the owner in with the demo OTP code; the session cookie lands in the page's browser. */
export async function signInOwner(page, cafe) {
  const otp = await api(page, "POST", "/api/auth/request", {
    cafeSlug: cafe.slug,
    mobile: cafe.owner,
  });
  await api(page, "POST", "/api/auth/verify", {
    cafeSlug: cafe.slug,
    mobile: cafe.owner,
    code: otp.demoCode,
    challengeId: otp.challengeId,
  });
}

/** Opens the café's floor and waits until its tables and free times are drawn. */
export async function openFloor(page, cafe) {
  await page.goto(cafe.url);
  await expect(page.locator("#floorApp")).toBeVisible();
  await expect(page.locator("#floorTimeLabel")).toHaveText(/[۰-۹]/);
}

/**
 * Books the first free table at the first free time on the floor; returns the tracking code.
 * Tables are picked from the table list, the same booking path as tapping one in 3D.
 */
export async function bookThroughPage(page, cafe, { name = "مهمان آزمون", mobile = GUEST } = {}) {
  await openFloor(page, cafe);
  await page.locator("#floorListToggle").click();
  await page.locator("#floorList .list-table.free").first().click();
  await page.locator("#f-name").fill(name);
  await page.locator("#f-phone").fill(mobile);
  await page.locator("#floorPanel [data-book]").click();
  await expect(page.locator("#floorTrackingCode")).toHaveText(/^RMA-/);
  return (await page.locator("#floorTrackingCode").textContent()).trim();
}
