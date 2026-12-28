// Deleting what is kept about a guest when they ask for it. Their name, mobile, notes, messages
// and comments go; the bookings themselves stay without a person, so the café's figures and the
// money records do not change. A guest is known only by mobile.
import { reply } from "./http.js";
import { isoInstant, tehranNow } from "./util/dates.js";
import { normalizeMobile } from "./util/mobile.js";

/** Stands where the guest's name was. */
export const ERASED_NAME = "مشتری حذف‌شده";
// Every branch, or those of one café. Takes the café's id twice.
const BRANCHES = "branch_id IN (SELECT id FROM branches WHERE ? IS NULL OR cafe_id=?)";

/**
 * What is kept under this mobile, and why it cannot be deleted yet: a booking that is still to
 * come needs its guest, and so does money on its way back to them.
 * @param {D1Database} db @param {string | null} cafeId null for every café @param {string} mobile
 */
async function guestRecords(db, cafeId, mobile) {
  const row = /** @type {Record<string, any>} */ (
      await db
        .prepare(
          `SELECT (SELECT COUNT(*) FROM reservations WHERE mobile=? AND ${BRANCHES}) AS bookings,
          (SELECT COUNT(*) FROM reservations WHERE mobile=? AND ${BRANCHES} AND status IN ('pending','confirmed','arrived') AND reserved_at>=?) AS open,
          (SELECT COUNT(*) FROM waitlist_entries WHERE mobile=? AND ${BRANCHES}) AS waitlist,
          (SELECT COUNT(*) FROM sms_messages WHERE mobile=? AND ${BRANCHES}) AS messages,
          (SELECT COUNT(*) FROM customers WHERE mobile=? AND (? IS NULL OR cafe_id=?)) AS customers,
          (SELECT COUNT(*) FROM payment_transactions f JOIN reservations r ON r.id=f.reservation_id WHERE r.mobile=? AND f.${BRANCHES} AND f.type='refund' AND f.sent_at IS NULL)
          +(SELECT COUNT(*) FROM payment_attempts a JOIN reservations r ON r.id=a.reservation_id WHERE r.mobile=? AND a.${BRANCHES} AND a.status='paid_late'
              AND EXISTS (SELECT 1 FROM payment_transactions t WHERE t.reservation_id=a.reservation_id AND t.type='payment' AND t.reference=a.reference
                AND NOT EXISTS (SELECT 1 FROM payment_transactions f WHERE f.reservation_id=t.reservation_id AND f.type='refund' AND f.reference='REF-MANUAL-'||t.id))) AS refunds`,
        )
        .bind(
          ...[mobile, cafeId, cafeId],
          ...[mobile, cafeId, cafeId, `${tehranNow().date}T00:00`],
          ...[mobile, cafeId, cafeId],
          ...[mobile, cafeId, cafeId],
          ...[mobile, cafeId, cafeId],
          ...[mobile, cafeId, cafeId],
          ...[mobile, cafeId, cafeId],
        )
        .first()
    ),
    count = (/** @type {string} */ key) => Number(row?.[key] || 0);
  return {
    bookings: count("bookings"),
    found: count("bookings") + count("waitlist") + count("messages") + count("customers") > 0,
    blocked: count("open")
      ? "این مشتری رزرو باز دارد. اول رزرو را لغو یا تمام کنید، بعد اطلاعاتش را حذف کنید."
      : count("refunds")
        ? "بازپرداخت این مشتری هنوز انجام نشده است. بعد از واریز، اطلاعاتش را حذف کنید."
        : "",
  };
}

/** Deletes the guest's data. @param {D1Database} db @param {string | null} cafeId @param {string} mobile */
async function erase(db, cafeId, mobile) {
  const records = await guestRecords(db, cafeId, mobile);
  if (!records.found) return guestNotFound();
  if (records.blocked) return reply({ error: "guest_busy", message: records.blocked }, 409);
  const now = isoInstant(),
    scope = [cafeId, cafeId],
    theirs = `reservation_id IN (SELECT id FROM reservations WHERE mobile=? AND ${BRANCHES})`;
  await db.batch([
    // Sent messages still count toward the café's quota, so their rows stay, empty.
    db
      .prepare(
        `UPDATE sms_messages SET mobile='',customer_name='',message='',provider_message_id=NULL,status=CASE WHEN status='queued' THEN 'cancelled' ELSE status END WHERE (mobile=? AND ${BRANCHES}) OR ${theirs}`,
      )
      .bind(mobile, ...scope, mobile, ...scope),
    // An unanswered survey goes; a rating stays in the café's average without its words or link.
    db.prepare(`DELETE FROM reviews WHERE rating IS NULL AND ${theirs}`).bind(mobile, ...scope),
    db
      .prepare(
        `UPDATE reviews SET comment='',published=0,token=lower(hex(randomblob(12))) WHERE ${theirs}`,
      )
      .bind(mobile, ...scope),
    db.prepare(`UPDATE payment_attempts SET card_pan=NULL WHERE ${theirs}`).bind(mobile, ...scope),
    db
      .prepare(
        `UPDATE waitlist_entries SET customer_name=?,mobile='',notes='',status=CASE WHEN status IN ('waiting','called') THEN 'cancelled' ELSE status END,updated_at=? WHERE mobile=? AND ${BRANCHES}`,
      )
      .bind(ERASED_NAME, now, mobile, ...scope),
    // Their points and visits go with the club membership.
    db
      .prepare("DELETE FROM customers WHERE mobile=? AND (? IS NULL OR cafe_id=?)")
      .bind(mobile, ...scope),
    db
      .prepare(
        `UPDATE reservations SET customer_name=?,mobile='',notes='',internal_notes='',updated_at=? WHERE mobile=? AND ${BRANCHES}`,
      )
      .bind(ERASED_NAME, now, mobile, ...scope),
  ]);
  return reply({ erased: true, bookings: records.bookings });
}
const guestNotFound = () =>
  reply({ error: "guest_not_found", message: "اطلاعاتی با این مشخصات پیدا نشد." }, 404);

/** The café's owner deletes a member of its club: that café's records only. */
export async function eraseCustomer(
  /** @type {D1Database} */ db,
  /** @type {import("./types").Staff} */ session,
  /** @type {string} */ customerId,
) {
  const customer = await db
    .prepare("SELECT mobile FROM customers WHERE id=? AND cafe_id=? LIMIT 1")
    .bind(customerId, session.cafe_id)
    .first();
  if (!customer?.mobile) return guestNotFound();
  return erase(db, session.cafe_id, String(customer.mobile));
}

const invalidMobile = () =>
  reply({ error: "invalid_mobile", message: "شماره موبایل معتبر نیست." }, 400);
/** What every café keeps under a mobile, for the platform owner. @param {D1Database} db @param {any} body */
export async function findGuest(db, body) {
  const mobile = normalizeMobile(body.mobile);
  if (!mobile) return invalidMobile();
  const records = await guestRecords(db, null, mobile);
  if (!records.found) return guestNotFound();
  const { results } = await db
    .prepare(
      "SELECT DISTINCT c.name FROM cafes c JOIN branches b ON b.cafe_id=c.id WHERE EXISTS (SELECT 1 FROM reservations r WHERE r.branch_id=b.id AND r.mobile=?) OR EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.branch_id=b.id AND w.mobile=?) OR EXISTS (SELECT 1 FROM customers m WHERE m.cafe_id=c.id AND m.mobile=?) ORDER BY c.name",
    )
    .bind(mobile, mobile, mobile)
    .all();
  return reply({
    mobile,
    bookings: records.bookings,
    cafes: (results || []).map((row) => String(row.name)),
    blocked: records.blocked,
  });
}
/** Deletes a guest at every café. @param {D1Database} db @param {any} body */
export async function eraseGuest(db, body) {
  const mobile = normalizeMobile(body.mobile);
  return mobile ? erase(db, null, mobile) : invalidMobile();
}
