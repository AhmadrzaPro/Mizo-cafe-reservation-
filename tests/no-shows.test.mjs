// The deposit a branch asks from guests who missed two bookings in a row: from them only, at any
// hour, until they come once; never from bookings staff make.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";

const GUEST = "09121110000",
  day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

async function strictCafe(settings = {}, env = {}) {
  const f = await fixture(env),
    cafe = await f.setupCafe(),
    owner = await f.login(cafe),
    save = (body) =>
      f.call(`${cafe.base}/settings`, { method: "PUT", cookie: owner, body: { ...body } });
  assert.equal((await save({ noShowDeposit: true, ...settings })).status, 200);
  let n = 0;
  /** A booking of the past, as staff closed it. */
  const past = (status, daysAgo, mobile = GUEST, branchId = cafe.branchId) =>
    f.DB.raw
      .prepare(
        "INSERT INTO reservations (id,branch_id,tracking_code,customer_name,mobile,party_size,reserved_at,duration_minutes,buffer_minutes,status,source,notes,created_at,updated_at) VALUES (?,?,?,'مهمان',?,2,?,90,15,?,'web','','x','x')",
      )
      .run(`past-${++n}`, branchId, `PAST${n}`, mobile, `${day(-daysAgo)}T18:00`, status);
  let hour = 10;
  const book = (mobile = GUEST, o = {}) =>
    f.book(cafe, { mobile, date: "2090-03-07", time: `${(hour += 2)}:00`, ...o });
  return { f, cafe, owner, save, past, book };
}

test("two missed bookings in a row ask for the deposit, one does not", async () => {
  const { past, book } = await strictCafe({ depositAmountRials: 700000 });
  past("no_show", 20);
  const first = await book();
  assert.equal(first.data.status, "confirmed");
  assert.equal(first.data.payment.required, false);
  past("no_show", 10);
  const second = await book();
  assert.equal(second.status, 201);
  assert.equal(second.data.status, "pending");
  assert.deepEqual(
    [second.data.payment.required, second.data.payment.amountRials, second.data.payment.reason],
    [true, 700000, "no_show"],
  );
  // Others book as before.
  assert.equal((await book("09121110001")).data.payment.required, false);
});

test("coming once clears it, and cancelling or missing long ago does not count", async () => {
  const { past, book } = await strictCafe();
  past("no_show", 30);
  past("no_show", 20);
  past("completed", 10);
  past("no_show", 5);
  assert.equal((await book()).data.payment.required, false);
  past("cancelled", 40, "09121110002");
  past("cancelled", 41, "09121110002");
  past("no_show", 400, "09121110002");
  past("no_show", 5, "09121110002");
  assert.equal((await book("09121110002")).data.payment.required, false);
});

test("off by default, per person outside peak hours too, and one café only", async () => {
  const { f, save, past, book, cafe } = await strictCafe({ noShowDeposit: false });
  past("no_show", 20);
  past("no_show", 10);
  assert.equal((await book()).data.payment.required, false);
  await save({
    noShowDeposit: true,
    depositEnabled: true,
    depositPeakOnly: true,
    depositPeakStart: "20:00",
    depositPeakEnd: "22:00",
    depositMode: "per_person",
    depositAmountRials: 300000,
  });
  const { payment } = (await book(GUEST, { partySize: 2 })).data;
  assert.deepEqual([payment.amountRials, payment.reason], [600000, "no_show"]);
  const other = await f.setupCafe("کافه دیگر", "09123456780");
  assert.notEqual(other.slug, cafe.slug);
  const owner = await f.login(other, "09123456780");
  await f.call(`${other.base}/settings`, {
    method: "PUT",
    cookie: owner,
    body: { noShowDeposit: true },
  });
  assert.equal((await f.book(other, { mobile: GUEST })).data.payment.required, false);
});

test("staff may book for them without a deposit, and see what they missed", async () => {
  const { f, cafe, owner, past } = await strictCafe();
  past("no_show", 20);
  past("no_show", 10);
  const booked = await f.call(`${cafe.base}/operations/reservations`, {
    method: "POST",
    cookie: owner,
    body: {
      customerName: "مهمان",
      mobile: GUEST,
      partySize: 2,
      date: "2090-03-07",
      time: "12:00",
      tableIds: [cafe.table],
      source: "phone",
    },
  });
  assert.equal(booked.status, 201);
  assert.equal(booked.data.payment.required, false);
  const { data } = await f.call(`${cafe.base}/operations?date=2090-03-07&time=12:00`, {
    cookie: owner,
  });
  assert.equal(data.reservations[0].noShows, 2);
});

test("without a way to pay, only those guests are sent to call the café", async () => {
  const { f, past, book } = await strictCafe();
  past("no_show", 20);
  past("no_show", 10);
  f.env.DEMO_MODE = "false";
  const refused = await book();
  assert.equal(refused.status, 503);
  assert.equal(refused.data.error, "payment_not_configured");
  assert.match(refused.data.message, /تماس/);
  assert.equal((await book("09121110001")).status, 201);
});
