// Deposits held by the platform: what each café is owed, payouts, refunds still to be sent, and
// the café owner's own view.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeIban } from "../worker/src/util/iban.js";
import { fixture } from "./helpers/worker.mjs";

const platform = { "oai-authenticated-user-id": "platform" },
  IBAN = "IR820540102680020817909002";

async function setup(env = {}) {
  const f = await fixture({ SAAS_ADMIN_AUTH: "oai-header", ...env }),
    cafe = await f.setupCafe(),
    owner = await f.login(cafe),
    cafeId = f.DB.raw.prepare("SELECT cafe_id FROM branches WHERE id=?").get(cafe.branchId).cafe_id,
    saas = (path, method = "GET", body) =>
      f.call(`/api/saas/${path}`, { method, body, headers: platform }),
    report = async () => (await saas("settlements")).data;
  let reference = 5000;
  // A booking whose deposit was paid at the gateway, as completeGatewayPayment leaves it.
  async function paid(amount, status, { late = false, at, provider = "zarinpal" } = {}) {
    const { trackingCode } = (await f.book(cafe)).data,
      { id } = f.DB.raw
        .prepare("SELECT id FROM reservations WHERE tracking_code=?")
        .get(trackingCode),
      ref = String(++reference);
    f.DB.raw
      .prepare(
        "UPDATE reservations SET payment_status='paid',status=?,reserved_at=COALESCE(?,reserved_at) WHERE id=?",
      )
      .run(status, at ?? null, id);
    f.DB.raw
      .prepare(
        "INSERT INTO payment_transactions (id,reservation_id,branch_id,type,amount_rials,status,provider,reference,created_at) VALUES (?,?,?,'payment',?,'success',?,?,'2026-01-01T00:00:00.000Z')",
      )
      .run(`payment:${ref}`, id, cafe.branchId, amount, provider, ref);
    f.DB.raw
      .prepare(
        "INSERT INTO payment_attempts (id,reservation_id,branch_id,provider,authority,amount_rials,status,reference,card_pan,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,'6037**1234','x','x')",
      )
      .run(`a${ref}`, id, cafe.branchId, provider, ref, amount, late ? "paid_late" : "paid", ref);
    return `payment:${ref}`;
  }
  const refund = (payment) =>
      f.call(`/api/payments/${payment}/refund`, { method: "POST", cookie: owner }),
    payout = (amountRials, ref) =>
      saas(`cafes/${encodeURIComponent(cafeId)}/payouts`, "POST", { amountRials, reference: ref });
  return { f, cafe, owner, cafeId, saas, report, paid, refund, payout };
}

test("a deposit is owed once the visit is over; late, open and refunded ones are not", async () => {
  const { report, paid, refund } = await setup();
  assert.deepEqual((await report()).cafes, []);
  await paid(1_000_000, "completed");
  await paid(200_000, "no_show");
  await paid(30_000, "confirmed"); // still to come
  await paid(4_000, "cancelled"); // the café may still refund it
  await paid(500, "cancelled", { late: true });
  await paid(60, "confirmed", { at: "2026-01-01T12:00" }); // never closed, long past
  await paid(7_000_000, "completed", { provider: "demo" });
  assert.equal((await refund(await paid(80_000, "completed"))).status, 200);
  const {
    cafes: [cafe],
    totals,
  } = await report();
  assert.equal(cafe.dueRials, 1_200_060 + 7_000_000, "demo mode counts simulated payments");
  assert.equal(cafe.upcomingRials, 34_000);
  assert.equal(cafe.lateRials, 500);
  assert.equal(cafe.refundedRials, 80_000);
  assert.equal(cafe.receivedRials, 1_314_560 + 7_000_000);
  assert.equal(totals.dueRials, cafe.dueRials);
});

test("simulated payments are not owed outside demo mode", async () => {
  const { f, report, paid } = await setup();
  await paid(1_000_000, "completed", { provider: "demo" });
  assert.equal((await report()).cafes.length, 1);
  delete f.env.DEMO_MODE;
  assert.deepEqual((await report()).cafes, []);
});

test("a payout is recorded once, never above the balance, and can be taken back", async () => {
  const { report, paid, payout, saas } = await setup();
  await paid(1_000_000, "completed");
  assert.equal((await payout(1_000_010, "BANK-1")).data.error, "above_balance");
  assert.equal((await payout(0, "BANK-1")).data.error, "invalid_amount");
  assert.equal((await payout(10.5, "BANK-1")).data.error, "invalid_amount");
  assert.equal((await payout(100, "؟")).data.error, "invalid_reference");
  const saved = await payout(400_000, "۱۲۳۴۵۶");
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.cafes[0].dueRials, 600_000);
  assert.equal(saved.data.payouts[0].reference, "123456");
  assert.equal((await payout(400_000, "123456")).data.error, "duplicate_reference");
  const path = `payouts/${encodeURIComponent(saved.data.payouts[0].id)}`;
  assert.equal((await saas(path, "DELETE")).data.cafes[0].dueRials, 1_000_000);
  assert.equal((await saas(path, "DELETE")).status, 404);
  assert.equal((await report()).payouts[0].voided, true);
  // The same reference can be entered again, corrected.
  assert.equal((await payout(1_000_000, "123456")).data.cafes[0].dueRials, 0);
});

test("a refund waits for the platform to send it, and one after a payout is owed back", async () => {
  const { f, owner, report, paid, refund, payout, saas } = await setup(),
    payment = await paid(500_000, "completed");
  await payout(500_000, "123456");
  await refund(payment);
  const {
    cafes: [cafe],
    refunds: [waiting],
    totals,
  } = await report();
  assert.equal(cafe.dueRials, -500_000);
  assert.equal(totals.dueRials, 0);
  assert.equal(waiting.amountRials, 500_000);
  assert.equal(waiting.cardPan, "6037**1234");
  assert.equal(`payment:${waiting.gatewayReference}`, payment);
  const listed = async () =>
    (await f.call("/api/payments", { cookie: owner })).data.transactions.find(
      (t) => t.type === "refund",
    ).awaitingTransfer;
  assert.equal(await listed(), true);
  const sent = `refunds/${encodeURIComponent(waiting.id)}/sent`;
  assert.deepEqual((await saas(sent, "POST")).data.refunds, []);
  assert.equal((await saas(sent, "POST")).status, 404);
  assert.equal(await listed(), false);
});

test("the owner sees the balance and saves a valid Sheba; nobody else does", async () => {
  const { f, cafe, owner, paid, payout, report } = await setup();
  const mine = async () => (await f.call("/api/settlement", { cookie: owner })).data;
  assert.equal((await mine()).dueRials, 0, "a café without deposits has a zero balance");
  await paid(900_000, "completed");
  const save = (body, cookie = owner) => f.call("/api/settlement", { method: "PUT", cookie, body });
  assert.equal(
    (await save({ iban: "IR820540102680020817909003", holder: "مالک کافه" })).data.error,
    "invalid_iban",
  );
  assert.equal((await save({ iban: IBAN, holder: "" })).data.error, "invalid_holder");
  const saved = await save({ iban: "ir82 0540 1026 8002 0817 9090 02", holder: "مالک کافه" });
  assert.equal(saved.data.iban, IBAN);
  await payout(300_000, "123456");
  assert.equal((await report()).payouts[0].iban, IBAN);
  const after = await mine();
  assert.deepEqual(
    [after.dueRials, after.settledRials, after.payouts.length],
    [600_000, 300_000, 1],
  );
  const manager = await f.staffSession(cafe, owner, "branch_manager", "09120000002");
  assert.equal((await f.call("/api/settlement", { cookie: manager })).status, 403);
  assert.equal((await save({ iban: IBAN, holder: "دیگری" }, manager)).status, 403);
  // Another café sees only its own.
  const other = await f.setupCafe("کافه دیگر", "09123334444");
  const theirs = await f.call("/api/settlement", { cookie: await f.login(other, "09123334444") });
  assert.deepEqual(
    [theirs.data.dueRials, theirs.data.iban, theirs.data.payouts.length],
    [0, "", 0],
  );
});

test("only the platform owner reaches settlements", async () => {
  const { f, owner } = await setup();
  await f.call("/api/saas/overview", { headers: platform }); // the first to sign in owns it
  for (const [method, path] of [
    ["GET", "settlements"],
    ["POST", "cafes/x/payouts"],
    ["DELETE", "payouts/x"],
    ["POST", "refunds/x/sent"],
    ["POST", "guests/find"],
    ["POST", "guests/erase"],
  ])
    assert.equal(
      (await f.call(`/api/saas/${path}`, { method, cookie: owner })).status,
      403,
      `${method} ${path}`,
    );
});

test("Sheba numbers are checked by their check digits", () => {
  assert.equal(normalizeIban("۸۲۰۵۴۰۱۰۲۶۸۰۰۲۰۸۱۷۹۰۹۰۰۲"), IBAN);
  for (const wrong of ["", "IR82", IBAN.replace("IR8", "IR9"), `${IBAN}1`, "DE82" + IBAN.slice(4)])
    assert.equal(normalizeIban(wrong), null, wrong);
});
