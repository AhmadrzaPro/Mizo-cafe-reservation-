// Every deposit is paid into the platform's own gateway account, so the platform owes it to the
// café. Here: what each café is owed, what was already paid on, and the refunds the platform still
// has to send to guests. The gateway's own fee is not known here and is not deducted.
import { reply } from "./http.js";
import { isoInstant, tehranNow, timeAt } from "./util/dates.js";
import { normalizeIban } from "./util/iban.js";
import { randomId } from "./util/ids.js";
import { normalizeDigits } from "./util/mobile.js";

/** @typedef {import("./types").Staff} Staff */

/** Days after the booked time before the deposit of a booking nobody closed counts as earned. */
export const SETTLE_AFTER_DAYS = 3;
const number = (/** @type {unknown} */ value) => Number(value || 0);

/**
 * Each café's deposits. A deposit is owed to the café once the visit is over (completed or
 * missed), or some days after the booked time for a booking left open or cancelled without a
 * refund. A late or duplicate payment is the guest's: it waits for a refund and is never owed.
 * Simulated payments count only in demo mode.
 * @param {D1Database} db @param {boolean} demo @param {string | null} [cafeId] one café only
 */
async function balances(db, demo, cafeId = null) {
  const { results } = await db
    .prepare(
      `WITH paid AS (
         SELECT b.cafe_id,t.amount_rials AS amount,
           EXISTS(SELECT 1 FROM payment_transactions f WHERE f.reservation_id=t.reservation_id AND f.type='refund' AND f.reference IN ('REF-MANUAL-'||t.id,'REF-DEMO-'||t.id)) AS refunded,
           EXISTS(SELECT 1 FROM payment_attempts a WHERE a.reservation_id=t.reservation_id AND a.provider=t.provider AND a.reference=t.reference AND a.status='paid_late') AS late,
           (r.status IN ('completed','no_show') OR r.reserved_at<?) AS finished
         FROM payment_transactions t JOIN branches b ON b.id=t.branch_id JOIN reservations r ON r.id=t.reservation_id
         WHERE t.type='payment' AND t.status='success' AND (t.provider!='demo' OR ?=1)
       ), sums AS (
         SELECT cafe_id,SUM(amount) AS received,SUM(amount*refunded) AS refunded,
           SUM(amount*(1-refunded)*late) AS late,SUM(amount*(1-refunded)*(1-late)*finished) AS earned,
           SUM(amount*(1-refunded)*(1-late)*(1-finished)) AS upcoming
         FROM paid GROUP BY cafe_id
       ), sent AS (
         SELECT cafe_id,SUM(amount_rials) AS settled FROM cafe_payouts WHERE voided_at IS NULL GROUP BY cafe_id
       )
       SELECT c.id,c.name,c.payout_iban,c.payout_holder,s.received,s.refunded,s.late,s.earned,s.upcoming,x.settled
       FROM cafes c LEFT JOIN sums s ON s.cafe_id=c.id LEFT JOIN sent x ON x.cafe_id=c.id
       WHERE (? IS NULL OR c.id=?) AND (s.received IS NOT NULL OR x.settled IS NOT NULL OR c.id=?)
       ORDER BY COALESCE(s.earned,0)-COALESCE(x.settled,0) DESC,c.name`,
    )
    .bind(
      timeAt(tehranNow().date, -SETTLE_AFTER_DAYS * 1440),
      demo ? 1 : 0,
      cafeId,
      cafeId,
      cafeId || "",
    )
    .all();
  return (results || []).map((/** @type {Record<string, any>} */ row) => ({
    id: String(row.id),
    name: String(row.name),
    iban: String(row.payout_iban || ""),
    holder: String(row.payout_holder || ""),
    receivedRials: number(row.received),
    refundedRials: number(row.refunded),
    /** Late or duplicate payments still to be refunded. */
    lateRials: number(row.late),
    /** Deposits of bookings that are not over yet. */
    upcomingRials: number(row.upcoming),
    settledRials: number(row.settled),
    /** Ready to pay on. Below zero when a deposit was refunded after it had been paid on. */
    dueRials: number(row.earned) - number(row.settled),
  }));
}

/** @param {D1Database} db @param {string | null} cafeId @param {number} limit */
async function payouts(db, cafeId, limit) {
  const { results } = await db
    .prepare(
      "SELECT p.id,p.amount_rials,p.reference,p.iban,p.created_at,p.voided_at,c.name AS cafe_name FROM cafe_payouts p JOIN cafes c ON c.id=p.cafe_id WHERE (? IS NULL OR (p.cafe_id=? AND p.voided_at IS NULL)) ORDER BY p.created_at DESC LIMIT ?",
    )
    .bind(cafeId, cafeId, limit)
    .all();
  return (results || []).map((/** @type {Record<string, any>} */ row) => ({
    id: String(row.id),
    cafeName: String(row.cafe_name),
    amountRials: number(row.amount_rials),
    reference: String(row.reference),
    iban: String(row.iban),
    createdAt: String(row.created_at),
    voided: Boolean(row.voided_at),
  }));
}

/** The console's settlement report. @param {D1Database} db @param {boolean} demo */
export async function readSettlements(db, demo) {
  const cafes = await balances(db, demo),
    { results } = await db
      .prepare(
        `SELECT f.id,f.amount_rials,f.created_at,r.tracking_code,r.customer_name,c.name AS cafe_name,t.reference AS gateway_reference,
           (SELECT a.card_pan FROM payment_attempts a WHERE a.reservation_id=t.reservation_id AND a.reference=t.reference LIMIT 1) AS card_pan
         FROM payment_transactions f JOIN reservations r ON r.id=f.reservation_id JOIN branches b ON b.id=f.branch_id JOIN cafes c ON c.id=b.cafe_id
         LEFT JOIN payment_transactions t ON t.reservation_id=f.reservation_id AND t.type='payment' AND f.reference='REF-MANUAL-'||t.id
         WHERE f.type='refund' AND f.sent_at IS NULL ORDER BY f.created_at LIMIT 100`,
      )
      .all(),
    sum = (/** @type {"dueRials" | "upcomingRials" | "settledRials"} */ key) =>
      cafes.reduce((total, cafe) => total + Math.max(0, cafe[key]), 0);
  return reply({
    settleAfterDays: SETTLE_AFTER_DAYS,
    totals: {
      dueRials: sum("dueRials"),
      upcomingRials: sum("upcomingRials"),
      settledRials: sum("settledRials"),
    },
    cafes,
    refunds: (results || []).map((/** @type {Record<string, any>} */ row) => ({
      id: String(row.id),
      cafeName: String(row.cafe_name),
      customerName: String(row.customer_name),
      trackingCode: String(row.tracking_code),
      amountRials: number(row.amount_rials),
      gatewayReference: String(row.gateway_reference || ""),
      cardPan: String(row.card_pan || ""),
      createdAt: String(row.created_at),
    })),
    payouts: await payouts(db, null, 20),
  });
}

/**
 * Records money the platform transferred to a café. The bank's reference can be recorded once, so
 * pressing twice, or recording the same transfer for two cafés, changes nothing.
 * @param {D1Database} db @param {boolean} demo @param {{ id: string }} admin
 * @param {string} cafeId @param {any} body
 */
export async function recordPayout(db, demo, admin, cafeId, body) {
  const amount = Number(body.amountRials),
    reference = normalizeDigits(body.reference).trim();
  if (!Number.isSafeInteger(amount) || amount <= 0)
    return reply({ error: "invalid_amount", message: "مبلغ واریز را به تومان وارد کنید." }, 400);
  if (!/^[A-Za-z0-9-]{4,40}$/.test(reference))
    return reply(
      { error: "invalid_reference", message: "شماره پیگیری بانک را درست وارد کنید." },
      400,
    );
  const [cafe] = await balances(db, demo, cafeId);
  if (!cafe) return reply({ error: "cafe_not_found" }, 404);
  if (amount > cafe.dueRials)
    return reply(
      {
        error: "above_balance",
        message: "این مبلغ از مانده‌ی قابل تسویه‌ی کافه بیشتر است.",
        dueRials: cafe.dueRials,
      },
      409,
    );
  const saved = await db
    .prepare(
      "INSERT INTO cafe_payouts (id,cafe_id,amount_rials,reference,iban,created_at,created_by) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
    )
    .bind(randomId("payout"), cafe.id, amount, reference, cafe.iban, isoInstant(), admin.id)
    .run();
  if (!saved.meta?.changes)
    return reply(
      { error: "duplicate_reference", message: "واریزی با این شماره پیگیری قبلاً ثبت شده است." },
      409,
    );
  return readSettlements(db, demo);
}

/** Takes back a payout recorded by mistake; it stays in the history as cancelled. */
export async function voidPayout(
  /** @type {D1Database} */ db,
  /** @type {boolean} */ demo,
  /** @type {string} */ payoutId,
) {
  const result = await db
    .prepare("UPDATE cafe_payouts SET voided_at=? WHERE id=? AND voided_at IS NULL")
    .bind(isoInstant(), payoutId)
    .run();
  if (!result.meta?.changes)
    return reply(
      { error: "payout_not_found", message: "این واریز پیدا نشد یا قبلاً لغو شده است." },
      404,
    );
  return readSettlements(db, demo);
}

/** Marks a refund as returned to the guest from the gateway's panel. */
export async function markRefundSent(
  /** @type {D1Database} */ db,
  /** @type {boolean} */ demo,
  /** @type {string} */ refundId,
) {
  const result = await db
    .prepare(
      "UPDATE payment_transactions SET sent_at=? WHERE id=? AND type='refund' AND sent_at IS NULL",
    )
    .bind(isoInstant(), refundId)
    .run();
  if (!result.meta?.changes)
    return reply(
      { error: "refund_not_found", message: "این بازپرداخت پیدا نشد یا قبلاً ثبت شده است." },
      404,
    );
  return readSettlements(db, demo);
}

/** The café's own balance, for its owner. @param {D1Database} db @param {boolean} demo @param {Staff} session */
export async function readCafeSettlement(db, demo, session) {
  const [cafe] = await balances(db, demo, session.cafe_id);
  return reply({
    settleAfterDays: SETTLE_AFTER_DAYS,
    iban: cafe.iban,
    holder: cafe.holder,
    dueRials: cafe.dueRials,
    upcomingRials: cafe.upcomingRials,
    settledRials: cafe.settledRials,
    payouts: (await payouts(db, session.cafe_id, 10)).map(
      ({ id, amountRials, reference, createdAt }) => ({ id, amountRials, reference, createdAt }),
    ),
  });
}

/** Where the café wants its deposits. @param {D1Database} db @param {boolean} demo @param {Staff} session @param {any} body */
export async function savePayoutAccount(db, demo, session, body) {
  const iban = normalizeIban(body.iban),
    holder = String(body.holder || "")
      .trim()
      .slice(0, 80);
  if (!iban)
    return reply(
      { error: "invalid_iban", message: "شماره شبا درست نیست؛ ۲۴ رقم بعد از IR را بررسی کنید." },
      400,
    );
  if (holder.length < 3)
    return reply({ error: "invalid_holder", message: "نام صاحب حساب را وارد کنید." }, 400);
  await db
    .prepare("UPDATE cafes SET payout_iban=?,payout_holder=? WHERE id=?")
    .bind(iban, holder, session.cafe_id)
    .run();
  return readCafeSettlement(db, demo, session);
}
