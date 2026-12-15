// The 3D floor's rules: zones from where a table stands, overlaps, fitting a party, the layout the
// server stores, and the server's checks on what the editor sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DOOR_HALF,
  UPSTAIRS,
  WALKER_R,
  clampPos,
  exportLayout,
  fits,
  mapBoard,
  menuBoard,
  rightWindows,
  nextName,
  overlaps,
  stairSpot,
  tableParts,
  upperObstacles,
  upperSeats,
  upperPlan,
  walkObstacles,
  walkTo,
  zoneOf,
} from "../web/src/floor3d/model.js";
import { normalizeLayout, starterLayout, TABLE_TYPES } from "../worker/src/map.js";
import { TYPES } from "../web/src/floor3d/model.js";
import { TEST_LOCATION, detailText, mapLinks } from "../web/src/floor3d/place.js";
import { assets, page } from "../dist/server/site-content.js";

const room = { w: 24, d: 16, terrace: 6 };
const table = (id, type, x, z) => ({ kind: "table", id, name: id, type, x, z, rot: 0, tags: [] });

test("a table's zone follows where it stands: terrace, inside a VIP area, or the hall", () => {
  const vip = { kind: "decor", type: "vip", x: -9, z: -3, rot: 0, w: 6, d: 9 },
    layout = {
      room,
      items: [
        vip,
        table("a", "round2", 0, 0),
        table("b", "booth4", -9, -4),
        table("c", "round4", 0, 10),
      ],
    };
  assert.deepEqual(
    layout.items.slice(1).map((t) => zoneOf(layout, t)),
    ["hall", "vip", "terrace"],
  );
  // Turned a quarter, the VIP area's width and depth swap.
  const edge = table("d", "round2", -13, -3);
  assert.equal(zoneOf(layout, edge), "hall");
  vip.rot = 90;
  assert.equal(zoneOf(layout, edge), "vip");
});

test("tables too close overlap; a party fits tables with enough seats and at most three spare", () => {
  const a = table("a", "round2", 0, 0),
    layout = { room, items: [a, table("b", "round2", 1.5, 0)] };
  assert.equal(overlaps(layout, a), true);
  layout.items[1].x = 5;
  assert.equal(overlaps(layout, a), false);
  assert.equal(fits(layout, table("s", "square4", 0, 0), 2), true);
  assert.equal(fits(layout, table("s", "square4", 0, 0), 5), false, "too small");
  assert.equal(fits(layout, table("l", "long6", 0, 0), 2), false, "too big");
  assert.equal(fits(layout, a, 2, "terrace"), false, "another zone");
});

test("positions stay inside the room and terrace; new tables get the next free label", () => {
  const layout = { room, items: [table("T1", "round2", 0, 0)] },
    far = table("x", "round2", 99, -99);
  clampPos(layout, far);
  assert.deepEqual([far.x, far.z], [12 - 0.9, -8 + 0.9]);
  assert.equal(nextName(layout), "T2");
  const out = exportLayout({
    room,
    items: [{ ...table("T1", "round2", 1, 2), group: {}, mats: [] }],
  });
  assert.deepEqual(Object.keys(out.items[0]).sort(), [
    "id",
    "kind",
    "name",
    "reservable",
    "rot",
    "tags",
    "type",
    "x",
    "z",
  ]);
});

test("the server keeps the editor's types, cleans what it sends and refuses twin labels", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.seats])),
    TABLE_TYPES,
  );
  const ok = normalizeLayout({
    room: { w: 100, d: 2, terrace: -3 },
    items: [
      { ...table("t1", "nonsense", 500, 0), tags: ["دنج", "made up"] },
      { kind: "decor", type: "vip", x: 0, z: 0, w: 99 },
      { kind: "decor", type: "rocket", x: 0, z: 0 },
    ],
  });
  assert.ok("layout" in ok);
  const { layout } = /** @type {any} */ (ok);
  assert.deepEqual(layout.room, { w: 40, d: 6, terrace: 0 });
  assert.equal(layout.tables[0].type, "square4");
  assert.equal(layout.tables[0].x, 19, "inside the room, on the quarter-metre grid");
  assert.deepEqual(layout.tables[0].tags, ["دنج"]);
  assert.equal(layout.decor.length, 1);
  assert.equal(layout.decor[0].w, 14);
  const twins = normalizeLayout({
    room,
    items: [table("a", "round2", 0, 0), { ...table("b", "round2", 5, 0), name: "a" }],
  });
  assert.equal(/** @type {any} */ (twins).error, "duplicate_table_name");
  assert.equal(starterLayout.tables.length, 5);
});

test("three.js is only in the floor bundle, which the page loads by itself only on a café", () => {
  assert.doesNotMatch(assets["/app.js"].body, /WebGLRenderer/);
  assert.match(assets["/floor3d.js"].body, /WebGLRenderer/);
  assert.match(page, /<meta name="floor3d-src" content="\/floor3d\.js\?v=[0-9a-f]{12}">/);
  assert.doesNotMatch(page, /<script[^>]+floor3d/);
});

test("a walker stays in the hall and terrace, goes out only by the door, and walks round tables", () => {
  const layout = { room, items: [table("a", "round4", 0, 0)] },
    front = room.d / 2;
  // Walls: the room's sides and back, and the terrace's far edge.
  assert.deepEqual(walkTo(layout, 99, -99), { x: 12 - WALKER_R - 0.1, z: -8 + WALKER_R + 0.1 });
  assert.ok(walkTo(layout, 0, 99).z <= front + room.terrace - 0.4 - WALKER_R + 1e-9);
  // The façade blocks the way out beside the door, not through it.
  assert.ok(walkTo(layout, 6, front - 0.1).z < front - WALKER_R, "kept in from the façade");
  assert.ok(walkTo(layout, 6, front + 0.1).z > front + WALKER_R, "kept out on the terrace");
  assert.equal(walkTo(layout, 0, front).z, front, "the door is open");
  assert.ok(Math.abs(walkTo(layout, DOOR_HALF + 0.1, front).x) <= DOOR_HALF - WALKER_R + 1e-9);
  // A table is walked round, never through.
  const p = walkTo(layout, 0.2, 0.1),
    r = walkObstacles(layout)[0].r;
  assert.ok(Math.hypot(p.x, p.z) >= r + WALKER_R - 1e-9);
  // Without a terrace, the door leads nowhere: the walker stays inside.
  const closed = { room: { ...room, terrace: 0 }, items: [] };
  assert.ok(walkTo(closed, 0, 99).z <= front - WALKER_R);
});

test("a bar blocks its whole length, turned with it", () => {
  const bar = { kind: "decor", type: "bar", x: 0, z: 0, rot: 0 },
    layout = { room, items: [bar] };
  assert.ok(Math.abs(walkTo(layout, 2.5, 0).z) > 0.5, "along the bar's length");
  bar.rot = 90;
  assert.ok(Math.abs(walkTo(layout, 0, 2.5).x) > 0.5, "turned a quarter");
  assert.equal(walkTo(layout, 2.5, 0).z, 0, "free beside a turned bar");
});

test("the spiral stair finds a free corner of the hall, with room to step on", () => {
  const items = [
    table("a", "round4", -9.5, -5.5),
    table("b", "long6", 0, -5),
    table("c", "round2", 9, -5.5),
    { kind: "decor", type: "bar", x: 3, z: 2, rot: 0 },
  ];
  const layout = { room, items },
    st = stairSpot(layout);
  assert.ok(st, "a hall this size has one");
  const R = UPSTAIRS.stairR;
  assert.ok(Math.abs(st.x) <= room.w / 2 - R && Math.abs(st.z) <= room.d / 2 - R, "inside");
  // Clear of every table and the bar, and the spot in front of it free to stand on.
  const others = walkObstacles(layout).slice(0, -1),
    land = { x: st.x + Math.cos(st.a) * (R + 0.75), z: st.z + Math.sin(st.a) * (R + 0.75) };
  for (const o of others) {
    assert.ok(Math.hypot(st.x - o.x, st.z - o.z) >= o.r + R, "clear of what stands there");
    assert.ok(Math.hypot(land.x - o.x, land.z - o.z) >= o.r + WALKER_R, "a free landing");
  }
  // It is walked round downstairs like anything else, and the same layout gives the same spot.
  assert.deepEqual(walkObstacles(layout).at(-1), { x: st.x, z: st.z, r: R });
  assert.deepEqual(stairSpot(layout), st);
  // A hall too small, or one with no free spot, has no upper floor.
  assert.equal(stairSpot({ room: { w: 6, d: 5, terrace: 0 }, items: [] }), null);
  const full = [];
  for (let x = -11; x <= 11; x += 2.2)
    for (let z = -7; z <= 5; z += 2.2) full.push(table(`${x},${z}`, "round2", x, z));
  assert.equal(stairSpot({ room, items: full }), null);
});

test("the menu board hangs on the left wall, and the stair leaves room to stand and read it", () => {
  for (const d of [6, 11, 30]) {
    const b = menuBoard({ w: 16, d, terrace: 0 });
    assert.ok(
      b.z - b.w / 2 >= -d / 2 + 0.5 && b.z + b.w / 2 <= d / 2 - 0.5,
      `inside a ${d} m hall`,
    );
    assert.ok(b.y - b.h / 2 > 0.9 && b.y + b.h / 2 < 3, "above the tables, below the ceiling");
  }
  // With the hall otherwise empty, the stair would like the corner by the board: it goes elsewhere.
  const layout = { room: { w: 16, d: 11, terrace: 0 }, items: [] },
    b = menuBoard(layout.room),
    st = /** @type {NonNullable<ReturnType<typeof stairSpot>>} */ (stairSpot(layout)),
    R = UPSTAIRS.stairR;
  assert.ok(
    st.x - R >= -8 + 2.6 || Math.abs(st.z - b.z) >= b.w / 2 + R,
    "clear of the board and the space in front of it",
  );
});

test("the location board hangs between the right wall's windows, and the stair leaves it room", () => {
  for (const d of [6, 8, 10, 11, 16, 20, 30]) {
    const room = { w: 16, d, terrace: 0 },
      b = mapBoard(room),
      win = rightWindows(room);
    assert.ok(b, `a board in a ${d} m hall`);
    assert.ok(
      b.z - b.w / 2 >= -d / 2 + 0.2 && b.z + b.w / 2 <= d / 2 - 0.2,
      `inside a ${d} m hall`,
    );
    for (const z of win.z)
      assert.ok(Math.abs(b.z - z) >= b.w / 2 + win.w / 2, `clear of the window at ${z}`);
    assert.ok(b.y - b.h / 2 > 0.9 && b.y + b.h / 2 < 3, "above the tables, below the ceiling");
  }
  assert.equal(mapBoard({ w: 16, d: 4, terrace: 0 }), null, "no room in a tiny hall");
  for (const items of [[], [table("a", "round4", -6, -3.5)]]) {
    const layout = { room: { w: 16, d: 11, terrace: 0 }, items },
      b = /** @type {NonNullable<ReturnType<typeof mapBoard>>} */ (mapBoard(layout.room)),
      st = /** @type {NonNullable<ReturnType<typeof stairSpot>>} */ (stairSpot(layout)),
      R = UPSTAIRS.stairR;
    assert.ok(
      st.x + R <= 8 - 2.6 || Math.abs(st.z - b.z) >= b.w / 2 + R,
      "clear of the board and the space in front of it",
    );
  }
});

test("the test location reads Daneshjoo Boulevard, Gonbad-e Kavus, and map links search for it", () => {
  assert.equal(TEST_LOCATION.address, "گنبد کاووس، بلوار دانشجو");
  assert.equal(detailText(TEST_LOCATION), "گنبد کاووس، بلوار دانشجو", "no town-only coordinates");
  const links = mapLinks(TEST_LOCATION);
  assert.ok(links.google.endsWith(encodeURIComponent("گنبد کاووس، بلوار دانشجو")));
  assert.ok(links.osm.includes("search?query="));
  const exact = { lat: 37.25, lng: 55.17, place: "گنبد کاووس" };
  assert.match(mapLinks(exact).google, /query=37\.25,55\.17$/);
  assert.match(detailText(exact), /۳۷٫۲۵/);
});

test("upstairs, everything stands clear of the stairwell, its landing and each other", () => {
  for (const layout of [
    { room, items: [] },
    { room: { w: 16, d: 11, terrace: 0 }, items: [table("a", "round4", -6, -3.5)] },
  ]) {
    const st = /** @type {NonNullable<ReturnType<typeof stairSpot>>} */ (stairSpot(layout)),
      plan = upperPlan(layout, st),
      { w, d } = layout.room;
    assert.ok(
      plan.some((o) => o.kind === "table" && o.busy),
      "a busy upper floor",
    );
    assert.deepEqual(upperPlan(layout, st), plan, "the same every time");
    for (const o of plan) {
      assert.ok(Math.abs(o.x) < w / 2 && Math.abs(o.z) < d / 2, `${o.kind} inside`);
      assert.ok(
        Math.hypot(o.x - st.x, o.z - st.z) > UPSTAIRS.stairR + 1,
        `${o.kind} off the stair`,
      );
    }
    // The railing round the stairwell is walked round, and the front is a wall up here.
    const obs = upperObstacles(plan, st),
      at = walkTo(layout, st.x, st.z + 0.01, obs, 1);
    assert.ok(
      Math.hypot(at.x - st.x, at.z - st.z) >= UPSTAIRS.stairR + WALKER_R,
      "not into the well",
    );
    assert.ok(walkTo(layout, 0, 99, obs, 1).z <= d / 2 - WALKER_R, "no door upstairs");
  }
});

test("a walker bumps into each chair and table top, and passes between the chairs", () => {
  const t = table("a", "round4", 0, 0),
    layout = { room, items: [t] },
    chair = tableParts(t)[1];
  // Into a chair: stopped at its edge.
  const p = walkTo(layout, chair.x, chair.z);
  assert.ok(Math.hypot(p.x - chair.x, p.z - chair.z) >= chair.r + WALKER_R - 1e-9, "not into it");
  // Between two chairs, clear of the top, there is room to stand.
  assert.deepEqual(walkTo(layout, 1.45, 0), { x: 1.45, z: 0 });
  // Turned with the table: a long table's chairs stand along its turned sides.
  const long = { ...table("b", "long6", 0, 0), rot: 90 },
    parts = tableParts(long);
  assert.ok(
    parts.some((c) => Math.abs(c.x) > 0.9 && Math.abs(c.z) < 0.1),
    "a chair turned too",
  );
  for (const type of Object.keys(TYPES))
    for (const c of tableParts(table("c", type, 2, -1)))
      assert.ok(Math.hypot(c.x - 2, c.z + 1) < TYPES[type].r + 0.2, `${type} within its reach`);
});

test("upstairs, the chairs round each table are walked round too", () => {
  const layout = { room, items: [] },
    st = /** @type {NonNullable<ReturnType<typeof stairSpot>>} */ (stairSpot(layout)),
    plan = upperPlan(layout, st),
    obs = upperObstacles(plan, st),
    t = /** @type {any} */ (plan.find((o) => o.kind === "table")),
    c = upperSeats(t).chairs[0],
    p = walkTo(layout, c.x, c.z, obs, 1);
  assert.ok(Math.hypot(p.x - c.x, p.z - c.z) >= 0.3 + WALKER_R - 1e-9);
});
