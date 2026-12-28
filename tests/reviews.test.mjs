// The survey after a visit: asked once a booking is completed where the branch asks for ratings,
// by one SMS a guest a month and never at night; answered once, from its link; read by managers,
// who choose the comments customers see.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";
import { surveyTime } from "../worker/src/reviews.js";

const GUEST = "09121110000";

async function askingCafe(f) {
  const cafe = await f.setupCafe(),
    owner = await f.login(cafe),
    ask = (reviewsEnabled) =>
      f.call(`${cafe.base}/settings`, {
        method: "PUT",
        cookie: owner,
        body: { cafeName: "کافه آزمایشی", branchName: "مرکزی", reviewsEnabled },
      });
  assert.equal((await ask(true)).data.reviewsEnabled, true);
  return { cafe, owner, ask };
}
/** A finished visit; returns its code and, when it was asked about, its survey's token. */
async function visit(f, cafe, owner, mobile = GUEST) {
  const code = (await f.book(cafe, { mobile })).data.trackingCode;
  await f.setStatus(cafe, owner, code, "arrived");
  assert.equal((await f.setStatus(cafe, owner, code, "completed")).status, 200);
  const tracked = await f.call(`/api/reservations/${code}`, { method: "POST", body: { mobile } });
  return { code, token: tracked.data.reviewToken };
}
const answer = (f, token, body) => f.call(`/api/reviews/${token}`, { method: "POST", body });
const surveys = (f) =>
  f.DB.raw.prepare("SELECT * FROM sms_messages WHERE kind='review' ORDER BY rowid").all();

test("a branch asks only once it is switched on, and only about completed bookings", async () => {
  const f = await fixture(),
    cafe = await f.setupCafe(),
    owner = await f.login(cafe);
  assert.equal((await visit(f, cafe, owner)).token, null);
  assert.equal(surveys(f).length, 0);
  await f.call(`${cafe.base}/settings`, {
    method: "PUT",
    cookie: owner,
    body: { reviewsEnabled: true },
  });
  const code = (await f.book(cafe)).data.trackingCode;
  await f.setStatus(cafe, owner, code, "no_show");
  assert.equal(f.DB.raw.prepare("SELECT COUNT(*) AS n FROM reviews").get().n, 0);
  assert.match((await visit(f, cafe, owner)).token, /^[a-z0-9]{16}$/);
  assert.equal(surveys(f).length, 1);
  // The guest's link is not in the text staff read in the message log.
  assert.doesNotMatch(surveys(f)[0].message, /\/r\//);
});

test("a guest rates a visit once; the link is the only key to it", async () => {
  const f = await fixture(),
    { cafe, owner } = await askingCafe(f),
    { code, token } = await visit(f, cafe, owner);
  assert.equal((await f.call("/api/reviews/unknown0000")).status, 404);
  const survey = await f.call(`/api/reviews/${token}`);
  assert.equal(survey.data.answered, false);
  assert.equal(survey.data.cafeName, "کافه آزمایشی");
  assert.equal(survey.data.mobile, undefined);
  for (const rating of [0, 6, 2.5, undefined])
    assert.equal((await answer(f, token, { rating })).data.error, "invalid_rating");
  assert.equal((await answer(f, token, { rating: "5" })).status, 400);
  const both = await Promise.all([
    answer(f, token, { rating: 5, comment: "  عالی بود  " }),
    answer(f, token, { rating: 1 }),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await answer(f, token, { rating: 3 })).data.error, "already_reviewed");
  // Rated: tracking no longer offers it.
  const tracked = await f.call(`/api/reservations/${code}`, {
    method: "POST",
    body: { mobile: GUEST },
  });
  assert.equal(tracked.data.reviewToken, null);
});

test("customers see chosen comments by first name, with the average of every rating", async () => {
  const f = await fixture(),
    { cafe, owner } = await askingCafe(f),
    mobiles = ["09121110001", "09121110002", "09121110003"],
    tokens = [];
  for (const mobile of mobiles) tokens.push((await visit(f, cafe, owner, mobile)).token);
  f.DB.raw.exec("UPDATE reservations SET customer_name='سارا احمدی'");
  await answer(f, tokens[0], { rating: 5, comment: "قهوه‌ی عالی" });
  await answer(f, tokens[1], { rating: 1, comment: "خیلی شلوغ بود" });
  const pub = async () => (await f.call(`${cafe.base}/reviews`)).data;
  assert.deepEqual(await pub(), { count: 0, average: null, reviews: [] });
  const all = async () => (await f.call(`${cafe.base}/reviews/all`, { cookie: owner })).data,
    show = (id, published) =>
      f.call(`${cafe.base}/reviews/${encodeURIComponent(id)}`, {
        method: "PATCH",
        cookie: owner,
        body: { published },
      }),
    good = (await all()).reviews.find((r) => r.rating === 5);
  assert.equal((await show(good.id, true)).status, 200);
  let shown = await pub();
  // Two ratings say too little for an average.
  assert.deepEqual([shown.count, shown.average], [2, null]);
  assert.deepEqual(
    shown.reviews.map((r) => [r.name, r.comment]),
    [["سارا", "قهوه‌ی عالی"]],
  );
  await answer(f, tokens[2], { rating: 4 });
  shown = await pub();
  // The low rating counts though its comment is not shown.
  assert.equal(shown.average, 3.3);
  const report = await all(),
    silent = report.reviews.find((r) => r.rating === 4);
  assert.deepEqual([report.stats.asked, report.stats.answered], [3, 3]);
  assert.deepEqual(
    report.stats.distribution.map((d) => d.count),
    [1, 1, 0, 0, 1],
  );
  assert.equal((await show(silent.id, true)).data.error, "comment_required");
  assert.equal((await show(good.id, "yes")).status, 400);
  await show(good.id, false);
  assert.equal((await pub()).reviews.length, 0);
});

test("only the owner and the branch's manager read and choose reviews", async () => {
  const f = await fixture(),
    { cafe, owner } = await askingCafe(f),
    { token } = await visit(f, cafe, owner);
  await answer(f, token, { rating: 5, comment: "خوب" });
  const manager = await f.staffSession(cafe, owner, "branch_manager", "09125550001"),
    reception = await f.staffSession(cafe, owner, "reception", "09125550002"),
    other = await f.setupCafe("کافه دیگر", "09125550003"),
    stranger = await f.login(other, "09125550003"),
    list = (cookie) => f.call(`${cafe.base}/reviews/all`, { cookie });
  assert.equal((await list(manager)).status, 200);
  for (const cookie of [undefined, reception, stranger])
    assert.equal((await list(cookie)).status, 403);
  // Nor through another café's own address.
  const id = (await list(owner)).data.reviews[0].id;
  assert.equal(
    (
      await f.call(`${other.base}/reviews/${encodeURIComponent(id)}`, {
        method: "PATCH",
        cookie: stranger,
        body: { published: true },
      })
    ).status,
    404,
  );
});

test("one SMS a guest a month, sent when due, unless answered or switched off first", async () => {
  const f = await fixture(),
    { cafe, owner, ask } = await askingCafe(f),
    process = () => f.call(`${cafe.base}/notifications/process`, { method: "POST", cookie: owner }),
    due = () =>
      f.DB.raw
        .prepare("UPDATE sms_messages SET scheduled_at=? WHERE kind='review'")
        .run(new Date(Date.now() - 60000).toISOString());
  await visit(f, cafe, owner);
  await visit(f, cafe, owner);
  assert.equal(surveys(f).length, 1);
  assert.ok(surveys(f)[0].scheduled_at > new Date(Date.now() + 29 * 60000).toISOString());
  assert.equal((await process()).data.processed, 0);
  due();
  assert.equal((await process()).data.processed, 1);
  assert.equal(surveys(f)[0].status, "demo_sent");
  // Answered from tracking before the SMS went out.
  const second = await visit(f, cafe, owner, "09121110002");
  await answer(f, second.token, { rating: 4 });
  due();
  assert.equal((await process()).data.processed, 0);
  await visit(f, cafe, owner, "09121110003");
  await ask(false);
  await ask(true);
  due();
  assert.equal((await process()).data.processed, 0);
  assert.equal(surveys(f).at(-1).status, "cancelled");
});

test("the SMS carries the link's token; without its template no quota or credit is spent", async () => {
  const f = await fixture(),
    { cafe, owner } = await askingCafe(f),
    { token } = await visit(f, cafe, owner),
    sent = [],
    realFetch = globalThis.fetch;
  Object.assign(f.env, { DEMO_MODE: "false", KAVENEGAR_API_KEY: "key" });
  globalThis.fetch = async (url) => {
    sent.push(new URL(url));
    return Response.json({ return: { status: 200 }, entries: [{ messageid: 1 }] });
  };
  try {
    const process = () => {
      f.DB.raw
        .prepare("UPDATE sms_messages SET status='queued',scheduled_at=? WHERE kind='review'")
        .run(new Date(Date.now() - 60000).toISOString());
      return f.call(`${cafe.base}/notifications/process`, { method: "POST", cookie: owner });
    };
    await process();
    assert.equal(surveys(f)[0].error, "sms_not_configured");
    assert.equal(sent.length, 0);
    assert.equal(
      (await f.call(`${cafe.base}/reviews/all`, { cookie: owner })).data.smsReady,
      false,
    );
    f.env.KAVENEGAR_REVIEW_TEMPLATE = "cafiew-review";
    await process();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].searchParams.get("token"), token);
    assert.equal(sent[0].searchParams.get("template"), "cafiew-review");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("surveys keep to Tehran's day", () => {
  const at = (iso) => surveyTime(Date.parse(iso));
  // 15:00 in Tehran: half an hour later.
  assert.equal(at("2026-12-28T11:30:00Z"), "2026-12-28T12:00:00.000Z");
  // 21:45: the next morning at ten. 00:30: the same morning.
  assert.equal(at("2026-12-28T18:15:00Z"), "2026-12-29T06:30:00.000Z");
  assert.equal(at("2026-12-28T21:00:00Z"), "2026-12-29T06:30:00.000Z");
});

test("a survey link opens the page, and no café can take its address", async () => {
  const f = await fixture();
  assert.equal((await f.call("/r/abcdefgh23456789")).status, 200);
  assert.equal((await f.call("/r")).status, 404);
});
