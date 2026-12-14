// Realistic surfaces for the café: wood, parquet, plaster, fabric, marble, brick, stone and
// asphalt, drawn in code (no image downloads) as a colour map plus a bump-and-roughness map.
// Each map tiles seamlessly and is neutral in hue: the material's colour gives the tint, so one
// fabric serves every seat. Maps are drawn a few milliseconds at a time, so the entrance never
// stutters, and materials get their maps as each one is ready.
import * as THREE from "three";

/** @typedef {"parquet" | "wood" | "plaster" | "fabric" | "marble" | "brick" | "stone" | "asphalt"} Kind */
/** Map size in pixels, and how many metres one map covers. @type {Record<Kind, { px: number, m: number }>} */
const SPEC = {
  parquet: { px: 1024, m: 3.2 },
  wood: { px: 512, m: 1.2 },
  plaster: { px: 512, m: 3 },
  fabric: { px: 512, m: 0.4 },
  marble: { px: 512, m: 2.2 },
  brick: { px: 512, m: 2.4 },
  stone: { px: 512, m: 2.4 },
  asphalt: { px: 512, m: 4 },
};
/** The order maps are drawn in: the façade and pavement the entrance opens on, then the hall. @type {Kind[]} */
const ORDER = ["brick", "stone", "parquet", "plaster", "wood", "fabric", "marble", "asphalt"];

/* ------------------------------------------------------------------ tileable noise */

/** A hash of two integers to [0, 1). */
const hash2 = (/** @type {number} */ i, /** @type {number} */ j) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Value noise that repeats every `pu` × `pv` lattice cells, so the maps tile. @param {number} seed */
function makeNoise(seed) {
  /** @param {number} x @param {number} y @param {number} pu @param {number} pv */
  return (x, y, pu, pv) => {
    const xi = Math.floor(x),
      yi = Math.floor(y),
      xf = x - xi,
      yf = y - yi,
      u = xf * xf * (3 - 2 * xf),
      v = yf * yf * (3 - 2 * yf),
      x0 = ((xi % pu) + pu) % pu,
      y0 = ((yi % pv) + pv) % pv,
      x1 = (x0 + 1) % pu,
      y1 = (y0 + 1) % pv,
      a = hash2(x0 + seed, y0),
      b = hash2(x1 + seed, y0),
      c = hash2(x0 + seed, y1),
      d = hash2(x1 + seed, y1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
/** Fractal noise in [0, 1): `cells` lattice cells across the map, doubling for each octave. */
function fbm(noise, u, v, cellsU, cellsV, octaves) {
  let s = 0,
    amp = 0.5,
    norm = 0,
    fu = cellsU,
    fv = cellsV;
  for (let o = 0; o < octaves; o++) {
    s += amp * noise(u * fu, v * fv, fu, fv);
    norm += amp;
    amp *= 0.5;
    fu *= 2;
    fv *= 2;
  }
  return s / norm;
}
const clamp = (/** @type {number} */ x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/* ------------------------------------------------------------------ the surfaces */

/**
 * One pixel of a surface: `out` gets r, g, b (0–1, sRGB), bump height (0–1) and roughness (0–1).
 * @typedef {(u: number, v: number, out: Float32Array) => void} Painter
 */

/** @param {Kind} kind @returns {Painter} */
function painter(kind) {
  const n = makeNoise(kind.length * 7919 + 13);
  if (kind === "parquet") {
    // Oak planks 20 cm wide and 80 cm long, staggered, each a little different in tone.
    const rows = 16,
      perRow = 4;
    return (u, v, o) => {
      const row = Math.floor(v * rows),
        shift = hash2(row, 7),
        pu = (u + shift) % 1,
        col = Math.floor(pu * perRow),
        id = hash2(row, col + 11),
        lu = pu * perRow - col,
        lv = v * rows - row,
        edge = Math.min(lu * 4, (1 - lu) * 4, lv, 1 - lv),
        gap = 0.55 + 0.45 * smooth(0, 0.02, edge),
        grain = fbm(n, u + id * 3.1, v, 6, 96, 3),
        rings = 0.5 + 0.5 * Math.sin((lv * 9 + grain * 7 + id * 20) * Math.PI),
        tone = 0.84 + id * 0.1 + (grain - 0.5) * 0.16 - rings * 0.05,
        warm = (id - 0.5) * 0.04;
      o[0] = clamp(tone * gap + warm);
      o[1] = clamp((tone - 0.02) * gap);
      o[2] = clamp((tone - 0.05) * gap - warm);
      o[3] = 0.55 + (grain - 0.5) * 0.25 - (1 - gap) * 1.1;
      o[4] = 0.45 + id * 0.2 + (1 - gap) * 0.6;
    };
  }
  if (kind === "wood") {
    // Straight grain along u with a few darker figure lines.
    return (u, v, o) => {
      const g = fbm(n, u, v, 4, 40, 4),
        figure = Math.pow(0.5 + 0.5 * Math.sin((v * 22 + g * 9) * Math.PI), 6),
        tone = 0.86 + (g - 0.5) * 0.22 - figure * 0.14;
      o[0] = clamp(tone + 0.02);
      o[1] = clamp(tone);
      o[2] = clamp(tone - 0.04);
      o[3] = 0.5 + (g - 0.5) * 0.5 - figure * 0.2;
      o[4] = 0.45 + figure * 0.2 + (g - 0.5) * 0.15;
    };
  }
  if (kind === "plaster") {
    // Lime plaster: soft clouds of tone and a fine trowelled grain.
    return (u, v, o) => {
      const low = fbm(n, u, v, 3, 3, 3),
        fine = fbm(n, u + 0.37, v + 0.71, 48, 48, 3),
        tone = 0.93 + (low - 0.5) * 0.05 + (fine - 0.5) * 0.03;
      o[0] = o[1] = clamp(tone);
      o[2] = clamp(tone - 0.01);
      o[3] = 0.5 + (fine - 0.5) * 0.35 + (low - 0.5) * 0.3;
      o[4] = 0.85 + (fine - 0.5) * 0.1;
    };
  }
  if (kind === "fabric") {
    // A woven upholstery: threads both ways and a slight slub.
    const threads = 96;
    return (u, v, o) => {
      const wu = 0.5 + 0.5 * Math.sin(u * threads * 2 * Math.PI),
        wv = 0.5 + 0.5 * Math.sin(v * threads * 2 * Math.PI),
        over = (Math.floor(u * threads) + Math.floor(v * threads)) % 2 ? wu : wv,
        slub = fbm(n, u, v, 8, 64, 3),
        tone = 0.88 + over * 0.05 + (slub - 0.5) * 0.1;
      o[0] = o[1] = o[2] = clamp(tone);
      o[3] = over * 0.7 + slub * 0.3;
      o[4] = 0.92;
    };
  }
  if (kind === "marble") {
    // White marble with grey veins.
    return (u, v, o) => {
      const w = fbm(n, u, v, 4, 4, 5),
        vein = Math.pow(1 - Math.abs(Math.sin((u * 3 + v * 2 + w * 5) * Math.PI)), 14),
        fine = Math.pow(1 - Math.abs(Math.sin((u * 7 - v * 5 + w * 9) * Math.PI)), 30),
        tone = 0.97 - vein * 0.32 - fine * 0.15 - (w - 0.5) * 0.04;
      o[0] = clamp(tone);
      o[1] = clamp(tone);
      o[2] = clamp(tone + 0.01);
      o[3] = 0.5;
      o[4] = 0.18 + vein * 0.15;
    };
  }
  if (kind === "brick") {
    // Bricks 21.5 × 6.5 cm in running bond, with recessed mortar.
    const rows = 32,
      perRow = 11;
    return (u, v, o) => {
      const row = Math.floor(v * rows),
        pu = (u + (row % 2) * (0.5 / perRow)) % 1,
        col = Math.floor(pu * perRow),
        lu = pu * perRow - col,
        lv = v * rows - row,
        id = hash2(row, col),
        mortar = 1 - smooth(0.04, 0.1, Math.min(lu * 3.3, (1 - lu) * 3.3, lv, 1 - lv)),
        speck = fbm(n, u, v, 64, 64, 2),
        tone = 0.72 + id * 0.2 + (speck - 0.5) * 0.14,
        burnt = id > 0.86 ? 0.75 : 1;
      o[0] = clamp(tone * burnt * (1 - mortar) + mortar * 0.98);
      o[1] = clamp((tone - 0.03) * burnt * (1 - mortar) + mortar * 0.95);
      o[2] = clamp((tone - 0.06) * burnt * (1 - mortar) + mortar * 0.9);
      o[3] = 0.7 + (speck - 0.5) * 0.3 - mortar * 0.6;
      o[4] = 0.9;
    };
  }
  if (kind === "stone") {
    // Square stone pavers 60 cm across with grout, each a slightly different stone.
    const cells = 4;
    return (u, v, o) => {
      const cu = Math.floor(u * cells),
        cv = Math.floor(v * cells),
        lu = u * cells - cu,
        lv = v * cells - cv,
        id = hash2(cu + 5, cv + 9),
        grout = 1 - smooth(0.006, 0.02, Math.min(lu, 1 - lu, lv, 1 - lv)),
        speck = fbm(n, u, v, 96, 96, 2),
        cloud = fbm(n, u + 0.5, v + 0.5, 6, 6, 3),
        tone = 0.86 + (id - 0.5) * 0.1 + (speck - 0.5) * 0.12 + (cloud - 0.5) * 0.08;
      o[0] = o[1] = clamp(tone * (1 - grout * 0.35));
      o[2] = clamp((tone - 0.015) * (1 - grout * 0.35));
      o[3] = 0.6 + (speck - 0.5) * 0.3 - grout * 0.5;
      o[4] = 0.8 + grout * 0.15;
    };
  }
  // Asphalt: fine aggregate and worn patches.
  return (u, v, o) => {
    const speck = fbm(n, u, v, 128, 128, 2),
      wear = fbm(n, u + 0.3, v + 0.6, 5, 5, 3),
      stone = speck > 0.68 ? 0.1 : 0,
      tone = 0.82 + (speck - 0.5) * 0.25 + (wear - 0.5) * 0.12 + stone;
    o[0] = o[1] = o[2] = clamp(tone);
    o[3] = speck;
    o[4] = 0.88 - stone;
  };
}

/* ------------------------------------------------------------------ drawing, a slice at a time */

/**
 * @typedef {{ map: THREE.DataTexture, data: THREE.DataTexture }} Maps
 * `map` is the colour; `data` holds the bump height in red and the roughness in green, the
 * channels three.js reads them from.
 */

/** @param {number} px */
function texture(px, srgb) {
  const t = new THREE.DataTexture(new Uint8Array(px * px * 4), px, px, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

/**
 * A surface being drawn, row by row: `step(budget)` draws for about that many ms and answers its
 * maps once the last row is done.
 * @param {Kind} kind @returns {(budget: number) => Maps | null}
 */
function drawing(kind) {
  const { px } = SPEC[kind],
    paint = painter(kind),
    map = texture(px, true),
    data = texture(px, false),
    cm = /** @type {Uint8Array} */ (map.image.data),
    dm = /** @type {Uint8Array} */ (data.image.data),
    out = new Float32Array(5);
  let y = 0;
  return (budget) => {
    const end = performance.now() + budget;
    while (y < px && performance.now() < end) {
      const v = (y + 0.5) / px;
      for (let x = 0; x < px; x++) {
        paint((x + 0.5) / px, v, out);
        const i = (y * px + x) * 4;
        cm[i] = out[0] * 255;
        cm[i + 1] = out[1] * 255;
        cm[i + 2] = out[2] * 255;
        cm[i + 3] = 255;
        dm[i] = clamp(out[3]) * 255;
        dm[i + 1] = clamp(out[4]) * 255;
        dm[i + 2] = 0;
        dm[i + 3] = 255;
      }
      y++;
    }
    if (y < px) return null;
    map.needsUpdate = data.needsUpdate = true;
    return { map, data };
  };
}

/* ------------------------------------------------------------------ the public side */

/** How strongly each surface's bumps show. @type {Record<Kind, number>} */
const BUMP = {
  parquet: 1.2,
  wood: 0.6,
  plaster: 0.25,
  fabric: 0.35,
  marble: 0.2,
  brick: 2.5,
  stone: 1.6,
  asphalt: 1.5,
};

/**
 * Lays a geometry's texture coordinates out in metres, projected along each face's normal, so a
 * map covers the same area on a stool as on the floor and the grain runs along x.
 * @param {THREE.BufferGeometry} geo @param {number} metres the size one map covers
 */
export function worldUV(geo, metres) {
  const pos = geo.getAttribute("position"),
    nor = geo.getAttribute("normal");
  if (!pos || !nor) return geo;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      ax = Math.abs(nor.getX(i)),
      ay = Math.abs(nor.getY(i)),
      az = Math.abs(nor.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) [u, v] = [x, z];
    else if (ax >= az) [u, v] = [z, y];
    else [u, v] = [x, y];
    uv[i * 2] = u / metres;
    uv[i * 2 + 1] = v / metres;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geo;
}

/**
 * The surfaces of one floor. With `rich` false (no GPU, or a weak device) materials stay plain.
 * @param {{ rich: boolean, anisotropy: number, onReady: () => void }} o
 */
export function createSurfaces({ rich, anisotropy, onReady }) {
  /** @type {Partial<Record<Kind, Maps>>} */
  const ready = {};
  /** Materials waiting for a surface's maps. @type {Map<Kind, Set<THREE.MeshStandardMaterial>>} */
  const waiting = new Map();
  let started = false,
    next = 0,
    timer = 0;
  /** @type {{ kind: Kind, step: (budget: number) => Maps | null } | null} */
  let job = null;

  /** @param {THREE.MeshStandardMaterial} m @param {Kind} kind */
  function dress(m, kind) {
    const maps = ready[kind];
    if (!maps) return;
    m.map = maps.map;
    m.roughnessMap = maps.data;
    m.bumpMap = maps.data;
    m.bumpScale = BUMP[kind];
    m.needsUpdate = true;
  }
  /** Draws for about `budget` ms; answers whether any surface is still to come. */
  function work(budget) {
    const end = performance.now() + budget;
    while (performance.now() < end) {
      if (!job) {
        const kind = ORDER[next++];
        if (!kind) return false;
        job = { kind, step: drawing(kind) };
      }
      const maps = job.step(end - performance.now());
      if (!maps) return true;
      const { kind } = job;
      job = null;
      maps.map.anisotropy = maps.data.anisotropy = anisotropy;
      ready[kind] = maps;
      waiting.get(kind)?.forEach((m) => dress(m, kind));
      waiting.delete(kind);
      onReady();
    }
    return next <= ORDER.length;
  }
  // Between frames, a few ms at a time; while a film plays, the frame loop lends some of each frame.
  const idle = () => {
    timer = work(6) ? window.setTimeout(idle, 0) : 0;
  };
  function start() {
    if (started || !rich) return;
    started = true;
    timer = window.setTimeout(idle, 0);
  }

  return {
    rich,
    /** Metres one map of a surface covers, for worldUV. @param {Kind} kind */
    metres: (kind) => SPEC[kind].m,
    /**
     * A material of a surface; plain until the surface is drawn.
     * @param {Kind} kind @param {THREE.MeshStandardMaterialParameters} params
     */
    material(kind, params) {
      const m = new THREE.MeshStandardMaterial(params);
      if (!rich) return m;
      m.userData.metres = SPEC[kind].m;
      start();
      if (ready[kind]) dress(m, kind);
      else {
        const set = waiting.get(kind) || new Set();
        set.add(m);
        waiting.set(kind, set);
        m.addEventListener("dispose", () => set.delete(m));
      }
      return m;
    },
    /** Lends the drawing about `budget` ms of a frame. @param {number} budget */
    work(budget) {
      if (started) work(budget);
    },
    dispose() {
      clearTimeout(timer);
      next = ORDER.length;
      job = null;
      waiting.clear();
      Object.values(ready).forEach((maps) => {
        maps?.map.dispose();
        maps?.data.dispose();
      });
    },
  };
}

/**
 * Lays out a new geometry's texture coordinates for its material's surface, if it has one.
 * @param {THREE.BufferGeometry} geo @param {THREE.Material} mat
 */
export function fit(geo, mat) {
  const metres = mat.userData.metres;
  return metres ? worldUV(geo, metres) : geo;
}
