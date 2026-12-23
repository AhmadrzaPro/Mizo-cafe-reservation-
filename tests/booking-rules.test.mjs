// Booking rules from a café's whole day: hours that run past midnight, the staff dashboard around
// midnight, a customer cancelling once their time has come, and overdue deposits giving way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";

const DATE = "2090-03-07",
  NEXT = "2090-03-08";

async function setup() {
  const f = await fixture(),
    cafe = await f.setupCafe(),
    owner = await f.login(cafe);
  f.DB.raw
    .prepare("UPDATE branch_settings SET sms_confirmation_enabled=0,sms_reminder_enabled=0")
    .run();
  let n = 0;
  const book = (o = {}) =>
    f.call(`${cafe.base}/reservations`, {
      method: "POST",
      body: {
        customerName: "مهمان",
        mobile: `0912${1000000 + ++n}`,
        partySize: 2,
        date: DATE,
        time: "12:00",
        tableIds: [cafe.table],
        ...o,
      },
    });
  const hours = async (openTime, closeTime) => {
    const { hours } = (await f.call(`${cafe.base}/schedule`)).data;
    const r = await f.call(`${cafe.base}/schedule`, {
      method: "PUT",
      cookie: owner,
      body: { hours: hours.map((h) => ({ ...h, openTime, closeTime })), closures: [] },
    });
    assert.equal(r.status, 200);
  };
  const slots = async (date = DATE) =>
    (await f.call(`${cafe.base}/availability?date=${date}&party_size=2`)).data.slots;
  return { f, cafe, owner, book, hours, slots };
}

test("a café open past midnight takes bookings until it closes", async () => {
  const { cafe, book, hours, slots } = await setup();
  await hours("16:00", "01:00");
  const list = await slots();
  assert.equal(list[0].time, "16:00");
  // 90 minutes before 01:00 is 23:30, the last start.
  assert.equal(list.at(-1).time, "23:30");
  assert.ok(list.every((s) => s.available));
  assert.equal((await book({ time: "23:30" })).status, 201);
  const late = await book({ time: "23:31", tableIds: [`${cafe.branchId}:t2`] });
  assert.equal(late.status, 409);
  assert.equal(late.data.error, "outside_hours");
  assert.equal((await book({ time: "15:30", tableIds: [`${cafe.branchId}:t2`] })).status, 409);
  // Closing at midnight: the last start is 22:30.
  await hours("16:00", "00:00");
  assert.equal((await slots()).at(-1).time, "22:30");
});

test("the dashboard shows last night's booking on its table after midnight, not in the day's list", async () => {
  const { f, cafe, owner, book, hours } = await setup();
  await hours("16:00", "03:00");
  const late = await book({ time: "23:30" });
  assert.equal(late.status, 201);
  const ops = (await f.call(`${cafe.base}/operations?date=${NEXT}&time=00:30`, { cookie: owner }))
    .data;
  const table = ops.tables.find((t) => t.id === cafe.table);
  assert.equal(table.liveStatus, "occupied");
  assert.equal(table.reservation.trackingCode, late.data.trackingCode);
  assert.equal(ops.reservations.length, 0);
  assert.equal(ops.stats.reservations, 0);
});

test("the staff list of a day includes a booking at 23:59", async () => {
  const { f, cafe, owner, hours } = await setup();
  await hours("16:00", "02:00");
  const r = await f.call(`${cafe.base}/operations/reservations`, {
    method: "POST",
    cookie: owner,
    body: {
      customerName: "دیرهنگام",
      mobile: "",
      partySize: 2,
      date: DATE,
      time: "23:59",
      tableIds: [cafe.table],
    },
  });
  assert.equal(r.status, 201);
  const list = await f.call(`${cafe.base}/reservations?date=${DATE}`, { cookie: owner });
  assert.deepEqual(
    list.data.reservations.map((x) => x.tracking_code),
    [r.data.trackingCode],
  );
});

test("a customer cannot cancel once the booking's time has come", async () => {
  const { f, book } = await setup();
  const r = await book({ mobile: "09125550000" });
  f.DB.raw
    .prepare("UPDATE reservations SET reserved_at='2020-01-01T12:00' WHERE tracking_code=?")
    .run(r.data.trackingCode);
  const cancel = await f.call(`/api/reservations/${r.data.trackingCode}/cancel`, {
    method: "POST",
    body: { mobile: "09125550000" },
  });
  assert.equal(cancel.status, 409);
  assert.equal(cancel.data.error, "reservation_started");
  assert.equal(
    f.DB.raw
      .prepare("SELECT status FROM reservations WHERE tracking_code=?")
      .get(r.data.trackingCode).status,
    "confirmed",
  );
});

test("a booking whose deposit is overdue gives way to a new hold", async () => {
  const { f, cafe, book } = await setup();
  f.DB.raw.prepare("UPDATE branch_settings SET deposit_enabled=1").run();
  const unpaid = await book();
  assert.equal(unpaid.data.payment.status, "pending");
  f.DB.raw
    .prepare(
      "UPDATE reservations SET payment_due_at='2000-01-01T00:00:00.000Z' WHERE tracking_code=?",
    )
    .run(unpaid.data.trackingCode);
  const hold = await f.call(`${cafe.base}/holds`, {
    method: "POST",
    body: { date: DATE, time: "12:00", partySize: 2, tableId: cafe.table },
  });
  assert.equal(hold.status, 201);
});

test("no reminder SMS for a booking already inside its reminder window, or a guest who has arrived", async (t) => {
  // 12:00 in Tehran on a Thursday, inside opening hours.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2089-06-02T08:30:00Z") });
  const { f, cafe, owner, book } = await setup();
  f.DB.raw
    .prepare("UPDATE branch_settings SET sms_confirmation_enabled=1,sms_reminder_enabled=1")
    .run();
  const reminders = () =>
    f.DB.raw
      .prepare(
        "SELECT r.tracking_code AS code,m.status FROM sms_messages m JOIN reservations r ON r.id=m.reservation_id WHERE m.kind='reminder' ORDER BY m.created_at",
      )
      .all()
      .map((x) => ({ ...x }));
  // A walk-in seated now, with a mobile: its reminder time (two hours before) has passed.
  const walkIn = await f.call(`${cafe.base}/operations/reservations`, {
    method: "POST",
    cookie: owner,
    body: {
      customerName: "حضوری",
      mobile: "09125551111",
      partySize: 2,
      date: "2089-06-02",
      time: "12:00",
      tableIds: [`${cafe.branchId}:t3`],
      source: "walk_in",
    },
  });
  assert.equal(walkIn.status, 201);
  assert.equal(walkIn.data.notifications.reminder, "skipped");
  assert.deepEqual(reminders(), []);
  // A booking ahead gets its reminder; once the guest has arrived it is not sent.
  const later = await book({ mobile: "09125552222" });
  assert.equal(later.data.notifications.reminder, "queued");
  await f.setStatus(cafe, owner, later.data.trackingCode, "arrived");
  f.DB.raw
    .prepare(
      "UPDATE sms_messages SET scheduled_at='2000-01-01T00:00:00.000Z' WHERE kind='reminder'",
    )
    .run();
  await f.call(`${cafe.base}/availability?date=${DATE}&party_size=2`);
  assert.deepEqual(reminders(), [{ code: later.data.trackingCode, status: "queued" }]);
});

test("a closure over bookings still to come counts them, and leaves them for staff to call", async () => {
  const { f, cafe, owner, book } = await setup();
  assert.equal((await book()).status, 201);
  assert.equal((await book({ date: NEXT, time: "18:00" })).status, 201);
  const cancelled = await book({ time: "15:00" });
  await f.setStatus(cafe, owner, cancelled.data.trackingCode, "cancelled");
  const { hours } = (await f.call(`${cafe.base}/schedule`)).data;
  const saved = await f.call(`${cafe.base}/schedule`, {
    method: "PUT",
    cookie: owner,
    body: {
      hours,
      closures: [
        { startDate: DATE, endDate: NEXT, reason: "تعمیرات" },
        { startDate: "2090-04-01", endDate: "2090-04-01", reason: "" },
      ],
    },
  });
  assert.equal(saved.status, 200);
  const counts = Object.fromEntries(saved.data.closures.map((c) => [c.startDate, c.bookings]));
  assert.deepEqual(counts, { [DATE]: 2, "2090-04-01": 0 });
  const kept = f.DB.raw
    .prepare("SELECT COUNT(*) AS n FROM reservations WHERE status='confirmed'")
    .get();
  assert.equal(kept.n, 2);
});

test("a guest still seated after their time keeps the table, and staff are told who is next", async (t) => {
  // 11:00 in Tehran on DATE, to book; then 14:10, when the 12:00 guest should have left.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(`${DATE}T07:30:00Z`) });
  const { f, cafe, owner, book } = await setup();
  const first = await book({ time: "12:00" }),
    second = await book({ time: "14:00" });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal((await f.setStatus(cafe, owner, first.data.trackingCode, "arrived")).status, 200);
  t.mock.timers.setTime(Date.parse(`${DATE}T10:40:00Z`));
  const ops = async (time = "") =>
    (
      await f.call(`${cafe.base}/operations?date=${DATE}${time && `&time=${time}`}`, {
        cookie: owner,
      })
    ).data;
  const now = await ops(),
    table = now.tables.find((x) => x.id === cafe.table);
  assert.equal(table.liveStatus, "occupied");
  assert.equal(table.reservation.trackingCode, first.data.trackingCode);
  assert.equal(table.canQuickLock, false);
  assert.equal(now.alerts.length, 1);
  assert.deepEqual(
    { ...now.alerts[0], tables: undefined },
    {
      trackingCode: first.data.trackingCode,
      customerName: "مهمان",
      tables: undefined,
      endedAt: "13:30",
      minutesOver: 40,
      next: { time: "14:00", customerName: "مهمان", minutesUntil: -10 },
    },
  );
  // Later in the day the plan holds: the seated guest is not assumed to stay for ever.
  const later = (await ops("16:00")).tables.find((x) => x.id === cafe.table);
  assert.equal(later.liveStatus, "available");
  // Once staff mark the guest completed, the table belongs to the next booking.
  assert.equal((await f.setStatus(cafe, owner, first.data.trackingCode, "completed")).status, 200);
  const freed = await ops();
  assert.equal(freed.alerts.length, 0);
  assert.equal(
    freed.tables.find((x) => x.id === cafe.table).reservation.trackingCode,
    second.data.trackingCode,
  );
});

test("a guest who has not arrived does not hold a table past their time", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(`${DATE}T07:30:00Z`) });
  const { f, cafe, owner, book } = await setup();
  assert.equal((await book({ time: "12:00" })).status, 201);
  t.mock.timers.setTime(Date.parse(`${DATE}T10:40:00Z`));
  const ops = (await f.call(`${cafe.base}/operations?date=${DATE}`, { cookie: owner })).data;
  assert.equal(ops.alerts.length, 0);
  assert.equal(ops.tables.find((x) => x.id === cafe.table).liveStatus, "available");
});
