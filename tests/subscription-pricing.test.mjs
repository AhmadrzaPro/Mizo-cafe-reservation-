// The subscription's price: further branches at a discount, a founding price for the first cafés
// to pay, a year paid at once, and the monthly quota of booking messages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";
import { pricedSubscription, subscriptionTerms } from "../worker/src/subscription.js";

const admin = { "oai-authenticated-user-id": "platform-owner" },
  DAY = 86400000;

async function platform(env = {}) {
  const f = await fixture({
    SAAS_ADMIN_AUTH: "oai-header",
    SUBSCRIPTION_CARD_NUMBER: "6219861930664833",
    ...env,
  });
  /** A café with its owner's session and helpers for paying. */
  let owners = 0;
  async function cafe(name = `کافه ${owners + 1}`) {
    const mobile = `0912000${String(++owners).padStart(4, "0")}`,
      c = await f.setupCafe(name, mobile),
      owner = await f.login(c, mobile);
    return {
      ...c,
      owner,
      read: async () => (await f.call("/api/subscription", { cookie: owner })).data,
      pay: (reference, months) =>
        f.call("/api/subscription/card-transfer", {
          method: "POST",
          cookie: owner,
          body: { reference, ...(months ? { months } : {}) },
        }),
    };
  }
  const overview = async () => (await f.call("/api/saas/overview", { headers: admin })).data;
  const review = (id, decision) =>
    f.call(`/api/saas/payments/${id}/${decision}`, { method: "POST", headers: admin });
  return { ...f, cafe, overview, review };
}

test("defaults: 7,000,000 toman for the first branch, 20% off each further one, no founding price", () => {
  const terms = subscriptionTerms({});
  assert.equal(terms.foundingCafes, 0);
  assert.equal(terms.unitPriceRials, 70000000);
  assert.equal(terms.extraBranchPriceRials, 56000000);
  assert.deepEqual(
    [0, 1, 3].map((n) => pricedSubscription(n, terms).monthlyPriceRials),
    [0, 70000000, 182000000],
  );
  const founding = pricedSubscription(3, terms, true);
  assert.equal(founding.foundingDiscountRials, 54600000);
  assert.equal(founding.monthlyPriceRials, 127400000);
  assert.equal(founding.annualPriceRials, 1274000000);
  // The extra-branch price follows a changed base price unless set on its own.
  assert.equal(
    subscriptionTerms({ SUBSCRIPTION_BRANCH_PRICE_RIALS: "30000000" }).extraBranchPriceRials,
    24000000,
  );
  assert.equal(
    subscriptionTerms({ SUBSCRIPTION_EXTRA_BRANCH_PRICE_RIALS: "0" }).extraBranchPriceRials,
    0,
  );
});

test("a further active branch is charged at the extra-branch price", async () => {
  const f = await platform({ SUBSCRIPTION_FOUNDING_CAFES: "0" }),
    c = await f.cafe();
  assert.equal((await c.read()).monthlyPriceRials, 70000000);
  const added = await f.call("/api/branches", {
    method: "POST",
    cookie: c.owner,
    body: { name: "ونک", city: "تهران", link: "vanak" },
  });
  assert.equal(added.status, 201);
  const data = await c.read();
  assert.equal(data.activeBranchCount, 2);
  assert.equal(data.extraBranchPriceRials, 56000000);
  assert.equal(data.monthlyPriceRials, 126000000);
  assert.equal(data.sms.quota, 600);
});

test("the founding price goes to the first cafés to pay, for its months, then ends", async () => {
  const f = await platform({ SUBSCRIPTION_FOUNDING_CAFES: "1" }),
    first = await f.cafe("اولی"),
    second = await f.cafe("دومی");
  // Before anyone pays, both see the founding price and one place left.
  for (const c of [first, second]) {
    const data = await c.read();
    assert.equal(data.founding.active, true);
    assert.equal(data.founding.placesLeft, 1);
    assert.equal(data.monthlyPriceRials, 49000000);
  }
  // A transfer waiting at the founding price holds the place.
  assert.equal((await first.pay("111111")).data.payment.pending.amountRials, 49000000);
  const waiting = await second.read();
  assert.equal(waiting.founding.active, false);
  assert.equal(waiting.monthlyPriceRials, 70000000);
  const [pending] = (await f.overview()).pendingPayments;
  assert.equal(pending.founding, true);

  // A rejected transfer frees the place again.
  await f.review(pending.id, "reject");
  assert.equal((await second.read()).founding.active, true);

  // The first approved payment locks the price in for 12 months.
  const paid = (await first.pay("222222")).data.payment.pending;
  const approved = await f.review(paid.id, "approve");
  assert.equal(approved.status, 200);
  const data = await first.read();
  const months = (Date.parse(data.founding.until) - Date.now()) / (30.4 * DAY);
  assert.ok(months > 11.8 && months < 12.2, String(months));
  assert.equal(data.monthlyPriceRials, 49000000);
  assert.equal((await second.read()).founding.active, false);
  const cafes = (await f.overview()).cafes;
  assert.equal(cafes.find((c) => c.name === "اولی").founding, true);
  assert.equal(cafes.find((c) => c.name === "دومی").monthlyPriceRials, 70000000);

  // Once it ends, the café pays the full price.
  f.DB.raw
    .prepare("UPDATE saas_subscriptions SET founding_until=? WHERE founding_until IS NOT NULL")
    .run(new Date(Date.now() - DAY).toISOString());
  const ended = await first.read();
  assert.equal(ended.founding.active, false);
  assert.equal(ended.monthlyPriceRials, 70000000);
});

test("a year paid at once costs ten months and adds 365 days", async () => {
  const f = await platform({ SUBSCRIPTION_FOUNDING_CAFES: "0" }),
    c = await f.cafe();
  const before = await c.read();
  assert.equal(before.annualPriceRials, 700000000);
  assert.equal(before.annualMonthsCharged, 10);
  const pending = (await c.pay("333333", 12)).data.payment.pending;
  assert.equal(pending.amountRials, 700000000);
  assert.equal(pending.months, 12);
  assert.equal((await f.overview()).pendingPayments[0].months, 12);
  await f.review(pending.id, "approve");
  const days = (Date.parse((await c.read()).currentPeriodEndsAt) - Date.now()) / DAY;
  assert.ok(days > 364.9 && days <= 365, String(days));
  // Anything but 1 or 12 months is refused.
  assert.equal((await c.pay("444444", 6)).status, 400);
});

test("booking messages stop at the monthly quota until the platform owner adds credit", async () => {
  const f = await platform({ SMS_MONTHLY_QUOTA_PER_BRANCH: "2" }),
    c = await f.cafe();
  let guests = 0;
  // Each booking by another guest: one mobile may hold only three active bookings.
  const sent = async () => {
    const r = await f.book(c, { mobile: `0935000${String(++guests).padStart(4, "0")}` });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return {
      ...f.DB.raw
        .prepare(
          "SELECT status,error FROM sms_messages WHERE kind='confirmation' ORDER BY created_at DESC,rowid DESC LIMIT 1",
        )
        .get(),
    };
  };
  assert.equal((await sent()).status, "demo_sent");
  assert.equal((await sent()).status, "demo_sent");
  assert.deepEqual(await sent(), { status: "skipped", error: "monthly_quota" });
  let sms = (await c.read()).sms;
  assert.deepEqual([sms.used, sms.quota, sms.credit], [2, 2, 0]);

  // Only the platform owner adds credit, as a whole number.
  const cafeId = (await f.overview()).cafes[0].id,
    credit = (body, headers = admin) =>
      f.call(`/api/saas/cafes/${cafeId}/sms-credit`, { method: "POST", headers, body });
  assert.equal((await credit({ add: 1 }, {})).status, 403);
  assert.equal((await credit({ add: 1.5 })).status, 400);
  const added = await credit({ add: 1 });
  assert.equal(added.status, 200);
  assert.equal(added.data.cafes[0].sms.credit, 1);

  assert.equal((await sent()).status, "demo_sent");
  assert.equal((await sent()).error, "monthly_quota");
  sms = (await c.read()).sms;
  assert.deepEqual([sms.used, sms.credit], [3, 0]);
});

test("a quota of 0 means booking messages are not limited", async () => {
  const f = await platform({ SMS_MONTHLY_QUOTA_PER_BRANCH: "0" }),
    c = await f.cafe();
  for (let i = 0; i < 4; i++)
    assert.equal((await f.book(c, { mobile: `0935100000${i}` })).status, 201);
  const skipped = f.DB.raw
    .prepare("SELECT COUNT(*) AS n FROM sms_messages WHERE status='skipped'")
    .get();
  assert.equal(skipped.n, 0);
  assert.equal((await c.read()).sms.limited, false);
});
