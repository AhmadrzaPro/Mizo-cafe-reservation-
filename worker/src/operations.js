import { noShowCounts } from "./no-shows.js";
import { hasPermission, permissionsFor } from "./auth/session.js";
import {
  IN_SERVICE,
  availableTables,
  bookingTimeError,
  inService,
  inServiceBinds,
  lockTimes,
} from "./availability.js";
import { reply } from "./http.js";
import { awardLoyaltyVisit } from "./loyalty.js";
import { preorderLinesOf, preorderSummary } from "./menu.js";
import { inviteReview } from "./reviews.js";
import { dayRules, openSpan } from "./settings.js";
import { minutes, tehranInstant, tehranNow, timeAt, validDate, validTime } from "./util/dates.js";
import { randomId } from "./util/ids.js";
import { normalizeMobile } from "./util/mobile.js";
export function operationalReservation(row) {
  return {
    id: row.id,
    trackingCode: row.tracking_code,
    customerName: row.customer_name,
    mobile: row.mobile,
    partySize: row.party_size,
    date: row.reserved_at.slice(0, 10),
    time: row.reserved_at.slice(11, 16),
    durationMinutes: row.duration_minutes,
    status: row.status,
    source: row.source,
    notes: row.notes,
    internalNotes: row.internal_notes || "",
    tableIds: row.table_ids ? row.table_ids.split("|") : [],
    tables: row.table_names ? row.table_names.split("، ") : [],
    createdAt: row.created_at,
  };
}
export async function readOperations(db, branch, date, session, viewTime, settings) {
  const spaceMode = ["indoor", "outdoor", "both"].includes(branch.space_mode)
    ? branch.space_mode
    : "indoor";
  const [reservationsResult, tablesResult, waitlistResult] = await db.batch([
    db
      .prepare(
        "SELECT r.*,GROUP_CONCAT(t.id,'|') AS table_ids,GROUP_CONCAT(t.name,'، ') AS table_names FROM reservations r LEFT JOIN reservation_tables rt ON rt.reservation_id=r.id LEFT JOIN cafe_tables t ON t.id=rt.table_id WHERE r.branch_id=? AND r.reserved_at>=? AND r.reserved_at<? AND datetime(r.reserved_at,'+'||r.duration_minutes||' minutes')>datetime(?) GROUP BY r.id ORDER BY r.reserved_at",
      )
      // The day's reservations, and last night's that run past midnight into it.
      .bind(branch.id, timeAt(date, -1440), `${date}T24`, `${date}T00:00`),
    db
      .prepare(
        "SELECT t.id,t.name,t.capacity,t.shape,t.position_x,t.position_y,t.reservable,t.operational_status,a.id AS area_id,a.name AS area_name,a.width AS area_width,a.height AS area_height FROM cafe_tables t JOIN areas a ON a.id=t.area_id WHERE a.branch_id=? AND (?='both' OR a.kind=?) ORDER BY a.sort_order,t.name",
      )
      .bind(branch.id, spaceMode, spaceMode),
    db
      .prepare(
        "SELECT id,customer_name,mobile,party_size,quoted_minutes,status,notes,created_at,updated_at FROM waitlist_entries WHERE branch_id=? AND status IN ('waiting','called') ORDER BY created_at",
      )
      .bind(branch.id),
  ]);
  // Last night's late bookings only show on the tables they still hold; the list, the counts and
  // the next booking are the day's own.
  const rows = reservationsResult.results || [],
    lines = await preorderLinesOf(
      db,
      rows.filter((r) => String(r.reserved_at).slice(0, 10) === date).map((r) => String(r.id)),
    ),
    overlapping = rows.map((row) => ({
      ...operationalReservation(row),
      preorder: preorderSummary(lines.get(String(row.id)) || []),
    })),
    dayReservations = overlapping.filter((r) => r.date === date),
    missed = await noShowCounts(
      db,
      branch.cafe_id,
      dayReservations.map((r) => String(r.mobile || "")),
    ),
    // Bookings this guest missed since their last visit, for staff to call and make sure.
    reservations = dayReservations.map((r) => ({ ...r, noShows: missed.get(r.mobile) || 0 })),
    now = tehranNow(),
    selectedTime = validTime(viewTime) ? viewTime : date === now.date ? now.time : "12:00",
    viewKey = `${date}T${selectedTime}`,
    viewMinute = minutes(selectedTime),
    tableRows = tablesResult.results || [],
    rules = await dayRules(db, branch, date),
    span = openSpan(rules),
    withinHours =
      viewKey >= now.key &&
      !rules.closed &&
      viewMinute >= span.open &&
      viewMinute + settings.reservationDuration <= span.close,
    freeIds = new Set(
      withinHours
        ? (await availableTables(db, date, selectedTime, settings, tableRows)).map((t) => t.id)
        : [],
    ),
    // Guests marked arrived whose time is up but who are still seated: nobody has marked them
    // completed. They keep their tables until someone does, at now and at any earlier view time.
    overstaying = overlapping.filter(
      (r) =>
        r.status === "arrived" &&
        date === now.date &&
        timeAt(r.date, minutes(r.time) + r.durationMinutes) <= now.key,
    ),
    seatedNow = viewKey <= now.key;
  const tables = tableRows.map((table) => {
    // «نظافت» and «غیرفعال» are today's; on another day the table is as booked.
    let liveStatus = inService(table, date) ? "available" : table.operational_status,
      reservation = /** @type {(typeof overlapping)[number] | null} */ (null);
    const canQuickLock = Boolean(
      table.reservable &&
      liveStatus === "available" &&
      freeIds.has(table.id) &&
      !(seatedNow && overstaying.some((r) => r.tableIds.includes(table.id))),
    );
    if (!["dirty", "inactive"].includes(liveStatus)) {
      const active = overlapping.filter(
          (r) =>
            r.tableIds.includes(table.id) &&
            !["cancelled", "completed", "no_show"].includes(r.status),
        ),
        // Minutes from this day's midnight: last night's late bookings start before it.
        startOf = (/** @type {{ date: string, time: string }} */ r) =>
          minutes(r.time) - (r.date < date ? 1440 : 0),
        match = active.find((r) => {
          const start = startOf(r);
          return (
            viewMinute >= start &&
            (viewMinute < start + r.durationMinutes || (seatedNow && overstaying.includes(r)))
          );
        }),
        future = active
          .filter((r) => startOf(r) > viewMinute)
          .sort((a, b) => a.time.localeCompare(b.time))[0];
      if (match) {
        reservation = match;
        liveStatus = "occupied";
      } else if (future) {
        reservation = future;
        liveStatus = canQuickLock ? "available" : "upcoming";
      } else liveStatus = "available";
    }
    return {
      id: table.id,
      name: table.name,
      capacity: table.capacity,
      shape: table.shape,
      x: table.position_x,
      y: table.position_y,
      reservable: Boolean(table.reservable),
      manualStatus: table.operational_status || "available",
      liveStatus,
      canQuickLock,
      areaId: table.area_id,
      areaName: table.area_name,
      areaWidth: table.area_width,
      areaHeight: table.area_height,
      reservation: reservation
        ? {
            trackingCode: reservation.trackingCode,
            customerName: reservation.customerName,
            time: reservation.time,
            partySize: reservation.partySize,
            source: reservation.source,
          }
        : null,
    };
  });
  const active = reservations.filter(
      (r) => !["cancelled", "completed", "no_show"].includes(r.status),
    ),
    occupied = tables.filter((t) => t.liveStatus === "occupied"),
    totalCapacity = tables
      .filter((t) => t.reservable && t.liveStatus !== "inactive")
      .reduce((s, t) => s + t.capacity, 0),
    usedCapacity = occupied.reduce((s, t) => s + t.capacity, 0),
    next =
      active
        .filter((r) => `${r.date}T${r.time}` >= viewKey)
        .sort((a, b) => a.time.localeCompare(b.time))[0] || null,
    delayed = active.filter(
      (r) => ["pending", "confirmed"].includes(r.status) && `${r.date}T${r.time}` < viewKey,
    ).length;
  const alerts = overstayAlerts(overstaying, overlapping, tableRows, now);
  const canReadReservations = hasPermission(session, "reservations.read"),
    canReadWaitlist = hasPermission(session, "waitlist.read"),
    visibleTables = canReadReservations
      ? tables
      : tables.map((table) => ({
          ...table,
          reservation: table.reservation ? { time: table.reservation.time } : null,
        }));
  return {
    date,
    viewTime: selectedTime,
    branch: { id: branch.id, name: branch.name },
    permissions: permissionsFor(session.role),
    stats: {
      reservations: canReadReservations ? active.length : 0,
      guests: canReadReservations ? active.reduce((s, r) => s + r.partySize, 0) : 0,
      occupiedTables: occupied.length,
      totalTables: tables.length,
      capacityPercent: totalCapacity ? Math.round((usedCapacity / totalCapacity) * 100) : 0,
      remainingCapacity: Math.max(0, totalCapacity - usedCapacity),
      waiting: canReadWaitlist
        ? (waitlistResult.results || []).filter((x) => x.status === "waiting").length
        : 0,
      delayed: canReadReservations ? delayed : 0,
    },
    nextReservation: canReadReservations ? next : null,
    alerts: canReadReservations
      ? alerts
      : alerts.map((a) => ({
          ...a,
          customerName: "",
          trackingCode: "",
          next: a.next && { ...a.next, customerName: "" },
        })),
    reservations: canReadReservations ? reservations : [],
    // What the bar has to make: every pre-order still to come or being served today, for the
    // barista too, who sees the table and time but not who booked.
    preorders: reservations
      .filter((r) => r.preorder && ["pending", "confirmed", "arrived"].includes(r.status))
      .sort((a, b) => a.time.localeCompare(b.time))
      .map((r) => ({
        time: r.time,
        tables: r.tables,
        partySize: r.partySize,
        status: r.status,
        customerName: canReadReservations ? r.customerName : "",
        trackingCode: canReadReservations ? r.trackingCode : "",
        ...r.preorder,
      })),
    tables: visibleTables,
    waitlist: canReadWaitlist
      ? (waitlistResult.results || []).map((x) => ({
          id: x.id,
          customerName: x.customer_name,
          mobile: x.mobile,
          partySize: x.party_size,
          quotedMinutes: x.quoted_minutes,
          status: x.status,
          notes: x.notes,
          createdAt: x.created_at,
        }))
      : [],
  };
}
/** Minutes from one Tehran local `YYYY-MM-DDTHH:MM` to another. */
const minutesBetween = (/** @type {string} */ from, /** @type {string} */ to) =>
  Math.round((Date.parse(`${to}:00Z`) - Date.parse(`${from}:00Z`)) / 60000);
/**
 * One alert for each guest still seated after their time: how long they have overstayed, and the
 * next booking on their tables, which arrives to a table that may not be free.
 * @param {ReturnType<typeof operationalReservation>[]} overstaying
 * @param {ReturnType<typeof operationalReservation>[]} all
 * @param {{ id: string, name: string }[]} tableRows
 * @param {{ key: string }} now
 */
function overstayAlerts(overstaying, all, tableRows, now) {
  const nameOf = new Map(tableRows.map((t) => [t.id, t.name]));
  return overstaying
    .map((r) => {
      const endKey = timeAt(r.date, minutes(r.time) + r.durationMinutes),
        startKey = `${r.date}T${r.time}`,
        next = all
          .filter(
            (o) =>
              o !== r &&
              ["pending", "confirmed"].includes(o.status) &&
              `${o.date}T${o.time}` > startKey &&
              o.tableIds.some((id) => r.tableIds.includes(id)),
          )
          .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`))[0];
      return {
        trackingCode: r.trackingCode,
        customerName: r.customerName,
        tables: r.tableIds.map((id) => nameOf.get(id) || id),
        endedAt: endKey.slice(11, 16),
        minutesOver: minutesBetween(endKey, now.key),
        next: next
          ? {
              time: next.time,
              customerName: next.customerName,
              minutesUntil: minutesBetween(now.key, `${next.date}T${next.time}`),
            }
          : null,
      };
    })
    .sort((a, b) => (a.next?.minutesUntil ?? 1e9) - (b.next?.minutesUntil ?? 1e9));
}
export async function updateOperationalReservation(db, branch, code, body, settings) {
  const row = await db
    .prepare("SELECT * FROM reservations WHERE branch_id=? AND tracking_code=? LIMIT 1")
    .bind(branch.id, code)
    .first();
  if (!row) return reply({ error: "reservation_not_found", message: "رزرو پیدا نشد." }, 404);
  const name = String(body.customerName ?? row.customer_name)
      .trim()
      .slice(0, 70),
    mobile = body.mobile === undefined ? row.mobile : normalizeMobile(body.mobile) || "",
    partySize = Number(body.partySize ?? row.party_size),
    date = body.date || row.reserved_at.slice(0, 10),
    time = body.time || row.reserved_at.slice(11, 16),
    status = body.status || row.status,
    allowed = ["pending", "confirmed", "arrived", "completed", "cancelled", "no_show"];
  if (
    !name ||
    !validDate(date) ||
    !validTime(time) ||
    !Number.isInteger(partySize) ||
    partySize < 1 ||
    partySize > settings.maxPartySize ||
    !allowed.includes(status)
  )
    return reply({ error: "invalid_reservation", message: "اطلاعات رزرو معتبر نیست." }, 400);
  if (["cancelled", "completed", "no_show"].includes(row.status))
    return reply(
      {
        error: "terminal_reservation",
        message: "رزرو بسته‌شده قابل تغییر نیست؛ رزرو تازه ثبت کنید.",
      },
      409,
    );
  if (row.payment_status === "pending" && ["confirmed", "arrived", "completed"].includes(status))
    return reply({ error: "payment_required", message: "بیعانه هنوز پرداخت نشده است." }, 409);
  let moving =
    date !== row.reserved_at.slice(0, 10) ||
    time !== row.reserved_at.slice(11, 16) ||
    partySize !== row.party_size;
  const previousTables = await db
    .prepare("SELECT table_id FROM reservation_tables WHERE reservation_id=?")
    .bind(row.id)
    .all();
  const previousIds = (previousTables.results || []).map((x) => x.table_id);
  const tableIds = Array.isArray(body.tableIds)
    ? [...new Set(body.tableIds.map(String))]
    : previousIds;
  if (!tableIds.length || tableIds.length > 4) return reply({ error: "table_required" }, 400);
  moving =
    moving ||
    tableIds.length !== previousIds.length ||
    tableIds.some((id) => !previousIds.includes(id));
  if (moving && !["cancelled", "completed", "no_show"].includes(status)) {
    const rules = await dayRules(db, branch, date);
    if (bookingTimeError(date, time, row.duration_minutes, rules, true))
      return reply(
        { error: "invalid_datetime", message: "زمان گذشته یا خارج از ساعت کاری مجاز نیست." },
        409,
      );
  }
  const marks = tableIds.map(() => "?").join(","),
    tableResult = await db
      .prepare(
        `SELECT t.id,t.name,t.capacity FROM cafe_tables t JOIN areas a ON a.id=t.area_id WHERE a.branch_id=? AND t.reservable=1 AND t.id IN (${marks})`,
      )
      .bind(branch.id, ...tableIds)
      .all(),
    tables = tableResult.results || [];
  if (moving && !["cancelled", "completed", "no_show"].includes(status)) {
    const blocked = await db
      .prepare(
        `SELECT t.id FROM cafe_tables t JOIN areas a ON a.id=t.area_id WHERE t.id IN (${marks}) AND (NOT ${IN_SERVICE} OR (?!='both' AND a.kind!=?))`,
      )
      .bind(
        ...tableIds,
        ...inServiceBinds(date),
        branch.space_mode || "indoor",
        branch.space_mode || "indoor",
      )
      .all();
    if (blocked.results?.length) return reply({ error: "table_unavailable" }, 409);
  }
  if (tables.length !== tableIds.length || tables.reduce((s, t) => s + t.capacity, 0) < partySize)
    return reply({ error: "invalid_table", message: "میز انتخابی یا ظرفیت آن معتبر نیست." }, 400);
  const now = new Date().toISOString(),
    internalNotes = body.internalNotes ?? row.internal_notes ?? "",
    statements = [
      db.prepare("DELETE FROM reservation_locks WHERE reservation_id=?").bind(row.id),
      db.prepare("DELETE FROM reservation_tables WHERE reservation_id=?").bind(row.id),
      db
        .prepare(
          "UPDATE reservations SET customer_name=?,mobile=?,party_size=?,reserved_at=?,status=?,notes=?,internal_notes=?,updated_at=? WHERE id=?",
        )
        .bind(
          name,
          mobile,
          partySize,
          `${date}T${time}`,
          status,
          String(body.notes ?? row.notes).slice(0, 240),
          String(internalNotes).slice(0, 500),
          now,
          row.id,
        ),
    ];
  if (["cancelled", "completed", "no_show"].includes(status))
    statements.push(
      db
        .prepare(
          "UPDATE sms_messages SET status='cancelled' WHERE reservation_id=? AND kind='reminder' AND status='queued'",
        )
        .bind(row.id),
    );
  else
    statements.push(
      db
        .prepare(
          "UPDATE sms_messages SET scheduled_at=?,mobile=?,customer_name=? WHERE reservation_id=? AND kind='reminder' AND status='queued'",
        )
        .bind(tehranInstant(`${date}T${time}`, settings.smsReminderMinutes), mobile, name, row.id),
    );
  for (const table of tables)
    statements.push(
      db
        .prepare("INSERT INTO reservation_tables (reservation_id,table_id) VALUES (?,?)")
        .bind(row.id, table.id),
    );
  if (!["cancelled", "completed", "no_show"].includes(status)) {
    for (const table of tables)
      for (const lock of lockTimes(date, time))
        statements.push(
          db
            .prepare(
              "INSERT INTO reservation_locks (id,reservation_id,table_id,lock_start) VALUES (?,?,?,?)",
            )
            .bind(`${table.id}:${lock}`, row.id, table.id, lock),
        );
  }
  try {
    await db.batch(statements);
  } catch (error) {
    console.error("reservation_update_conflict", error);
    return reply({ error: "slot_taken", message: "این میز در زمان انتخابی رزرو دیگری دارد." }, 409);
  }
  if (status === "completed" && row.status !== "completed")
    try {
      await awardLoyaltyVisit(db, branch, row, now);
    } catch (error) {
      console.error("loyalty_award_failed", error);
    }
  if (status === "completed" && settings.reviewsEnabled)
    try {
      await inviteReview(db, branch, { ...row, customer_name: name, mobile });
    } catch (error) {
      console.error("review_invite_failed", error);
    }
  return reply({ trackingCode: code, status });
}
export async function createWaitlist(db, branch, body) {
  const name = String(body.customerName || "")
      .trim()
      .slice(0, 70),
    mobile = body.mobile ? normalizeMobile(body.mobile) : "",
    partySize = Number(body.partySize),
    quoted = Math.max(0, Math.min(180, Number(body.quotedMinutes) || 20));
  if (
    !name ||
    !Number.isInteger(partySize) ||
    partySize < 1 ||
    partySize > 30 ||
    (body.mobile && !mobile)
  )
    return reply({ error: "invalid_waitlist", message: "اطلاعات لیست انتظار معتبر نیست." }, 400);
  const now = new Date().toISOString(),
    id = randomId("wait");
  await db
    .prepare(
      "INSERT INTO waitlist_entries (id,branch_id,customer_name,mobile,party_size,quoted_minutes,status,notes,created_at,updated_at) VALUES (?,?,?,?,? ,?,'waiting',?,?,?)",
    )
    .bind(
      id,
      branch.id,
      name,
      mobile,
      partySize,
      quoted,
      String(body.notes || "").slice(0, 240),
      now,
      now,
    )
    .run();
  return reply({ id, status: "waiting" }, 201);
}
export async function updateWaitlist(db, branch, id, body) {
  const allowed = ["waiting", "called", "seated", "cancelled"],
    status = body.status;
  if (!allowed.includes(status)) return reply({ error: "invalid_status" }, 400);
  const result = await db
    .prepare("UPDATE waitlist_entries SET status=?,updated_at=? WHERE id=? AND branch_id=?")
    .bind(status, new Date().toISOString(), id, branch.id)
    .run();
  return result.meta?.changes ? reply({ id, status }) : reply({ error: "waitlist_not_found" }, 404);
}
export async function updateTableStatus(db, branch, itemId, body) {
  const allowed = ["available", "dirty", "inactive"],
    status = body.status;
  if (!allowed.includes(status)) return reply({ error: "invalid_status" }, 400);
  const result = await db
    .prepare(
      "UPDATE cafe_tables SET operational_status=?,updated_at=? WHERE id=? AND id IN (SELECT t.id FROM cafe_tables t JOIN areas a ON a.id=t.area_id WHERE a.branch_id=?)",
    )
    .bind(status, new Date().toISOString(), decodeURIComponent(itemId), branch.id)
    .run();
  return result.meta?.changes
    ? reply({ id: decodeURIComponent(itemId), status })
    : reply({ error: "table_not_found" }, 404);
}
