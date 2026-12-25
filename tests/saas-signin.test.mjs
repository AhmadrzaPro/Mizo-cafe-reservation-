// The platform owner signing in to the SaaS console with a code sent to SAAS_OWNER_MOBILE, on any
// host; and the subscription price and trial set from the environment.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";

const OWNER = "09351234567";

/** Signs in to the console and returns its session cookie. */
async function signIn(f, mobile = OWNER) {
  const sent = await f.call("/api/saas/auth/request", { method: "POST", body: { mobile } });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const verified = await f.call("/api/saas/auth/verify", {
    method: "POST",
    body: { mobile, challengeId: sent.data.challengeId, code: sent.data.demoCode },
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  const cookie = /mizo_saas=[^;]+/.exec(verified.headers.get("set-cookie") || "")?.[0];
  assert.ok(cookie);
  return cookie;
}

test("the console is closed when neither SMS nor host sign-in is set up", async () => {
  const f = await fixture();
  assert.equal((await f.call("/saas-admin")).status, 403);
  assert.deepEqual((await f.call("/api/saas/auth/session")).data, {
    authenticated: false,
    signIn: "none",
  });
  const sent = await f.call("/api/saas/auth/request", { method: "POST", body: { mobile: OWNER } });
  assert.equal(sent.status, 503);
  assert.equal(sent.data.error, "saas_login_not_configured");
});

test("the platform owner signs in by SMS and uses the console; nobody else can", async () => {
  const f = await fixture({ SAAS_OWNER_MOBILE: "۰۹۳۵ ۱۲۳ ۴۵۶۷" });
  await f.setupCafe();
  // The page loads for anyone, holding no data; the API stays closed until sign-in.
  assert.equal((await f.call("/saas-admin")).status, 200);
  assert.equal((await f.call("/api/saas/overview")).status, 403);
  assert.deepEqual((await f.call("/api/saas/auth/session")).data, {
    authenticated: false,
    signIn: "sms",
  });
  const stranger = await f.call("/api/saas/auth/request", {
    method: "POST",
    body: { mobile: "09121112233" },
  });
  assert.equal(stranger.status, 403);
  assert.equal(stranger.data.error, "not_saas_owner");
  // A café owner's staff session does not open the console.
  const cafe = await f.setupCafe("کافه دوم"),
    staff = await f.login(cafe);
  assert.equal((await f.call("/api/saas/overview", { cookie: staff })).status, 403);
  // Forged host headers are not trusted without SAAS_ADMIN_AUTH=oai-header.
  assert.equal(
    (await f.call("/api/saas/overview", { headers: { "oai-authenticated-user-id": "x" } }))
      .status,
    403,
  );

  const cookie = await signIn(f);
  assert.equal((await f.call("/api/saas/auth/session", { cookie })).data.authenticated, true);
  const overview = await f.call("/api/saas/overview", { cookie });
  assert.equal(overview.status, 200);
  assert.equal(overview.data.stats.cafes, 2);
  const cafeId = overview.data.cafes[0].id,
    saved = await f.call("/api/saas/overview", {
      method: "PATCH",
      cookie,
      body: { cafeId, status: "active", enabled: true },
    });
  assert.equal(saved.status, 200);

  await f.call("/api/saas/auth/logout", { method: "POST", cookie });
  assert.equal((await f.call("/api/saas/overview", { cookie })).status, 403);
});

test("a wrong or reused code does not sign in, and a new owner number ends old sessions", async () => {
  const f = await fixture({ SAAS_OWNER_MOBILE: OWNER });
  const sent = await f.call("/api/saas/auth/request", { method: "POST", body: { mobile: OWNER } }),
    attempt = (code) =>
      f.call("/api/saas/auth/verify", {
        method: "POST",
        body: { mobile: OWNER, challengeId: sent.data.challengeId, code },
      });
  const wrong = String((Number(sent.data.demoCode) + 1) % 1e6).padStart(6, "0");
  assert.equal((await attempt(wrong)).data.error, "wrong_code");
  assert.equal((await attempt(sent.data.demoCode)).status, 200);
  assert.equal((await attempt(sent.data.demoCode)).data.error, "expired_code");
  // A café's sign-in code cannot be used for the console, nor the other way round.
  const cafe = await f.setupCafe("کافه", OWNER),
    staffCode = await f.call("/api/auth/request", {
      method: "POST",
      body: { cafeSlug: cafe.slug, mobile: OWNER },
    });
  const crossed = await f.call("/api/saas/auth/verify", {
    method: "POST",
    body: { mobile: OWNER, challengeId: staffCode.data.challengeId, code: staffCode.data.demoCode },
  });
  assert.equal(crossed.data.error, "expired_code");

  const cookie = await signIn(f);
  f.env.SAAS_OWNER_MOBILE = "09120000000";
  assert.equal((await f.call("/api/saas/overview", { cookie })).status, 403);
});

test("a transfer is approved from a console signed in by SMS", async () => {
  const f = await fixture({
    SAAS_OWNER_MOBILE: OWNER,
    SUBSCRIPTION_CARD_NUMBER: "6219861930664833",
  });
  const cafe = await f.setupCafe(),
    owner = await f.login(cafe);
  const sent = await f.call("/api/subscription/card-transfer", {
    method: "POST",
    cookie: owner,
    body: { reference: "123456789" },
  });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const cookie = await signIn(f),
    [pending] = (await f.call("/api/saas/overview", { cookie })).data.pendingPayments;
  const approved = await f.call(`/api/saas/payments/${pending.id}/approve`, {
    method: "POST",
    cookie,
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.data.cafes[0].status, "active");
  const reviewer = f.DB.raw.prepare("SELECT reviewed_by FROM subscription_payments").get();
  assert.equal(reviewer.reviewed_by, `mobile:${OWNER}`);
});

test("the subscription price and trial come from the environment", async () => {
  const f = await fixture({
    SAAS_OWNER_MOBILE: OWNER,
    SUBSCRIPTION_BRANCH_PRICE_RIALS: "2500000",
    SUBSCRIPTION_TRIAL_DAYS: "30",
    SUBSCRIPTION_FOUNDING_CAFES: "0",
  });
  const cafe = await f.setupCafe(),
    owner = await f.login(cafe),
    sub = (await f.call("/api/subscription", { cookie: owner })).data;
  assert.equal(sub.unitPriceRials, 2500000);
  assert.equal(sub.monthlyPriceRials, 2500000);
  const days = (Date.parse(sub.trialEndsAt) - Date.now()) / 86400000;
  assert.ok(days > 29.9 && days <= 30, `trial of ${days} days`);
  assert.match(sub.events?.[0]?.note || JSON.stringify(sub), /۳۰ روزه/);
  const overview = (await f.call("/api/saas/overview", { cookie: await signIn(f) })).data;
  assert.equal(overview.unitPriceRials, 2500000);
  // Values out of range fall back to the defaults.
  const g = await fixture({
      SUBSCRIPTION_BRANCH_PRICE_RIALS: "-5",
      SUBSCRIPTION_TRIAL_DAYS: "0",
      SUBSCRIPTION_FOUNDING_CAFES: "0",
    }),
    other = await g.setupCafe(),
    data = (await g.call("/api/subscription", { cookie: await g.login(other) })).data;
  assert.equal(data.unitPriceRials, 50000000);
  const trial = (Date.parse(data.trialEndsAt) - Date.now()) / 86400000;
  assert.ok(trial > 13.9 && trial <= 14);
});
