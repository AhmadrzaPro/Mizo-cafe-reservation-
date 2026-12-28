// Deleting a guest's data: nothing that names them stays in the database, at that café or at all
// of them, while the café's figures and money records do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";

const platform = { "oai-authenticated-user-id": "platform" },
  MOBILE = "09121112233",
  NAME = "سارا رضایی‌نمونه";

async function setup() {
  const f = await fixture({ SAAS_ADMIN_AUTH: "oai-header" }),
    all = (sql, ...params) => f.DB.raw.prepare(sql).all(...params),
    run = (sql, ...params) => f.DB.raw.prepare(sql).run(...params);
  async function cafeWithGuest(name, ownerMobile) {
    const cafe = await f.setupCafe(name, ownerMobile),
      owner = await f.login(cafe, ownerMobile);
    run("UPDATE branch_settings SET reviews_enabled=1 WHERE branch_id=?", cafe.branchId);
    const codes = [];
    for (let i = 0; i < 2; i++)
      codes.push((await f.book(cafe, { mobile: MOBILE })).data.trackingCode);
    await f.book(cafe, { mobile: "09129998877" });
    run(
      "UPDATE reservations SET customer_name=?,notes='تولد سارا',internal_notes='سارا' WHERE mobile=?",
      NAME,
      MOBILE,
    );
    run("UPDATE customers SET name=? WHERE mobile=?", NAME, MOBILE);
    run(
      "UPDATE sms_messages SET customer_name=?,message=? WHERE mobile=?",
      NAME,
      `${NAME} عزیز`,
      MOBILE,
    );
    run(
      "INSERT INTO waitlist_entries (id,branch_id,customer_name,mobile,party_size,notes,created_at,updated_at) VALUES (?,?,?,?,2,'سارا','x','x')",
      `w:${cafe.slug}`,
      cafe.branchId,
      NAME,
      MOBILE,
    );
    const customer = () =>
        f.call(`/api/loyalty?q=${MOBILE}`, { cookie: owner }).then((r) => r.data.customers[0]),
      erase = (id, cookie = owner) =>
        f.call(`/api/loyalty/${encodeURIComponent(id)}`, { method: "DELETE", cookie });
    return { cafe, owner, codes, customer, erase };
  }
  // Every table and column that still holds the guest's name or number.
  const traces = () =>
    all("SELECT name FROM sqlite_master WHERE type='table'").flatMap(({ name }) =>
      all(`SELECT * FROM "${name}"`).flatMap((row) =>
        Object.entries(row)
          .filter(([, value]) => typeof value === "string" && /سارا|09121112233/.test(value))
          .map(([column]) => `${name}.${column}`),
      ),
    );
  const guests = (path, mobile) =>
    f.call(`/api/saas/guests/${path}`, { method: "POST", headers: platform, body: { mobile } });
  const finish = (codes, status = "completed") => {
    for (const code of codes)
      run("UPDATE reservations SET status=? WHERE tracking_code=?", status, code);
  };
  return { f, all, run, cafeWithGuest, traces, guests, finish };
}

test("the owner deletes a guest: every trace goes, bookings and money stay", async () => {
  const { f, all, run, cafeWithGuest, traces, finish } = await setup(),
    { cafe, owner, codes, customer, erase } = await cafeWithGuest("کافه یک", "09123456789"),
    { id } = await customer();
  assert.equal((await erase(id)).data.error, "guest_busy", "a coming booking needs its guest");
  // The first visit through the dashboard, so it earns points and a survey.
  await f.setStatus(cafe, owner, codes[0], "arrived");
  assert.equal((await f.setStatus(cafe, owner, codes[0], "completed")).status, 200);
  finish([codes[1]], "no_show");
  const booking = all("SELECT id FROM reservations WHERE tracking_code=?", codes[0])[0].id,
    before = (await f.call("/api/reports?days=30", { cookie: owner })).data;
  run("DELETE FROM reviews");
  run(
    "INSERT INTO reviews (id,branch_id,reservation_id,token,rating,comment,published,created_at,answered_at) VALUES ('v1',?,?,'oldtoken00000000',4,'سارا هستم، عالی بود',1,'x','x')",
    cafe.branchId,
    booking,
  );
  run(
    "INSERT INTO payment_transactions (id,reservation_id,branch_id,type,amount_rials,status,provider,reference,created_at) VALUES ('p1',?,?,'payment',500000,'success','zarinpal','77','x')",
    booking,
    cafe.branchId,
  );
  run(
    "INSERT INTO payment_attempts (id,reservation_id,branch_id,provider,authority,amount_rials,status,reference,card_pan,created_at,updated_at) VALUES ('a1',?,?,'zarinpal','A1',500000,'paid','77','6037**1234','x','x')",
    booking,
    cafe.branchId,
  );
  assert.ok(traces().length > 8);
  const others = all("SELECT * FROM reservations WHERE mobile='09129998877'");

  const erased = await erase(id);
  assert.deepEqual(erased.data, { erased: true, bookings: 2 });
  assert.deepEqual(traces(), []);
  assert.equal((await erase(id)).status, 404);

  assert.deepEqual(all("SELECT * FROM reservations WHERE mobile='09129998877'"), others);
  assert.equal(all("SELECT id FROM customers").length, 1);
  assert.deepEqual(
    { ...all("SELECT rating,comment,published FROM reviews")[0] },
    { rating: 4, comment: "", published: 0 },
  );
  assert.equal((await f.call("/api/reviews/oldtoken00000000")).status, 404);
  assert.equal(all("SELECT card_pan FROM payment_attempts")[0].card_pan, null);
  assert.equal(
    all("SELECT COUNT(*) AS n FROM sms_messages WHERE mobile='' AND status='queued'")[0].n,
    0,
  );
  const [payment] = (await f.call("/api/payments", { cookie: owner })).data.transactions;
  assert.deepEqual([payment.amountRials, payment.customerName], [500000, "مشتری حذف‌شده"]);
  // Only the counts of known guests change; bookings, visits and rates do not.
  const figures = ({ uniqueCustomers: _u, repeatCustomers: _r, ...rest }) => rest,
    after = (await f.call("/api/reports?days=30", { cookie: owner })).data;
  assert.deepEqual(figures(after.summary), figures(before.summary));
  // The guest can book again, as somebody new.
  assert.equal((await f.book(cafe, { mobile: MOBILE })).status, 201);
});

test("one café's owner reaches only its own records, and other staff none", async () => {
  const { f, all, cafeWithGuest, finish } = await setup(),
    one = await cafeWithGuest("کافه یک", "09123456789"),
    two = await cafeWithGuest("کافه دو", "09123334444"),
    mine = await one.customer(),
    theirs = await two.customer();
  finish([...one.codes, ...two.codes]);
  assert.equal((await one.erase(theirs.id)).status, 404);
  const manager = await f.staffSession(one.cafe, one.owner, "branch_manager", "09120000002");
  assert.equal((await one.erase(mine.id, manager)).status, 403);
  assert.equal((await f.call("/api/loyalty", { cookie: manager })).data.canErase, false);
  assert.equal((await one.erase(mine.id)).status, 200);
  assert.equal(all("SELECT COUNT(*) AS n FROM reservations WHERE mobile=?", MOBILE)[0].n, 2);
  assert.equal(all("SELECT COUNT(*) AS n FROM waitlist_entries WHERE mobile=?", MOBILE)[0].n, 1);
});

test("the platform owner finds and deletes a guest at every café", async () => {
  const { cafeWithGuest, finish, guests, traces, run } = await setup(),
    one = await cafeWithGuest("کافه یک", "09123456789"),
    two = await cafeWithGuest("کافه دو", "09123334444");
  assert.equal((await guests("find", "123")).data.error, "invalid_mobile");
  assert.equal((await guests("erase", "")).data.error, "invalid_mobile");
  assert.equal((await guests("find", "09120001111")).status, 404);
  finish(one.codes);
  assert.match((await guests("find", MOBILE)).data.blocked, /رزرو باز/);
  finish(two.codes);
  run(
    "INSERT INTO payment_transactions (id,reservation_id,branch_id,type,amount_rials,status,provider,reference,created_at) SELECT 'f1',id,branch_id,'refund',1000,'success','manual','REF-MANUAL-x','x' FROM reservations WHERE tracking_code=?",
    two.codes[0],
  );
  assert.equal((await guests("erase", MOBILE)).status, 409, "a refund is still on its way");
  run("UPDATE payment_transactions SET sent_at='x'");
  const found = await guests("find", "۰۹۱۲۱۱۱۲۲۳۳");
  assert.deepEqual(found.data, {
    mobile: MOBILE,
    bookings: 4,
    cafes: ["کافه دو", "کافه یک"],
    blocked: "",
  });
  assert.equal((await guests("erase", MOBILE)).data.bookings, 4);
  assert.deepEqual(traces(), []);
});
