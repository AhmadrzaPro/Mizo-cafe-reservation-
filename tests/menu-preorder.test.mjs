// A branch's menu and pre-ordering from it with a booking: staff with menu rights replace the
// menu, customers see what is available and add it to a booking, priced on the server; a line
// keeps its price when the menu changes; staff, the barista included, see what to prepare.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";

const MENU = [
  { category: "coffee", name: "اسپرسو", nameEn: "Espresso", priceRials: 900000 },
  { category: "coffee", name: "لاته", nameEn: "Latte", priceRials: 1400000 },
  { category: "dessert", name: "چیزکیک", priceRials: 1800000 },
  { category: "cold", name: "لیموناد", priceRials: 1100000, available: false },
];

async function cafeWithMenu(f) {
  const cafe = await f.setupCafe(),
    owner = await f.login(cafe),
    saved = await f.call(`${cafe.base}/menu`, {
      method: "PUT",
      cookie: owner,
      body: { items: MENU },
    });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  return { cafe, owner, items: saved.data.items };
}
let day = 0;
const bookWith = (f, cafe, items, extra = {}) =>
  f.call(`${cafe.base}/reservations`, {
    method: "POST",
    body: {
      customerName: "سارا",
      mobile: "09121234567",
      partySize: 2,
      date: `2091-03-${String(++day).padStart(2, "0")}`,
      time: "12:00",
      tableIds: [cafe.table],
      items,
      ...extra,
    },
  });

test("staff save the menu in its sections; customers see only what is available", async () => {
  const f = await fixture(),
    { cafe, owner, items } = await cafeWithMenu(f);
  // Sections come in their fixed order, whatever order they were sent in.
  assert.deepEqual(
    items.map((i) => i.name),
    ["اسپرسو", "لاته", "لیموناد", "چیزکیک"],
  );
  const pub = await f.call(`${cafe.base}/menu`);
  assert.equal(pub.status, 200);
  assert.equal(pub.data.preorderEnabled, true);
  assert.deepEqual(
    pub.data.items.map((i) => i.name),
    ["اسپرسو", "لاته", "چیزکیک"],
  );
  assert.equal(pub.data.categories[0].id, "coffee");
  assert.equal((await f.call(`${cafe.base}/menu/all`, { cookie: owner })).data.items.length, 4);
  // Editing keeps the ids of items already on the menu and drops those left out.
  const [espresso, latte] = items,
    edited = await f.call(`${cafe.base}/menu`, {
      method: "PUT",
      cookie: owner,
      body: { items: [{ ...latte, priceRials: 1500000 }, espresso] },
    });
  assert.deepEqual(
    edited.data.items.map((i) => [i.id, i.priceRials]),
    [
      [latte.id, 1500000],
      [espresso.id, 900000],
    ],
  );
});

test("only staff with menu rights edit it, and the menu is checked", async () => {
  const f = await fixture(),
    { cafe, owner } = await cafeWithMenu(f),
    reception = await f.staffSession(cafe, owner, "reception", "09125550001"),
    barista = await f.staffSession(cafe, owner, "barista", "09125550002"),
    manager = await f.staffSession(cafe, owner, "branch_manager", "09125550003");
  for (const cookie of [undefined, reception, barista])
    assert.equal(
      (await f.call(`${cafe.base}/menu`, { method: "PUT", cookie, body: { items: [] } })).status,
      403,
    );
  assert.equal((await f.call(`${cafe.base}/menu/all`, { cookie: barista })).status, 403);
  const put = (items) =>
    f.call(`${cafe.base}/menu`, { method: "PUT", cookie: manager, body: { items } });
  assert.equal((await put([{ category: "coffee", name: "دمی", priceRials: 1000000 }])).status, 200);
  assert.equal(
    (await put([{ category: "tea", name: "چای", priceRials: 1 }])).data.error,
    "invalid_category",
  );
  assert.equal(
    (await put([{ category: "coffee", name: " ", priceRials: 1 }])).data.error,
    "menu_name_required",
  );
  assert.equal(
    (await put([{ category: "coffee", name: "x", priceRials: -1 }])).data.error,
    "invalid_price",
  );
  assert.equal(
    (await put([{ category: "coffee", name: "x", priceRials: 1.5 }])).data.error,
    "invalid_price",
  );
  assert.equal(
    (await f.call(`${cafe.base}/menu`, { method: "PUT", cookie: manager, body: {} })).status,
    400,
  );
  // An id from another branch's menu is not taken over: the item is new here.
  const other = await f.setupCafe("کافه دیگر", "09127770000"),
    otherOwner = await f.login(other, "09127770000"),
    theirs = (
      await f.call(`${other.base}/menu`, {
        method: "PUT",
        cookie: otherOwner,
        body: { items: [{ category: "coffee", name: "مال آن‌ها", priceRials: 5 }] },
      })
    ).data.items[0];
  const mine = (await put([{ ...theirs, name: "مال ما" }])).data.items[0];
  assert.notEqual(mine.id, theirs.id);
  assert.equal((await f.call(`${other.base}/menu`)).data.items[0].name, "مال آن‌ها");
});

test("a booking takes a pre-order priced from the menu; the line keeps its price", async () => {
  const f = await fixture(),
    { cafe, owner, items } = await cafeWithMenu(f),
    [espresso, latte, , cake] = items;
  const booked = await bookWith(f, cafe, [
    { id: latte.id, quantity: 2 },
    { id: cake.id, quantity: 1 },
    { id: latte.id, quantity: 1 },
  ]);
  assert.equal(booked.status, 201, JSON.stringify(booked.data));
  assert.deepEqual(booked.data.preorder, {
    items: [
      { name: "لاته", priceRials: 1400000, quantity: 3 },
      { name: "چیزکیک", priceRials: 1800000, quantity: 1 },
    ],
    totalRials: 6000000,
  });
  // The menu changes; the booking keeps what was ordered, at its price.
  await f.call(`${cafe.base}/menu`, {
    method: "PUT",
    cookie: owner,
    body: { items: [{ ...espresso, priceRials: 1 }] },
  });
  const tracked = await f.call(`/api/reservations/${booked.data.trackingCode}`, {
    method: "POST",
    body: { mobile: "09121234567" },
  });
  assert.equal(tracked.data.preorder.totalRials, 6000000);
  assert.equal(tracked.data.preorder.items[0].name, "لاته");
  // A booking without a pre-order has none.
  const plain = await bookWith(f, cafe, undefined);
  assert.equal(plain.status, 201);
  assert.equal(plain.data.preorder, null);
});

test("a pre-order of unknown, unavailable or too many items is refused and books nothing", async () => {
  const f = await fixture(),
    { cafe, items } = await cafeWithMenu(f),
    [espresso, , lemonade] = items;
  const count = () => Number(f.DB.raw.prepare("SELECT COUNT(*) AS n FROM reservations").get().n);
  const before = count();
  assert.equal(
    (await bookWith(f, cafe, [{ id: lemonade.id, quantity: 1 }])).data.error,
    "menu_item_unavailable",
  );
  assert.equal(
    (await bookWith(f, cafe, [{ id: "menu-nope", quantity: 1 }])).data.error,
    "menu_item_unavailable",
  );
  assert.equal(
    (await bookWith(f, cafe, [{ id: espresso.id, quantity: 0 }])).data.error,
    "invalid_preorder",
  );
  assert.equal(
    (await bookWith(f, cafe, [{ id: espresso.id, quantity: 21 }])).data.error,
    "invalid_preorder",
  );
  // The same item twice is added up, and refused past the limit rather than cut down to it.
  assert.equal(
    (
      await bookWith(f, cafe, [
        { id: espresso.id, quantity: 15 },
        { id: espresso.id, quantity: 6 },
      ])
    ).data.error,
    "invalid_preorder",
  );
  assert.equal((await bookWith(f, cafe, { id: espresso.id })).status, 400);
  assert.equal(count(), before);
  assert.equal(Number(f.DB.raw.prepare("SELECT COUNT(*) AS n FROM reservation_items").get().n), 0);
});

test("a branch can switch pre-ordering off", async () => {
  const f = await fixture(),
    { cafe, owner, items } = await cafeWithMenu(f),
    settings = (await f.call(`${cafe.base}/settings`)).data;
  const saved = await f.call(`${cafe.base}/settings`, {
    method: "PUT",
    cookie: owner,
    body: { ...settings, preorderEnabled: false },
  });
  assert.equal(saved.data.preorderEnabled, false);
  assert.equal((await f.call(`${cafe.base}/menu`)).data.preorderEnabled, false);
  assert.equal(
    (await bookWith(f, cafe, [{ id: items[0].id, quantity: 1 }])).data.error,
    "preorder_disabled",
  );
  // Booking without one still works.
  assert.equal((await bookWith(f, cafe, [])).status, 201);
});

test("the dashboard lists the day's pre-orders; the barista sees them without who booked", async () => {
  const f = await fixture(),
    { cafe, owner, items } = await cafeWithMenu(f),
    barista = await f.staffSession(cafe, owner, "barista", "09125550009"),
    booked = await bookWith(f, cafe, [{ id: items[0].id, quantity: 2 }]),
    date = `2091-03-${String(day).padStart(2, "0")}`;
  assert.equal(booked.status, 201);
  const ops = (cookie) =>
    f.call(`${cafe.base}/operations?date=${date}&time=10:00`, { cookie }).then((r) => r.data);
  const mine = await ops(owner);
  assert.equal(mine.reservations[0].preorder.totalRials, 1800000);
  assert.deepEqual(mine.preorders, [
    {
      time: "12:00",
      tables: mine.reservations[0].tables,
      partySize: 2,
      status: "confirmed",
      customerName: "سارا",
      trackingCode: booked.data.trackingCode,
      items: [{ name: "اسپرسو", priceRials: 900000, quantity: 2 }],
      totalRials: 1800000,
    },
  ]);
  const theirs = await ops(barista);
  assert.equal(theirs.reservations.length, 0);
  assert.equal(theirs.preorders.length, 1);
  assert.equal(theirs.preorders[0].customerName, "");
  assert.equal(theirs.preorders[0].trackingCode, "");
  assert.equal(theirs.preorders[0].items[0].quantity, 2);
  // A cancelled booking's pre-order is no longer to be made.
  await f.setStatus(cafe, owner, booked.data.trackingCode, "cancelled");
  assert.equal((await ops(owner)).preorders.length, 0);
});
