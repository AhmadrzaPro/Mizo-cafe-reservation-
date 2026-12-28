// The public price list behind the sales page: it follows the platform's settings, counts the
// founding places still open, and links the showcase café only when it exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";

test("the price list follows the defaults and is public", async () => {
  const f = await fixture();
  const r = await f.call("/api/pricing");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("cache-control"), /max-age=60/);
  assert.equal(r.data.unitPriceRials, 70000000);
  assert.equal(r.data.extraBranchPriceRials, 56000000);
  assert.equal(r.data.annualPriceRials, 700000000);
  assert.equal(r.data.trialDays, 14);
  assert.equal(r.data.smsPerBranch, 300);
  assert.equal(r.data.smsPack, null);
  // The founding price is off unless the platform opens places for it.
  assert.equal(r.data.founding, null);
  const open = (await (await fixture({ SUBSCRIPTION_FOUNDING_CAFES: "50" })).call("/api/pricing"))
    .data.founding;
  assert.deepEqual(open, {
    discountPercent: 30,
    months: 12,
    cafes: 50,
    placesLeft: 50,
    priceRials: 49000000,
  });
  assert.equal(r.data.showcase, null);
  assert.equal(r.data.supportPhone, null);
  assert.equal((await f.call("/api/pricing", { method: "POST", body: {} })).status, 405);
});

test("the price list follows the settings, and founding places close as cafés take them", async () => {
  const f = await fixture({
    SUBSCRIPTION_BRANCH_PRICE_RIALS: "30000000",
    SUBSCRIPTION_TRIAL_DAYS: "30",
    SUBSCRIPTION_FOUNDING_CAFES: "1",
    SMS_PACK_PRICE_RIALS: "4000000",
    SUPPORT_PHONE: " 021-91001234 ",
    SUBSCRIPTION_CARD_NUMBER: "6219861930664833",
  });
  let data = (await f.call("/api/pricing")).data;
  assert.equal(data.unitPriceRials, 30000000);
  assert.equal(data.trialDays, 30);
  assert.equal(data.founding.priceRials, 21000000);
  assert.deepEqual(data.smsPack, { size: 500, priceRials: 4000000 });
  assert.equal(data.supportPhone, "021-91001234");

  // A café's founding-price transfer waiting for review holds the only place.
  const cafe = await f.setupCafe(),
    cookie = await f.login(cafe);
  await f.call("/api/subscription/card-transfer", {
    method: "POST",
    cookie,
    body: { reference: "123456" },
  });
  data = (await f.call("/api/pricing")).data;
  assert.equal(data.founding, null);
});

test("the showcase café is linked by its booking link, only when it exists", async () => {
  const f = await fixture({ SHOWCASE_CAFE: "no-such-cafe" });
  assert.equal((await f.call("/api/pricing")).data.showcase, null);
  const cafe = await f.setupCafe("کافه نمونه");
  f.env.SHOWCASE_CAFE = cafe.slug;
  assert.deepEqual((await f.call("/api/pricing")).data.showcase, {
    url: `/${cafe.slug}`,
    name: "کافه نمونه",
  });
  // A café with its own link name is shown at that link.
  f.DB.raw.prepare("UPDATE cafes SET link_slug='narenj' WHERE slug=?").run(cafe.slug);
  f.env.SHOWCASE_CAFE = "NARENJ";
  assert.equal((await f.call("/api/pricing")).data.showcase.url, "/narenj");
});
