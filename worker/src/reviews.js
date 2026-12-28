// The survey after a visit. Completing a booking of a branch that asks for ratings makes an
// unanswered review with an unguessable token, and queues one SMS with its link. The guest rates
// the visit once, at /r/<token> or from tracking. Staff read every answer and choose which
// comments the booking page shows; its average always counts every rating.
import { reply } from "./http.js";
import { smsReady, smsText } from "./sms.js";
import { isoInstant, tehranInstant } from "./util/dates.js";
import { randomId, randomToken } from "./util/ids.js";

const MINUTE = 60000,
  DAY = 86400000,
  TEHRAN_OFFSET = 210 * MINUTE;
export const REVIEW_LIMITS = { comment: 500 };
/** A guest who comes often is asked by SMS at most once in this long. */
const ASK_AGAIN_MS = 30 * DAY;
/** Below this many ratings the booking page shows no average: it would say little. */
const AVERAGE_FROM = 3;

/**
 * When a survey goes out: half an hour after the visit, and never at night in Tehran, when it
 * waits for ten in the morning.
 * @param {number} now
 */
export function surveyTime(now) {
  const at = now + 30 * MINUTE,
    local = at + TEHRAN_OFFSET,
    day = Math.floor(local / DAY) * DAY,
    hour = (local - day) / (60 * MINUTE);
  if (hour >= 10 && hour < 22) return isoInstant(at);
  return isoInstant(day + (hour >= 22 ? DAY : 0) + 10 * 60 * MINUTE - TEHRAN_OFFSET);
}

/**
 * Asks the guest of a booking that has just been completed.
 * @param {D1Database} db @param {import("./types").Branch} branch @param {any} reservation its row
 */
export async function inviteReview(db, branch, reservation, now = Date.now()) {
  const createdAt = isoInstant(now);
  await db
    .prepare(
      "INSERT INTO reviews (id,branch_id,reservation_id,token,created_at) VALUES (?,?,?,?,?) ON CONFLICT(reservation_id) DO NOTHING",
    )
    .bind(randomId("review"), branch.id, reservation.id, randomToken(), createdAt)
    .run();
  // A booking closed days late is no longer a visit to ask about by SMS.
  if (!reservation.mobile || tehranInstant(reservation.reserved_at) < isoInstant(now - 2 * DAY))
    return;
  await db
    .prepare(
      "INSERT INTO sms_messages (id,branch_id,reservation_id,kind,mobile,customer_name,message,status,scheduled_at,sent_at,provider,provider_message_id,error,created_at) SELECT ?,?,?,'review',?,?,?,'queued',?,NULL,'demo',NULL,'',? WHERE NOT EXISTS (SELECT 1 FROM sms_messages WHERE branch_id=? AND kind='review' AND mobile=? AND created_at>? AND status NOT IN ('cancelled','failed','skipped'))",
    )
    .bind(
      randomId("sms"),
      branch.id,
      reservation.id,
      reservation.mobile,
      reservation.customer_name,
      smsText("review", {}, branch),
      surveyTime(now),
      createdAt,
      branch.id,
      reservation.mobile,
      isoInstant(now - ASK_AGAIN_MS),
    )
    .run();
}

const reviewNotFound = () =>
  reply({ error: "review_not_found", message: "این لینک نظرسنجی پیدا نشد." }, 404);
const surveyRow = (/** @type {D1Database} */ db, /** @type {string} */ token) =>
  db
    .prepare(
      "SELECT v.rating,v.comment,r.customer_name,r.reserved_at,b.name AS branch_name,b.slug AS branch_slug,c.name AS cafe_name,c.slug AS cafe_slug FROM reviews v JOIN reservations r ON r.id=v.reservation_id JOIN branches b ON b.id=v.branch_id JOIN cafes c ON c.id=b.cafe_id WHERE v.token=? LIMIT 1",
    )
    .bind(token)
    .first();
const survey = (/** @type {any} */ row) => ({
  cafeName: row.cafe_name,
  branchName: row.branch_name,
  customerName: row.customer_name,
  date: row.reserved_at.slice(0, 10),
  time: row.reserved_at.slice(11, 16),
  answered: row.rating !== null,
  rating: row.rating,
  comment: row.comment,
  bookingUrl: `/${row.cafe_slug}/${row.branch_slug}`,
});
/** The survey as its guest sees it. @param {D1Database} db @param {string} token */
export async function readReview(db, token) {
  const row = await surveyRow(db, token);
  return row ? reply(survey(row)) : reviewNotFound();
}
/**
 * The guest's answer, given once.
 * @param {D1Database} db @param {string} token @param {{ rating?: number, comment?: string }} body
 */
export async function answerReview(db, token, body) {
  const rating = Number(body.rating),
    comment = String(body.comment || "")
      .trim()
      .slice(0, REVIEW_LIMITS.comment);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    return reply({ error: "invalid_rating", message: "از ۱ تا ۵ ستاره انتخاب کنید." }, 400);
  const saved = await db
      .prepare(
        "UPDATE reviews SET rating=?,comment=?,answered_at=? WHERE token=? AND rating IS NULL",
      )
      .bind(rating, comment, isoInstant(), token)
      .run(),
    row = await surveyRow(db, token);
  if (!row) return reviewNotFound();
  if (!saved.meta?.changes)
    return reply(
      { error: "already_reviewed", message: "نظر شما درباره‌ی این مراجعه قبلاً ثبت شده است." },
      409,
    );
  return reply(survey(row));
}

/** Only the first word of a guest's name is shown to other customers. */
const firstName = (/** @type {string} */ name) => name.trim().split(/\s+/)[0] || "مهمان";
const average = (/** @type {number} */ sum, /** @type {number} */ count) =>
  Math.round((sum / count) * 10) / 10;

/**
 * What the booking page shows: nothing until staff show a comment, then the latest shown comments
 * with the count and average of every rating, low ones included.
 * @param {D1Database} db @param {import("./types").Branch} branch
 */
export async function publicReviews(db, branch) {
  const [totals, shown] = await db.batch([
      db
        .prepare(
          "SELECT COUNT(rating) AS count,COALESCE(SUM(rating),0) AS sum FROM reviews WHERE branch_id=?",
        )
        .bind(branch.id),
      db
        .prepare(
          "SELECT v.rating,v.comment,r.customer_name,r.reserved_at FROM reviews v JOIN reservations r ON r.id=v.reservation_id WHERE v.branch_id=? AND v.published=1 AND v.rating IS NOT NULL ORDER BY v.answered_at DESC LIMIT 20",
        )
        .bind(branch.id),
    ]),
    rows = /** @type {any[]} */ (shown.results || []);
  if (!rows.length) return { count: 0, average: null, reviews: [] };
  const { count, sum } = /** @type {any} */ (totals.results[0]);
  return {
    count,
    average: count >= AVERAGE_FROM ? average(sum, count) : null,
    reviews: rows.map((row) => ({
      name: firstName(row.customer_name),
      rating: row.rating,
      comment: row.comment,
      date: row.reserved_at.slice(0, 10),
    })),
  };
}

/**
 * The panel's report: figures of every survey, and the latest 100 answers.
 * @param {import("./types").Env} env @param {import("./types").Branch} branch
 * @param {boolean} enabled
 */
export async function readReviews(env, branch, enabled) {
  const [byRating, latest] = await env.DB.batch([
      env.DB.prepare(
        "SELECT rating,COUNT(*) AS count FROM reviews WHERE branch_id=? GROUP BY rating",
      ).bind(branch.id),
      env.DB.prepare(
        "SELECT v.id,v.rating,v.comment,v.published,v.answered_at,r.customer_name,r.mobile,r.tracking_code,r.reserved_at FROM reviews v JOIN reservations r ON r.id=v.reservation_id WHERE v.branch_id=? AND v.rating IS NOT NULL ORDER BY v.answered_at DESC LIMIT 100",
      ).bind(branch.id),
    ]),
    counts = new Map(
      /** @type {any[]} */ (byRating.results || []).map((row) => [row.rating, Number(row.count)]),
    ),
    distribution = [5, 4, 3, 2, 1].map((rating) => ({ rating, count: counts.get(rating) || 0 })),
    answered = distribution.reduce((total, row) => total + row.count, 0),
    sum = distribution.reduce((total, row) => total + row.rating * row.count, 0);
  return {
    enabled,
    smsReady: smsReady(env, "review"),
    stats: {
      asked: answered + (counts.get(null) || 0),
      answered,
      average: answered ? average(sum, answered) : null,
      distribution,
    },
    reviews: /** @type {any[]} */ (latest.results || []).map((row) => ({
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      published: Boolean(row.published),
      answeredAt: row.answered_at,
      customerName: row.customer_name,
      mobile: row.mobile,
      trackingCode: row.tracking_code,
      date: row.reserved_at.slice(0, 10),
      time: row.reserved_at.slice(11, 16),
    })),
  };
}
/**
 * Shows a comment on the booking page, or takes it off.
 * @param {D1Database} db @param {import("./types").Branch} branch @param {string} id
 * @param {{ published?: boolean }} body
 */
export async function updateReview(db, branch, id, body) {
  if (typeof body.published !== "boolean") return reply({ error: "invalid_review" }, 400);
  const row = await db
    .prepare(
      "SELECT comment FROM reviews WHERE id=? AND branch_id=? AND rating IS NOT NULL LIMIT 1",
    )
    .bind(id, branch.id)
    .first();
  if (!row) return reply({ error: "review_not_found", message: "نظر پیدا نشد." }, 404);
  if (body.published && !row.comment)
    return reply(
      { error: "comment_required", message: "این مهمان فقط امتیاز داده و متنی ننوشته است." },
      409,
    );
  await db
    .prepare("UPDATE reviews SET published=? WHERE id=?")
    .bind(body.published ? 1 : 0, id)
    .run();
  return reply({ id, published: body.published });
}
