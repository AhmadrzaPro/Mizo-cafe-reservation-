// The 3D floor's data rules, without three.js: table types, zones, overlaps and the layout the
// server stores (worker/src/map.js keeps the same lists). Pure, so unit tests can import it.

/** @typedef {{ w: number, d: number, terrace: number }} Room */
/**
 * @typedef {object} FloorItem
 * @property {"table" | "decor"} kind
 * @property {string} type
 * @property {number} x
 * @property {number} z
 * @property {number} rot
 * @property {string} [id]
 * @property {string} [name]
 * @property {string[]} [tags]
 * @property {boolean} [reservable]
 * @property {string} [operationalStatus]
 * @property {number} [w] VIP area only
 * @property {number} [d] VIP area only
 */
/** @typedef {{ room: Room, items: FloorItem[] }} FloorLayout */

/** @type {Record<string, { seats: number, label: string, r: number }>} */
export const TYPES = {
  round2: { seats: 2, label: "گرد ۲ نفره", r: 1.35 },
  round4: { seats: 4, label: "گرد ۴ نفره", r: 1.7 },
  square4: { seats: 4, label: "مربع ۴ نفره", r: 1.6 },
  long6: { seats: 6, label: "بلند ۶ نفره", r: 2.0 },
  booth4: { seats: 4, label: "مبل ۴ نفره", r: 1.7 },
  booth6: { seats: 6, label: "مبل ۶ نفره", r: 2.0 },
};
/** @type {Record<string, string>} */
export const DECOR = { bar: "بار", plant: "گلدان", vip: "محدوده VIP" };
export const TAGS = [
  "کنار پنجره",
  "دنج",
  "مناسب جمع",
  "نزدیک بار",
  "مبل راحتی",
  "فضای خصوصی",
  "مناسب تولد",
  "سیگار آزاد",
  "سایبان",
];
/** @type {Record<string, string>} */
export const ZONES = { hall: "سالن اصلی", vip: "VIP", terrace: "تراس" };
export const ROOM_LIMITS = { w: [8, 40], d: [6, 30], terrace: [0, 12] };

/** @param {FloorItem} item */
export const seatsOf = (item) => TYPES[item.type]?.seats || 0;
/** @param {FloorLayout} layout */
export const tablesOf = (layout) => layout.items.filter((item) => item.kind === "table");

/**
 * The zone a table is in, from where it stands: on the terrace, inside a VIP area, or the hall.
 * @param {FloorLayout} layout @param {FloorItem} item
 */
export function zoneOf(layout, item) {
  const { d, terrace } = layout.room;
  if (terrace > 0 && item.z > d / 2) return "terrace";
  for (const v of layout.items)
    if (v.kind === "decor" && v.type === "vip") {
      const turned = Math.round(v.rot / 90) % 2 !== 0,
        sw = turned ? v.d || 6 : v.w || 6,
        sd = turned ? v.w || 6 : v.d || 6;
      if (Math.abs(item.x - v.x) < sw / 2 && Math.abs(item.z - v.z) < sd / 2) return "vip";
    }
  return "hall";
}

/** Whether a table stands too close to another. @param {FloorLayout} layout @param {FloorItem} t */
export function overlaps(layout, t) {
  const r1 = (TYPES[t.type]?.r || 1.5) * 0.85;
  return tablesOf(layout).some(
    (o) => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < r1 + (TYPES[o.type]?.r || 1.5) * 0.85,
  );
}

/** Snaps to a quarter metre. @param {number} v */
export const snap = (v) => Math.round(v * 4) / 4;

/** Keeps an item inside the room and its terrace. @param {FloorLayout} layout @param {FloorItem} it */
export function clampPos(layout, it) {
  const { w, d, terrace } = layout.room,
    m = it.kind === "decor" && it.type === "vip" ? Math.min(it.w || 6, it.d || 6) / 2 : 0.9;
  it.x = Math.max(-w / 2 + m, Math.min(w / 2 - m, it.x));
  it.z = Math.max(-d / 2 + m, Math.min(d / 2 + terrace - m, it.z));
}

/** The next free table label with a prefix, such as T6. @param {FloorLayout} layout */
export function nextName(layout, prefix = "T") {
  const names = new Set(tablesOf(layout).map((t) => t.name));
  let n = 1;
  while (names.has(prefix + n)) n++;
  return prefix + n;
}
/** A new table's stable id; its label is separate and can change. */
export const newTableId = () => `t${Math.random().toString(36).slice(2, 10)}`;

/**
 * Whether a table suits a party: enough seats, not more than three spare, in the chosen zone.
 * @param {FloorLayout} layout @param {FloorItem} t @param {number} party @param {string} zone
 */
export function fits(layout, t, party, zone = "all") {
  const seats = seatsOf(t);
  return seats >= party && seats <= party + 3 && (zone === "all" || zoneOf(layout, t) === zone);
}

/**
 * The layout as the server stores it: plain data, without anything the scene added.
 * @param {FloorLayout} layout
 * @returns {FloorLayout}
 */
export function exportLayout(layout) {
  return {
    room: { ...layout.room },
    items: layout.items.map((it) =>
      it.kind === "table"
        ? {
            kind: "table",
            id: it.id,
            name: it.name,
            type: it.type,
            x: it.x,
            z: it.z,
            rot: it.rot || 0,
            tags: [...(it.tags || [])],
            reservable: it.reservable !== false,
          }
        : {
            kind: "decor",
            type: it.type,
            x: it.x,
            z: it.z,
            rot: it.rot || 0,
            ...(it.type === "vip" ? { w: it.w, d: it.d } : {}),
          },
    ),
  };
}

/* Walking through the café in first person (engine.js "walk" view). Pure, so tests can check it. */

/** Half the width of the front door's opening, in metres; the façade stands at z = d / 2. */
export const DOOR_HALF = 1.3;
/** The walker's body radius, in metres. */
export const WALKER_R = 0.3;

/** The bar's back counter and shelves stand this far behind it, in the bar's own frame. */
export const BACK_BAR = { z: -1.78, half: 2.6, depth: 0.55 };

/** A point in a decor item's own frame, in the room. @param {FloorItem} it */
function toRoom(it, lx, lz) {
  const a = (-(it.rot || 0) * Math.PI) / 180;
  return {
    x: it.x + Math.cos(a) * lx + Math.sin(a) * lz,
    z: it.z - Math.sin(a) * lx + Math.cos(a) * lz,
  };
}

/**
 * Whether a bar has room behind it for its back counter and shelves: they stand only where they
 * stay inside the hall.
 * @param {FloorLayout} layout @param {FloorItem} bar
 */
export function backBarFits(layout, bar) {
  const { w, d } = layout.room,
    back = BACK_BAR.z - BACK_BAR.depth / 2;
  return [-BACK_BAR.half, BACK_BAR.half].every((lx) => {
    const p = toRoom(bar, lx, back);
    return Math.abs(p.x) <= w / 2 - 0.05 && p.z >= -d / 2 + 0.05 && p.z <= d / 2 - 0.05;
  });
}

/**
 * What stands on a terrace besides its tables: a patio heater in each front corner and an olive
 * tree in each back corner, by the café's wall.
 * @param {FloorLayout} layout @returns {{ kind: "heater" | "tree", x: number, z: number }[]}
 */
export function terraceProps(layout) {
  const { w, d, terrace } = layout.room;
  if (terrace < 2) return [];
  return [-1, 1].flatMap((s) => [
    { kind: /** @type {const} */ ("heater"), x: s * (w / 2 - 0.7), z: d / 2 + terrace - 0.7 },
    { kind: /** @type {const} */ ("tree"), x: s * (w / 2 - 0.7), z: d / 2 + 0.9 },
  ]);
}

/**
 * What a walker bumps into downstairs: a circle per table, plant and pot by the door; a row of
 * circles along a bar, turned with it, and behind it the barista and the back counter; the
 * terrace's heaters and trees; and the spiral stair.
 * @param {FloorLayout} layout
 * @returns {{ x: number, z: number, r: number }[]}
 */
export function walkObstacles(layout) {
  const out = groundObstacles(layout),
    stair = stairSpot(layout);
  if (stair) out.push({ x: stair.x, z: stair.z, r: UPSTAIRS.stairR });
  return out;
}

/**
 * What a walker bumps into at a table: its top and each chair, or a booth's benches, as circles
 * in the room; turned with the table. The same shapes engine.js draws.
 * @param {FloorItem} it @returns {{ x: number, z: number, r: number }[]}
 */
export function tableParts(it) {
  const seats = TYPES[it.type]?.seats || 4,
    /** @type {[number, number, number][]} */
    local = [];
  if (it.type.startsWith("round")) {
    const r = seats > 2 ? 0.75 : 0.55;
    local.push([0, 0, r]);
    for (let i = 0; i < seats; i++) {
      const a = (i / seats) * Math.PI * 2 + (seats === 2 ? Math.PI / 2 : Math.PI / 4);
      local.push([Math.cos(a) * (r + 0.45), Math.sin(a) * (r + 0.45), 0.32]);
    }
  } else if (it.type.startsWith("square")) {
    for (const x of [-0.33, 0.33]) for (const z of [-0.33, 0.33]) local.push([x, z, 0.36]);
    for (const [x, z] of [
      [0, -1.05],
      [0, 1.05],
      [-1.05, 0],
      [1.05, 0],
    ])
      local.push([x, z, 0.32]);
  } else if (it.type.startsWith("long")) {
    for (const x of [-1.1, -0.37, 0.37, 1.1]) local.push([x, 0, 0.6]);
    for (const x of [-0.9, 0, 0.9]) local.push([x, -1, 0.32], [x, 1, 0.32]);
  } else {
    // A booth: the bench along one side, the end seats, and the table.
    const len = seats > 4 ? 2.8 : 2,
      off = (len + 0.6) / 2 + 0.1,
      endW = len > 2 ? 2.3 : 1.7;
    for (let z = -(len + 0.6) / 2 + 0.45; z <= (len + 0.6) / 2 - 0.44; z += 0.5)
      local.push([-1.05, z, 0.5]);
    for (let x = -endW / 2 + 0.38; x <= endW / 2 - 0.37; x += 0.45) {
      local.push([x, off, 0.38]);
      if (seats > 4) local.push([x, -off, 0.38]);
    }
    for (let z = -(len - 0.3) / 2 + 0.3; z <= (len - 0.3) / 2 - 0.29; z += 0.45)
      local.push([0.2, z, 0.55]);
  }
  return local.map(([lx, lz, r]) => ({ ...toRoom(it, lx, lz), r }));
}

/** The ground floor's obstacles, before the stair finds its corner among them. @param {FloorLayout} layout */
function groundObstacles(layout) {
  /** @type {{ x: number, z: number, r: number }[]} */
  const out = [];
  for (const it of layout.items) {
    if (it.kind === "table") out.push(...tableParts(it));
    else if (it.type === "plant") out.push({ x: it.x, z: it.z, r: 0.55 });
    else if (it.type === "bar") {
      for (let s = -2.8; s <= 2.81; s += 0.7) out.push({ ...toRoom(it, s, 0.15), r: 0.75 });
      // Behind it, the barista and the back counter.
      out.push({ ...toRoom(it, 0.9, -0.85), r: 0.3 });
      if (backBarFits(layout, it))
        for (let s = -2.4; s <= 2.41; s += 0.6) out.push({ ...toRoom(it, s, BACK_BAR.z), r: 0.35 });
    }
  }
  if (layout.room.terrace > 0)
    for (const s of [-1, 1])
      out.push({ x: s * (DOOR_HALF + 0.75), z: layout.room.d / 2 + 0.75, r: 0.4 });
  for (const p of terraceProps(layout)) out.push({ x: p.x, z: p.z, r: 0.45 });
  return out;
}

/**
 * Where a walker who tried to step to (x, z) ends up: inside the hall and terrace, through the
 * door but not the façade beside it, and outside every obstacle. Upstairs (`level` 1) the room
 * has walls all round.
 * @param {FloorLayout} layout @param {number} x @param {number} z
 * @param {{ x: number, z: number, r: number }[]} [obstacles]
 * @param {0 | 1} [level]
 * @returns {{ x: number, z: number }}
 */
export function walkTo(layout, x, z, obstacles = walkObstacles(layout), level = 0) {
  const { w, d } = layout.room,
    terrace = level ? 0 : layout.room.terrace,
    r = WALKER_R,
    front = d / 2;
  for (let pass = 0; pass < 3; pass++) {
    for (const o of obstacles) {
      const dx = x - o.x,
        dz = z - o.z,
        dist = Math.hypot(dx, dz),
        min = o.r + r;
      if (dist >= min) continue;
      if (dist < 1e-6) {
        z = o.z + min;
        continue;
      }
      x = o.x + (dx / dist) * min;
      z = o.z + (dz / dist) * min;
    }
    x = Math.max(-w / 2 + r + 0.1, Math.min(w / 2 - r - 0.1, x));
    z = Math.max(-d / 2 + r + 0.1, Math.min(front + Math.max(0, terrace - 0.4) - r, z));
    if (level) {
      z = Math.min(front - r - 0.1, z);
      continue;
    }
    // The façade: a wall at the front, open only at the door.
    if (Math.abs(z - front) < r + 0.15 && Math.abs(x) > DOOR_HALF - r) {
      if (Math.abs(x) < DOOR_HALF + 0.2) x = Math.sign(x) * (DOOR_HALF - r);
      else z = z < front ? front - r - 0.15 : front + r + 0.15;
    }
  }
  return { x, z };
}

/* ------------------------------------------------------------ the upper floor */

/**
 * The upper floor, for show: its floor's height above the hall's, its own height, and the radius
 * of the spiral stair that climbs to it.
 */
export const UPSTAIRS = { floor: 3.45, height: 3.3, stairR: 1.05 };

/**
 * The menu board on the left wall: its size and height in metres, and `z`, where along the wall
 * its middle is. A short hall gets a narrower board.
 * @param {Room} room @returns {{ z: number, y: number, w: number, h: number }}
 */
export function menuBoard(room) {
  return { z: Math.min(-room.d / 2 + 2.4, 0), y: 1.95, w: Math.min(3.4, room.d - 1.2), h: 1.8 };
}

/**
 * The windows along the hall's right wall: where their middles are along it (z) and how wide each
 * is. One every five metres or so.
 * @param {Room} room @returns {{ z: number[], w: number }}
 */
export function rightWindows(room) {
  const n = Math.max(1, Math.floor(room.d / 5));
  return { z: Array.from({ length: n }, (_, i) => -room.d / 2 + (i + 0.5) * (room.d / n)), w: 2.4 };
}

/**
 * The café's location board, a map on the right wall between two of its windows: in the widest
 * stretch of wall, the middle one when two are as wide. Null when no stretch is wide enough.
 * @param {Room} room @returns {{ z: number, y: number, w: number, h: number } | null}
 */
export function mapBoard(room) {
  const win = rightWindows(room),
    edges = [-room.d / 2 + 0.3];
  for (const z of win.z) edges.push(z - win.w / 2 - 0.1, z + win.w / 2 + 0.1);
  edges.push(room.d / 2 - 0.3);
  /** @type {{ len: number, mid: number } | null} */
  let best = null;
  for (let i = 0; i < edges.length; i += 2) {
    const len = edges[i + 1] - edges[i],
      mid = (edges[i] + edges[i + 1]) / 2;
    if (
      !best ||
      len > best.len + 0.01 ||
      (len > best.len - 0.01 && Math.abs(mid) < Math.abs(best.mid))
    )
      best = { len, mid };
  }
  const w = Math.min(2.4, (best?.len ?? 0) - 0.4);
  return best && w >= 0.9 ? { z: best.mid, y: 1.9, w, h: w / 1.6 } : null;
}

/**
 * Where the spiral stair stands: a corner, or else a spot along a wall, clear of every table, the
 * bar, a VIP area and the menu and location boards, with room to step on from the hall. `a` is the way out of
 * the stair, into the room, as an angle in the x-z plane (x = cos a, z = sin a); the stair is
 * entered and left from that side, downstairs and up. Null in a hall too small for one.
 * @param {FloorLayout} layout @returns {{ x: number, z: number, a: number } | null}
 */
export function stairSpot(layout) {
  const { w, d } = layout.room,
    R = UPSTAIRS.stairR,
    m = R + 0.25;
  if (w < 7 || d < 6) return null;
  const obs = groundObstacles(layout),
    vips = layout.items.filter((it) => it.type === "vip"),
    menu = menuBoard(layout.room),
    map = mapBoard(layout.room);
  /** @type {[number, number][]} */
  const spots = [
    [-w / 2 + m, -d / 2 + m],
    [w / 2 - m, -d / 2 + m],
  ];
  for (let x = -w / 2 + m + 0.5; x < w / 2 - m; x += 0.5) spots.push([x, -d / 2 + m]);
  for (let z = -d / 2 + m + 0.5; z < d / 2 - 3; z += 0.5)
    spots.push([-w / 2 + m, z], [w / 2 - m, z]);
  for (const [x, z] of spots) {
    const a = Math.atan2(-z, -x),
      ex = x + Math.cos(a) * (R + 0.75),
      ez = z + Math.sin(a) * (R + 0.75);
    // Clear of the menu board, and of the space in front of it where one stands to read it.
    if (x - R < -w / 2 + 2.6 && Math.abs(z - menu.z) < menu.w / 2 + 0.1 + R) continue;
    // And of the location board's, on the right wall.
    if (map && x + R > w / 2 - 2.6 && Math.abs(z - map.z) < map.w / 2 + 0.1 + R) continue;
    if (obs.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + R + 0.15)) continue;
    if (obs.some((o) => Math.hypot(ex - o.x, ez - o.z) < o.r + WALKER_R + 0.1)) continue;
    if (
      vips.some(
        (v) =>
          Math.abs(x - v.x) < (v.w || 4) / 2 + R + 0.1 &&
          Math.abs(z - v.z) < (v.d || 3) / 2 + R + 0.1,
      )
    )
      continue;
    return { x, z, a };
  }
  return null;
}

/**
 * @typedef {{ kind: "table", x: number, z: number, seats: 2 | 4, busy: boolean, rot: number } |
 *   { kind: "lounge" | "shelf" | "plant", x: number, z: number, rot: number }} UpperThing
 */

/**
 * What stands upstairs, the same every time for a layout: café tables on a grid, most taken, a
 * lounge with a sofa by the front windows, a bookcase on a wall and plants in the corners, all
 * clear of the stairwell and its landing.
 * @param {FloorLayout} layout @param {{ x: number, z: number, a: number }} stair
 * @returns {UpperThing[]}
 */
export function upperPlan(layout, stair) {
  const { w, d } = layout.room,
    R = UPSTAIRS.stairR,
    land = {
      x: stair.x + Math.cos(stair.a) * (R + 0.8),
      z: stair.z + Math.sin(stair.a) * (R + 0.8),
    };
  let seed = Math.round(w * 31 + d * 17 + stair.x * 7 + stair.z * 3) >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  /** @type {UpperThing[]} */
  const out = [];
  const free = (x, z, r) =>
    Math.hypot(x - stair.x, z - stair.z) > R + r + 0.5 &&
    Math.hypot(x - land.x, z - land.z) > r + 0.9 &&
    out.every((o) => Math.hypot(x - o.x, z - o.z) > r + reach(o) + 0.5);
  // The bookcase, on the right wall if the stair leaves it free, else on the left.
  for (const s of [1, -1]) {
    const x = s * (w / 2 - 0.3);
    if (free(x, 0, 1.4)) {
      out.push({ kind: "shelf", x, z: 0, rot: s > 0 ? 90 : -90 });
      break;
    }
  }
  // The lounge by the front windows, on the side away from the stair.
  for (const s of [stair.x > 0 ? -1 : 1, stair.x > 0 ? 1 : -1]) {
    const x = s * (w / 2 - 2),
      z = d / 2 - 1.7;
    if (free(x, z, 1.4)) {
      out.push({ kind: "lounge", x, z, rot: 0 });
      break;
    }
  }
  for (let z = -d / 2 + 1.6; z <= d / 2 - 1.4; z += 2.7)
    for (let x = -w / 2 + 1.6; x <= w / 2 - 1.4; x += 2.7) {
      const seats = rand() < 0.45 ? 2 : 4;
      if (!free(x, z, seats === 2 ? 0.9 : 1.15)) continue;
      out.push({ kind: "table", x, z, seats, busy: rand() < 0.75, rot: rand() < 0.5 ? 0 : 45 });
    }
  for (const [x, z] of [
    [-w / 2 + 0.55, -d / 2 + 0.55],
    [w / 2 - 0.55, -d / 2 + 0.55],
    [-w / 2 + 0.55, d / 2 - 0.55],
    [w / 2 - 0.55, d / 2 - 0.55],
  ])
    if (free(x, z, 0.35)) out.push({ kind: "plant", x, z, rot: 0 });
  return out;
}

/**
 * Where the chairs stand round a table upstairs, and how big its top is: upstairs.js draws them
 * here, and a walker bumps into them.
 * @param {Extract<UpperThing, { kind: "table" }>} o
 * @returns {{ top: number, chairs: { x: number, z: number, a: number }[] }}
 */
export function upperSeats(o) {
  const top = o.seats === 2 ? 0.45 : 0.62,
    turn = (-o.rot * Math.PI) / 180,
    chairs = [];
  for (let i = 0; i < o.seats; i++) {
    const a = (i / o.seats) * Math.PI * 2 + (o.seats === 2 ? Math.PI / 2 : Math.PI / 4) + turn;
    chairs.push({ x: o.x + Math.cos(a) * (top + 0.42), z: o.z + Math.sin(a) * (top + 0.42), a });
  }
  return { top, chairs };
}

/** How far a thing upstairs reaches from its centre. @param {UpperThing} o */
function reach(o) {
  if (o.kind === "table") return o.seats === 2 ? 0.9 : 1.15;
  return o.kind === "lounge" ? 1.4 : o.kind === "shelf" ? 0.4 : 0.35;
}

/**
 * What a walker bumps into upstairs: the railing round the stairwell, each table and chair, the
 * lounge's sofa and chairs, plants, and the bookcase as a row of circles along its wall.
 * @param {UpperThing[]} plan @param {{ x: number, z: number }} stair
 */
export function upperObstacles(plan, stair) {
  const out = [{ x: stair.x, z: stair.z, r: UPSTAIRS.stairR + 0.12 }];
  for (const o of plan) {
    if (o.kind === "table") {
      const { top, chairs } = upperSeats(o);
      out.push({ x: o.x, z: o.z, r: top }, ...chairs.map((c) => ({ x: c.x, z: c.z, r: 0.3 })));
      continue;
    }
    if (o.kind === "lounge") {
      // The sofa, a chair either side and the low table, turned with the lounge.
      const turn = (-o.rot * Math.PI) / 180,
        at = (lx, lz, r) => ({
          x: o.x + Math.cos(turn) * lx + Math.sin(turn) * lz,
          z: o.z - Math.sin(turn) * lx + Math.cos(turn) * lz,
          r,
        });
      out.push(at(-0.75, 1, 0.5), at(0, 1, 0.5), at(0.75, 1, 0.5));
      out.push(at(-1.45, -0.15, 0.45), at(1.45, -0.15, 0.45), at(0, 0, 0.5));
      continue;
    }
    if (o.kind !== "shelf") {
      out.push({ x: o.x, z: o.z, r: reach(o) * 0.85 });
      continue;
    }
    for (let s = -1.4; s <= 1.41; s += 0.7) out.push({ x: o.x, z: o.z + s, r: 0.35 });
  }
  return out;
}
