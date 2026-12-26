// Paying the subscription and buying SMS packs online, against a fake ZarinPal: start, callback,
// verification, the failure paths, and the demo simulation. No request leaves the process.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";
import { subscriptionPaymentOptions } from "../worker/src/subscription.js";

const gatewayEnv = {
    PAYMENT_GATEWAY: "zarinpal",
    ZARINPAL_MERCHANT_ID: "00000000-0000-0000-0000-000000000000",
    ZARINPAL_SANDBOX: "true",
    SUBSCRIPTION_FOUNDING_CAFES: "0",
    SMS_PACK_PRICE_RIALS: "5000000",
  },
  DAY = 86400000;
let authorities = 0;

/** Replaces fetch with a fake ZarinPal; `verify` decides each verification's answer. */
function fakeZarinpal(
  t,
  { verify = () => ({ data: { code: 100, ref_id: 55443322, card_pan: "6037**9876" } }) } = {},
) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const body = JSON.parse(init.body),
      kind = String(url).endsWith("/request.json") ? "request" : "verify";
    calls.push({ kind, body });
    const answer =
      kind === "request"
        ? { data: { code: 100, authority: `S${"0".repeat(30)}${++authorities}` }, errors: [] }
        : await verify(body);
    return new Response(JSON.stringify(answer), {
      headers: { "content-type": "application/json" },
    });
  });
  return calls;
}

async function owner(env = {}) {
  const f = await fixture({ ...gatewayEnv, ...env }),
    cafe = await f.setupCafe(),
    cookie = await f.login(cafe);
  const read = async () => (await f.call("/api/subscription", { cookie })).data;
  const pay = (body) => f.call("/api/subscription/pay", { method: "POST", cookie, body });
  const callback = (redirectUrl, status = "OK") =>
    f.call(
      `/api/subscription/zarinpal/callback?Authority=${redirectUrl.split("/").pop()}&Status=${status}`,
    );
  return { ...f, cafe, cookie, read, pay, callback };
}

test("a month paid online is verified on return and extends the subscription at once", async (t) => {
  const calls = fakeZarinpal(t),
    f = await owner();
  assert.equal((await f.read()).payment.online, "zarinpal");
  const started = await f.pay({ kind: "subscription", months: 1 });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.match(
    started.data.redirectUrl,
    /^https:\/\/sandbox\.zarinpal\.com\/pg\/StartPay\/S0+\d+$/,
  );
  assert.equal(calls[0].body.amount, 50000000);
  assert.match(calls[0].body.callback_url, /\/api\/subscription\/zarinpal\/callback$/);

  const back = await f.callback(started.data.redirectUrl);
  assert.equal(back.status, 303);
  assert.equal(back.headers.get("location"), `/?cafe=${f.cafe.slug}&subscription=success`);
  assert.equal(calls[1].kind, "verify");
  assert.equal(calls[1].body.amount, 50000000);

  const data = await f.read();
  assert.equal(data.status, "active");
  const days = (Date.parse(data.currentPeriodEndsAt) - Date.now()) / DAY;
  assert.ok(days > 29.9 && days <= 30, String(days));
  assert.ok(data.events.some((e) => e.type === "payment_online" && /55443322/.test(e.note)));
  const row = f.DB.raw.prepare("SELECT * FROM subscription_payments").get();
  assert.deepEqual([row.status, row.reference, row.card_last4], ["approved", "55443322", "9876"]);

  // A repeated callback neither verifies again nor adds another month.
  assert.equal(
    (await f.callback(started.data.redirectUrl)).headers.get("location"),
    `/?cafe=${f.cafe.slug}&subscription=success`,
  );
  assert.equal(calls.length, 2);
  assert.equal((await f.read()).currentPeriodEndsAt, data.currentPeriodEndsAt);
  // Nothing waits for the console's review: online payments are applied on return.
  assert.equal(
    f.DB.raw.prepare("SELECT COUNT(*) AS n FROM subscription_payments WHERE status='pending'").get()
      .n,
    0,
  );
});

test("a year paid online costs ten months and adds 365 days", async (t) => {
  const calls = fakeZarinpal(t),
    f = await owner();
  const started = await f.pay({ kind: "subscription", months: 12 });
  assert.equal(calls[0].body.amount, 500000000);
  await f.callback(started.data.redirectUrl);
  const days = (Date.parse((await f.read()).currentPeriodEndsAt) - Date.now()) / DAY;
  assert.ok(days > 364.9 && days <= 365, String(days));
});

test("an SMS pack bought online adds its messages as credit", async (t) => {
  const calls = fakeZarinpal(t),
    f = await owner();
  assert.deepEqual((await f.read()).payment.smsPack, { size: 500, priceRials: 5000000 });
  const started = await f.pay({ kind: "sms", packs: 2 });
  assert.equal(calls[0].body.amount, 10000000);
  await f.callback(started.data.redirectUrl);
  const data = await f.read();
  assert.equal(data.sms.credit, 1000);
  assert.ok(data.events.some((e) => e.type === "sms_pack"));
  // The subscription period is untouched by an SMS pack.
  assert.equal(data.status, "trial");
  assert.equal((await f.pay({ kind: "sms", packs: 11 })).data.error, "invalid_packs");
});

test("SMS packs are off until their price is set", async (t) => {
  fakeZarinpal(t);
  const f = await owner({ SMS_PACK_PRICE_RIALS: undefined });
  assert.equal((await f.read()).payment.smsPack, null);
  assert.equal((await f.pay({ kind: "sms", packs: 1 })).data.error, "sms_packs_unavailable");
});

test("a cancelled or refused payment changes nothing; a lost verification is retried", async (t) => {
  let answer = () => ({ data: { code: -51 }, errors: { code: -51 } });
  const calls = fakeZarinpal(t, { verify: () => answer() }),
    f = await owner();
  const cancelled = await f.pay({ kind: "subscription" });
  assert.match(
    (await f.callback(cancelled.data.redirectUrl, "NOK")).headers.get("location"),
    /subscription=failed/,
  );
  assert.equal(calls.filter((c) => c.kind === "verify").length, 0);

  const refused = await f.pay({ kind: "subscription" });
  assert.match(
    (await f.callback(refused.data.redirectUrl)).headers.get("location"),
    /subscription=failed/,
  );
  assert.equal((await f.read()).status, "trial");

  // The bank's answer is lost: the owner is told to wait, and returning verifies again.
  answer = () => {
    throw new Error("network down");
  };
  const lost = await f.pay({ kind: "subscription" });
  assert.match(
    (await f.callback(lost.data.redirectUrl)).headers.get("location"),
    /subscription=pending/,
  );
  answer = () => ({ data: { code: 101, ref_id: 777, card_pan: "" } });
  assert.match(
    (await f.callback(lost.data.redirectUrl, "NOK")).headers.get("location"),
    /subscription=success/,
  );
  assert.equal((await f.read()).status, "active");

  // An unknown authority is refused.
  assert.match(
    (await f.call("/api/subscription/zarinpal/callback?Authority=S999&Status=OK")).headers.get(
      "location",
    ),
    /^\/\?subscription=failed$/,
  );
});

test("only the owner pays online, never twice for one waiting transfer, and not without a gateway", async (t) => {
  fakeZarinpal(t);
  const f = await owner({ SUBSCRIPTION_CARD_NUMBER: "6219861930664833" });
  const staff = await f.staffSession(f.cafe, f.cookie, "manager", "09125550000");
  assert.equal(
    (await f.call("/api/subscription/pay", { method: "POST", cookie: staff, body: {} })).status,
    403,
  );
  await f.call("/api/subscription/card-transfer", {
    method: "POST",
    cookie: f.cookie,
    body: { reference: "123456" },
  });
  assert.equal((await f.pay({ kind: "subscription" })).data.error, "payment_pending");
  // SMS packs are separate from the subscription period and can still be bought.
  assert.equal((await f.pay({ kind: "sms" })).status, 200);

  // Neither a gateway nor demo mode: there is no online payment to offer.
  assert.equal(subscriptionPaymentOptions({}).online, "none");
  assert.equal(subscriptionPaymentOptions(gatewayEnv).online, "zarinpal");
});

test("in demo mode without a gateway, an online payment is simulated on the spot", async () => {
  const f = await owner({ PAYMENT_GATEWAY: undefined });
  assert.equal((await f.read()).payment.online, "demo");
  const paid = await f.pay({ kind: "subscription", months: 12 });
  assert.equal(paid.status, 200);
  assert.equal(paid.data.paid, true);
  assert.equal(paid.data.status, "active");
  const days = (Date.parse(paid.data.currentPeriodEndsAt) - Date.now()) / DAY;
  assert.ok(days > 364.9 && days <= 365);
  const sms = await f.pay({ kind: "sms" });
  assert.equal(sms.data.sms.credit, 500);
});

test("an online payment at the founding price starts the café's founding period", async (t) => {
  fakeZarinpal(t);
  const f = await owner({ SUBSCRIPTION_FOUNDING_CAFES: "50" });
  const before = await f.read();
  assert.equal(before.monthlyPriceRials, 35000000);
  // An SMS pack is not a subscription payment: the café keeps its founding price.
  const pack = await f.pay({ kind: "sms" });
  await f.callback(pack.data.redirectUrl);
  assert.equal((await f.read()).founding.active, true);
  const started = await f.pay({ kind: "subscription" });
  await f.callback(started.data.redirectUrl);
  const after = await f.read();
  assert.ok(after.founding.until);
  assert.equal(after.monthlyPriceRials, 35000000);
});
