// Guests who book and do not come. A café can ask them, and only them, for a deposit.
import { tehranNow, timeAt } from "./util/dates.js";

/** Missed bookings, with no visit since, after which a café may ask for a deposit. */
export const NO_SHOW_LIMIT = 2;

/**
 * How many bookings each of these guests has missed at any branch of the café in the last year,
 * counting from their last visit: coming once clears what was missed before it.
 * @param {D1Database} db @param {string} cafeId @param {string[]} mobiles
 * @returns {Promise<Map<string, number>>} only guests who missed any
 */
export async function noShowCounts(db, cafeId, mobiles) {
  const known = [...new Set(mobiles.filter(Boolean))];
  if (!known.length) return new Map();
  const { results } = await db
    .prepare(
      `SELECT r.mobile,COUNT(*) AS missed FROM reservations r JOIN branches b ON b.id=r.branch_id
       WHERE b.cafe_id=? AND r.mobile IN (SELECT value FROM json_each(?)) AND r.status='no_show' AND r.reserved_at>=?
         AND NOT EXISTS (SELECT 1 FROM reservations v JOIN branches vb ON vb.id=v.branch_id
           WHERE vb.cafe_id=b.cafe_id AND v.mobile=r.mobile AND v.status='completed' AND v.reserved_at>r.reserved_at)
       GROUP BY r.mobile`,
    )
    .bind(cafeId, JSON.stringify(known), timeAt(tehranNow().date, -365 * 1440))
    .all();
  return new Map(
    (results || []).map((row) => [
      String(/** @type {any} */ (row).mobile),
      Number(/** @type {any} */ (row).missed),
    ]),
  );
}
