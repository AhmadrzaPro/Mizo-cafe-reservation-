import { IN_SERVICE, bookingTimeError, inServiceBinds, lockTimes } from "./availability.js";
import { paymentMode } from "./gateway.js";
import { reply } from "./http.js";
import { queueReservationMessages } from "./notifications.js";
import { NO_SHOW_LIMIT, noShowCounts } from "./no-shows.js";
import { consumeHoldStatement } from "./holds.js";
import { preorderLines, preorderLinesOf, preorderSummary } from "./menu.js";
import { limitValue } from "./rate-limit.js";
import { onlineBookingPaused } from "./subscription.js";
import { dayRules, defaultSettings } from "./settings.js";
import { minutes, tehranNow, validDate, validTime } from "./util/dates.js";
import { randomId, trackingCode } from "./util/ids.js";
import { normalizeMobile } from "./util/mobile.js";
export function depositFor(settings, time, partySize) {
  if (!settings.depositEnabled) return 0;
  if (
    settings.depositPeakOnly &&
    (minutes(time) < minutes(settings.depositPeakStart) ||
      minutes(time) >= minutes(settings.depositPeakEnd))
  )
    return 0;
  return depositAmountOf(settings, partySize);
}
/** The branch's deposit for a party, whenever one is asked. */
function depositAmountOf(settings, partySize) {
  return settings.depositMode === "per_person"
    ? settings.depositAmountRials * partySize
    : settings.depositAmountRials;
}
/** @param {D1Database} db @param {string | null} [branchId] */
export async function expireUnpaidReservations(db, branchId = null) {
  const now = new Date().toISOString();
  const result = await db.batch([
    db
      .prepare(
        "UPDATE reservations SET status='cancelled',payment_status='failed',updated_at=? WHERE payment_status='pending' AND status='pending' AND payment_due_at<=? AND (? IS NULL OR branch_id=?)",
      )
      .bind(now, now, branchId, branchId),
    db
      .prepare(
        "DELETE FROM reservation_locks WHERE reservation_id IN (SELECT id FROM reservations WHERE status='cancelled' AND payment_status='failed' AND (? IS NULL OR branch_id=?))",
      )
      .bind(branchId, branchId),
    db
      .prepare(
        "UPDATE sms_messages SET status='cancelled' WHERE status='queued' AND reservation_id IN (SELECT id FROM reservations WHERE status='cancelled' AND payment_status='failed' AND (? IS NULL OR branch_id=?))",
      )
      .bind(branchId, branchId),
  ]);
  return { expired: result[0].meta?.changes || 0 };
}
export async function createReservation(env, branch, body, settings, operational = false) {
  const db = env.DB;
  const rawMobile = normalizeMobile(body.mobile),
    mobile = rawMobile || "",
    name = String(body.customerName || "")
      .trim()
      .slice(0, 70),
    date = body.date,
    time = body.time,
    partySize = Number(body.partySize),
    ids = [...new Set(Array.isArray(body.tableIds) ? body.tableIds.map(String) : [])],
    source = ["phone", "walk_in"].includes(body.source) ? body.source : "web";
  if (!operational && settings.depositEnabled && paymentMode(env) === "none")
    return reply(
      {
        error: "payment_not_configured",
        message: "درگاه پرداخت واقعی هنوز فعال نیست؛ رزرو بیعانه‌دار موقتاً در دسترس نیست.",
      },
      503,
    );
  if (!operational && !settings.reservationsEnabled)
    return reply({ error: "reservations_disabled", message: "رزرو آنلاین موقتاً متوقف است." }, 409);
  // An unpaid subscription past its grace period pauses public booking; staff can still book.
  if (!operational && (await onlineBookingPaused(db, branch.cafe_id)))
    return reply(
      {
        error: "online_booking_paused",
        message: "رزرو آنلاین این کافه موقتاً در دسترس نیست؛ لطفاً با کافه تماس بگیرید.",
      },
      409,
    );
  if (!name) return reply({ error: "name_required", message: "نام مشتری را وارد کنید." }, 400);
  if (!operational && !rawMobile)
    return reply({ error: "invalid_mobile", message: "شماره موبایل معتبر وارد کنید." }, 400);
  if (body.mobile && !rawMobile)
    return reply({ error: "invalid_mobile", message: "شماره موبایل معتبر وارد کنید." }, 400);
  if (!validDate(date) || !validTime(time))
    return reply({ error: "invalid_datetime", message: "تاریخ یا ساعت معتبر نیست." }, 400);
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > settings.maxPartySize)
    return reply({ error: "invalid_party_size", message: "تعداد مهمان‌ها معتبر نیست." }, 400);
  if (!ids.length || ids.length > 4)
    return reply({ error: "table_required", message: "یک میز انتخاب کنید." }, 400);
  const rules = await dayRules(db, branch, date);
  if (bookingTimeError(date, time, settings.reservationDuration, rules, operational))
    return reply(
      {
        error: "outside_hours",
        message: rules.reason || "زمان گذشته یا خارج از ساعت کاری قابل رزرو نیست.",
      },
      409,
    );
  const placeholders = ids.map(() => "?").join(","),
    tableResult = await db
      .prepare(
        `SELECT t.id,t.name,t.capacity FROM cafe_tables t JOIN areas a ON a.id=t.area_id WHERE a.branch_id=? AND t.reservable=1 AND ${IN_SERVICE} AND a.kind IN (SELECT kind FROM areas WHERE branch_id=? AND (?='both' OR kind=?)) AND t.id IN (${placeholders})`,
      )
      .bind(
        branch.id,
        ...inServiceBinds(date),
        branch.id,
        branch.space_mode || "indoor",
        branch.space_mode || "indoor",
        ...ids,
      )
      .all(),
    tables = tableResult.results || [];
  if (tables.length !== ids.length)
    return reply({ error: "invalid_table", message: "میز انتخاب‌شده معتبر نیست." }, 400);
  if (tables.reduce((sum, t) => sum + t.capacity, 0) < partySize)
    return reply(
      { error: "insufficient_capacity", message: "ظرفیت میز برای تعداد مهمان‌ها کافی نیست." },
      400,
    );
  // Drinks and food pre-ordered with the booking, priced from the menu as it is now.
  const preorder = await preorderLines(db, branch, body.items, settings);
  if ("error" in preorder) return preorder.error;
  // A guest who keeps missing bookings pays the branch's deposit at any hour, even where nobody
  // else does. Staff who book for them decide themselves.
  const usualDeposit = operational ? 0 : depositFor(settings, time, partySize),
    missed =
      !operational && !usualDeposit && settings.noShowDeposit
        ? (await noShowCounts(db, branch.cafe_id, [mobile])).get(mobile) || 0
        : 0,
    forNoShows = missed >= NO_SHOW_LIMIT;
  if (forNoShows && paymentMode(env) === "none")
    return reply(
      {
        error: "payment_not_configured",
        message: "رزرو آنلاین با این شماره فعلاً ممکن نیست؛ لطفاً با کافه تماس بگیرید.",
      },
      503,
    );
  const now = new Date().toISOString(),
    reservationId = randomId("reservation"),
    customerId = mobile ? `customer:${branch.cafe_id}:${mobile}` : null,
    code = trackingCode(),
    depositAmount = forNoShows ? depositAmountOf(settings, partySize) : usualDeposit,
    paymentStatus = depositAmount > 0 ? "pending" : "not_required",
    paymentDueAt =
      depositAmount > 0
        ? new Date(Date.now() + settings.paymentDeadlineMinutes * 60000).toISOString()
        : null,
    status =
      depositAmount > 0
        ? "pending"
        : operational
          ? body.status === "pending"
            ? "pending"
            : "confirmed"
          : settings.autoConfirm
            ? "confirmed"
            : "pending",
    reservedAt = `${date}T${time}`,
    locks = lockTimes(date, time),
    statements = [],
    // Public bookings are capped per mobile and branch. The cap is evaluated inside the booking
    // batch, so concurrent requests cannot both pass it; a capped booking writes nothing.
    activeCap = operational ? null : limitValue(env, "MAX_ACTIVE_RESERVATIONS_PER_MOBILE", 3),
    underActiveCap = /** @type {[string, unknown[]]} */ ([
      "(SELECT COUNT(*) FROM reservations WHERE branch_id=? AND mobile=? AND status IN ('pending','confirmed') AND reserved_at>=?)<?",
      [branch.id, mobile, tehranNow().key, activeCap],
    ]),
    reservationInserted = /** @type {[string, unknown[]]} */ ([
      "EXISTS (SELECT 1 FROM reservations WHERE id=?)",
      [reservationId],
    ]),
    insert = (sql, args, [condition, conditionArgs]) =>
      activeCap
        ? db
            .prepare(sql.replace(/ VALUES \(([?,]+)\)/, ` SELECT $1 WHERE ${condition}`))
            .bind(...args, ...conditionArgs)
        : db.prepare(sql).bind(...args);
  // The customer's own hold on the table is removed first, in this same transaction, so the
  // reservation_table_held trigger lets their booking through while still refusing everyone else.
  if (body.holdToken) statements.push(await consumeHoldStatement(db, branch, body.holdToken));
  if (customerId)
    statements.push(
      insert(
        "INSERT INTO customers (id,cafe_id,mobile,name,last_seen_at,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(cafe_id,mobile) DO UPDATE SET name=excluded.name,last_seen_at=excluded.last_seen_at",
        [customerId, branch.cafe_id, mobile, name, now, now],
        underActiveCap,
      ),
    );
  statements.push(
    insert(
      "INSERT INTO reservations (id,branch_id,customer_id,tracking_code,customer_name,mobile,party_size,reserved_at,duration_minutes,buffer_minutes,status,source,notes,internal_notes,deposit_amount_rials,payment_status,payment_due_at,paid_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [
        reservationId,
        branch.id,
        customerId,
        code,
        name,
        mobile,
        partySize,
        reservedAt,
        settings.reservationDuration,
        settings.bufferMinutes,
        status,
        source,
        String(body.notes || "")
          .trim()
          .slice(0, 240),
        String(body.internalNotes || "")
          .trim()
          .slice(0, 500),
        depositAmount,
        paymentStatus,
        paymentDueAt,
        null,
        now,
        now,
      ],
      underActiveCap,
    ),
  );
  for (const t of tables)
    statements.push(
      insert(
        "INSERT INTO reservation_tables (reservation_id,table_id) VALUES (?,?)",
        [reservationId, t.id],
        reservationInserted,
      ),
    );
  for (const t of tables)
    for (const lock of locks)
      statements.push(
        insert(
          "INSERT INTO reservation_locks (id,reservation_id,table_id,lock_start) VALUES (?,?,?,?)",
          [`${t.id}:${lock}`, reservationId, t.id, lock],
          reservationInserted,
        ),
      );
  for (const line of preorder.lines)
    statements.push(
      insert(
        "INSERT INTO reservation_items (id,reservation_id,menu_item_id,name,price_rials,quantity,created_at) VALUES (?,?,?,?,?,?,?)",
        [
          randomId("item"),
          reservationId,
          line.menuItemId,
          line.name,
          line.priceRials,
          line.quantity,
          now,
        ],
        reservationInserted,
      ),
    );
  let results;
  try {
    results = await db.batch(statements);
  } catch (error) {
    console.error("reservation_conflict", error);
    return reply(
      {
        error: "slot_taken",
        message: "این میز همین الان رزرو شد؛ لطفاً زمان یا میز دیگری انتخاب کنید.",
      },
      409,
    );
  }
  if (activeCap && !results[(body.holdToken ? 1 : 0) + (customerId ? 1 : 0)].meta?.changes)
    return reply(
      {
        error: "active_reservation_limit",
        message: "تعداد رزروهای فعال این شماره در این شعبه به سقف رسیده است.",
      },
      429,
    );
  const reservation = {
    id: reservationId,
    trackingCode: code,
    customerName: name,
    mobile,
    partySize,
    date,
    time,
    durationMinutes: settings.reservationDuration,
    tables: tables.map((t) => t.name),
    source,
  };
  let notifications = { confirmation: "skipped", reminder: "skipped" };
  if (!depositAmount)
    try {
      notifications = await queueReservationMessages(env, branch, reservation, settings);
    } catch (error) {
      console.error("reservation_notification_queue_failed", error);
      notifications = { confirmation: "failed", reminder: "failed" };
    }
  return reply(
    {
      trackingCode: code,
      status,
      reservation,
      preorder: preorderSummary(preorder.lines),
      notifications,
      payment: {
        required: depositAmount > 0,
        amountRials: depositAmount,
        // Why this guest is asked where others may not be.
        reason: forNoShows ? "no_show" : null,
        status: paymentStatus,
        dueAt: paymentDueAt,
        refundPolicy: settings.refundPolicy,
        provider: "demo",
      },
    },
    201,
  );
}
export async function lookupReservation(db, code, mobile) {
  const normalized = normalizeMobile(mobile);
  if (!normalized) return null;
  const row = await db
    .prepare(
      "SELECT r.id,r.branch_id,r.tracking_code,r.customer_name,r.mobile,r.party_size,r.reserved_at,r.duration_minutes,r.status,r.notes,r.deposit_amount_rials,r.payment_status,r.payment_due_at,r.paid_at,b.name AS branch_name,s.refund_policy,(SELECT v.token FROM reviews v WHERE v.reservation_id=r.id AND v.rating IS NULL) AS review_token,GROUP_CONCAT(t.name,'، ') AS table_names FROM reservations r JOIN branches b ON b.id=r.branch_id LEFT JOIN branch_settings s ON s.branch_id=b.id LEFT JOIN reservation_tables rt ON rt.reservation_id=r.id LEFT JOIN cafe_tables t ON t.id=rt.table_id WHERE r.tracking_code=? AND r.mobile=? GROUP BY r.id LIMIT 1",
    )
    .bind(code, normalized)
    .first();
  if (!row) return null;
  return { ...row, preorder_items: (await preorderLinesOf(db, [row.id])).get(row.id) || [] };
}
export function publicReservation(row) {
  return {
    trackingCode: row.tracking_code,
    customerName: row.customer_name,
    mobile: row.mobile,
    partySize: row.party_size,
    date: row.reserved_at.slice(0, 10),
    time: row.reserved_at.slice(11, 16),
    durationMinutes: row.duration_minutes,
    status: row.status,
    branchName: row.branch_name,
    tables: row.table_names ? row.table_names.split("، ") : [],
    notes: row.notes,
    preorder: preorderSummary(row.preorder_items || []),
    // The survey's link name while the visit is not rated yet (/r/<token>).
    reviewToken: row.review_token || null,
    payment: {
      required: Number(row.deposit_amount_rials) > 0,
      amountRials: Number(row.deposit_amount_rials || 0),
      status: row.payment_status || "not_required",
      dueAt: row.payment_due_at,
      paidAt: row.paid_at,
      refundPolicy: row.refund_policy || defaultSettings.refundPolicy,
      provider: "demo",
    },
  };
}
export async function cancelReservation(db, row, code, mobile) {
  if (!["pending", "confirmed"].includes(row.status))
    return reply({ error: "cannot_cancel", message: "این رزرو قابل لغو نیست." }, 409);
  // Once its time has come the café decides (arrived or no-show); the customer can no longer cancel.
  if (row.reserved_at <= tehranNow().key)
    return reply(
      {
        error: "reservation_started",
        message: "زمان این رزرو رسیده یا گذشته است؛ برای تغییر با کافه تماس بگیرید.",
      },
      409,
    );
  const result = await db.batch([
    db
      .prepare(
        "UPDATE reservations SET status='cancelled',updated_at=? WHERE id=? AND status IN ('pending','confirmed')",
      )
      .bind(new Date().toISOString(), row.id),
    db
      .prepare(
        "DELETE FROM reservation_locks WHERE reservation_id=? AND EXISTS (SELECT 1 FROM reservations WHERE id=? AND status='cancelled')",
      )
      .bind(row.id, row.id),
    db
      .prepare(
        "UPDATE sms_messages SET status='cancelled' WHERE reservation_id=? AND status='queued' AND EXISTS (SELECT 1 FROM reservations WHERE id=? AND status='cancelled')",
      )
      .bind(row.id, row.id),
  ]);
  if (!result[0].meta?.changes) return reply({ error: "cannot_cancel" }, 409);
  return reply(publicReservation(await lookupReservation(db, code, mobile)));
}
