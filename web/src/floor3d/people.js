// People in the café: guests seated at booked tables, the barista behind the bar, and passers-by
// on the street. Low-poly figures of capsules and spheres, coloured per vertex and merged into one
// mesh per group, so a whole table of guests costs one draw.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const SKIN = ["#f1c9a5", "#e6b48c", "#d29a72", "#b07650", "#8a5a3c", "#f6d9c0"];
const HAIR = ["#2b1d14", "#3d281a", "#1a1716", "#6e4526", "#a9814f", "#5d5854"];
const TOP = [
  "#3e5c76",
  "#8c4a3c",
  "#d9c6a5",
  "#4f6b4f",
  "#2f2f3a",
  "#b5835a",
  "#7d6b91",
  "#ece6da",
  "#9e3a3a",
  "#2d5d6b",
  "#c9b27c",
  "#556070",
];
const LEGS = ["#2b2f3a", "#4a4038", "#1f2430", "#6b5a48", "#3b4a5a", "#2a2a2a"];
const SCARF = ["#7a2e3a", "#2f3e5c", "#c9a36a", "#3a4a3a", "#d8cfc0", "#5a3b5e", "#1d1d22"];

/** A small seeded random, so a table's guests look the same every time. @param {number} seed */
export function seeded(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A number from a string, for seeding. @param {string} s */
export const hashOf = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const pick = (/** @type {() => number} */ r, /** @type {string[]} */ list) =>
  list[Math.floor(r() * list.length)];

/**
 * Collects coloured parts and merges them into one geometry with vertex colours.
 */
export class Kit {
  constructor() {
    /** @type {THREE.BufferGeometry[]} */
    this.parts = [];
  }
  /**
   * @param {THREE.BufferGeometry} geo @param {THREE.ColorRepresentation} color
   * @param {THREE.Matrix4} [matrix]
   */
  add(geo, color, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    if (matrix) g.applyMatrix4(matrix);
    g.deleteAttribute("uv");
    const c = new THREE.Color(color),
      n = g.getAttribute("position").count,
      col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.parts.push(g);
    return this;
  }
  /** A capsule from `a` to `b`. @param {THREE.Vector3} a @param {THREE.Vector3} b */
  limb(a, b, r, color) {
    const dir = b.clone().sub(a),
      len = dir.length(),
      m = new THREE.Matrix4().compose(
        a.clone().add(b).multiplyScalar(0.5),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
        new THREE.Vector3(1, 1, 1),
      );
    return this.add(new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 0.6), 3, 8), color, m);
  }
  /** Adds another kit's parts, moved by `matrix`. @param {Kit} kit @param {THREE.Matrix4} matrix */
  merge(kit, matrix) {
    for (const g of kit.parts) this.parts.push(g.clone().applyMatrix4(matrix));
    return this;
  }
  /** The merged geometry; the parts are disposed. */
  geometry() {
    const g = this.parts.length ? mergeGeometries(this.parts) : new THREE.BufferGeometry();
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return g;
  }
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** A placement: position, turn about y, then tilt about x, and scale. */
export const place = (x, y, z, ry = 0, rx = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(
    V(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, "YXZ")),
    V(sx, sy, sz),
  );

/** A shape turned about the y axis from [radius, height] points, bottom up. */
const lathe = (/** @type {[number, number][]} */ pts) =>
  new THREE.LatheGeometry(
    pts.map(([x, y]) => new THREE.Vector2(x, y)),
    18,
  );
/**
 * A sphere open at the face, for a headscarf or hair round it: `gap` is the face's width in
 * radians, and the opening runs from the brow down.
 * @param {number} radius @param {number} [gap]
 */
function framing(radius, gap = 1.5) {
  const front = Math.PI / 2,
    sides = new THREE.SphereGeometry(
      radius,
      16,
      12,
      front + gap / 2,
      Math.PI * 2 - gap,
      Math.PI * 0.3,
      Math.PI * 0.62,
    ),
    crown = new THREE.SphereGeometry(radius, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.3);
  const g = mergeGeometries([sides.toNonIndexed(), crown.toNonIndexed()]);
  sides.dispose();
  crown.dispose();
  return g;
}

/**
 * Head, and hair or a headscarf: shared by every pose. A woman has a headscarf or long hair; a man
 * short hair, and sometimes a beard; without a gender, any of them.
 * @param {Kit} k @param {() => number} r @param {number} y @param {number} z
 * @param {"male" | "female"} [gender]
 */
function head(k, r, y, z, gender) {
  const skin = pick(r, SKIN);
  k.add(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8), skin, place(0, y - 0.13, z));
  k.add(new THREE.SphereGeometry(0.105, 12, 10), skin, place(0, y, z + 0.01, 0, 0, 0.92, 1.05, 1));
  const roll = r(),
    style = gender === "female" ? roll * 0.55 : gender === "male" ? 0.55 + roll * 0.45 : roll;
  if (gender === "male" && r() < 0.45) {
    // A short beard round the jaw.
    k.add(
      new THREE.SphereGeometry(0.104, 14, 6, 0, Math.PI, Math.PI * 0.56, Math.PI * 0.3),
      pick(r, HAIR),
      place(0, y - 0.004, z + 0.012, 0, 0, 0.94, 1.05, 1),
    );
  }
  if (style < 0.32) {
    // A headscarf framing the face and draped over the neck and shoulders.
    const scarf = pick(r, SCARF);
    k.add(framing(0.124), scarf, place(0, y + 0.012, z - 0.004, 0, 0, 0.96, 1.06, 1));
    k.add(
      lathe([
        [0.15, y - 0.275],
        [0.205, y - 0.265],
        [0.17, y - 0.23],
        [0.12, y - 0.18],
        [0.106, y - 0.13],
        [0.11, y - 0.07],
      ]),
      scarf,
      place(0, 0, z - 0.01, 0, 0, 1, 1, 0.86),
    );
  } else if (style < 0.55) {
    // Long hair: framing the face, over the crown, and falling down the back.
    const hair = pick(r, HAIR);
    k.add(framing(0.114, 1.25), hair, place(0, y + 0.01, z - 0.006, 0, 0, 0.98, 1.04, 1));
    k.add(
      new THREE.CapsuleGeometry(0.1, 0.22, 4, 10),
      hair,
      place(0, y - 0.16, z - 0.07, 0, 0.12, 1.15, 1, 0.5),
    );
  } else {
    // Short hair: a cap over the back of the head.
    const hair = pick(r, HAIR);
    k.add(
      new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      hair,
      place(0, y + 0.012, z - 0.012, 0, -0.35),
    );
  }
}

/**
 * A guest sitting, facing +z, the seat's top at y = 0 and the floor at y = -seat.
 * @param {() => number} r @param {number} seat the seat's height above the floor
 * @param {number} table the table top's height above the seat
 */
export function seated(r, seat, table) {
  const k = new Kit(),
    top = pick(r, TOP),
    legs = pick(r, LEGS),
    shoe = r() < 0.5 ? "#1c1a18" : "#e9e4da",
    lean = 0.05 + r() * 0.12;
  // Legs: thighs forward along the seat, shins down to the floor.
  for (const s of [-1, 1]) {
    const hip = V(s * 0.1, 0.08, 0.02),
      knee = V(s * 0.11, 0.08, 0.42),
      ankle = V(s * 0.12, -seat + 0.09, 0.47);
    k.limb(hip, knee, 0.078, legs);
    k.limb(knee, ankle, 0.06, legs);
    k.add(new THREE.BoxGeometry(0.1, 0.07, 0.22), shoe, place(s * 0.12, -seat + 0.035, 0.53));
  }
  k.add(
    new THREE.CapsuleGeometry(0.13, 0.12, 3, 10),
    legs,
    place(0, 0.1, 0.03, 0, Math.PI / 2, 1.35, 1, 0.9),
  );
  // Body, leaning a little towards the table.
  const torsoY = 0.38,
    tz = 0.02 + lean * 0.3;
  k.add(
    new THREE.CapsuleGeometry(0.16, 0.26, 4, 12),
    top,
    place(0, torsoY, tz, 0, lean, 1.18, 1, 0.78),
  );
  const neckY = torsoY + 0.33,
    hz = tz + lean * 0.35;
  head(k, r, neckY + 0.14, hz);
  // Arms: down to the elbows, forearms on the table; now and then a cup raised.
  const hand = pick(r, SKIN),
    sh = torsoY + 0.2,
    tableY = table + 0.03;
  for (const s of [-1, 1]) {
    const shoulder = V(s * 0.2, sh, tz),
      raised = s > 0 && r() < 0.3,
      elbow = raised ? V(s * 0.22, sh - 0.25, tz + 0.12) : V(s * 0.23, tableY + 0.02, tz + 0.22),
      wrist = raised ? V(s * 0.1, sh - 0.02, hz + 0.18) : V(s * 0.13, tableY + 0.03, 0.5);
    k.limb(shoulder, elbow, 0.055, top);
    k.limb(elbow, wrist, 0.045, top);
    k.add(new THREE.SphereGeometry(0.042, 8, 6), hand, place(wrist.x, wrist.y, wrist.z));
    if (raised) {
      k.add(
        new THREE.CylinderGeometry(0.04, 0.032, 0.09, 12),
        "#f4efe7",
        place(wrist.x - 0.02, wrist.y + 0.05, wrist.z + 0.02),
      );
    }
  }
  return k;
}

/**
 * Someone standing, facing +z, the floor at y = 0; with an apron for the staff.
 * @param {() => number} r @param {{ apron?: string }} [o]
 */
export function standing(r, o = {}) {
  const k = new Kit(),
    top = o.apron ? "#ece6da" : pick(r, TOP),
    legs = pick(r, LEGS),
    shoe = "#1c1a18";
  for (const s of [-1, 1]) {
    k.limb(V(s * 0.1, 0.92, 0), V(s * 0.1, 0.5, 0.01), 0.08, legs);
    k.limb(V(s * 0.1, 0.5, 0.01), V(s * 0.1, 0.09, 0), 0.062, legs);
    k.add(new THREE.BoxGeometry(0.1, 0.07, 0.24), shoe, place(s * 0.1, 0.035, 0.05));
  }
  k.add(
    new THREE.CapsuleGeometry(0.14, 0.1, 3, 10),
    legs,
    place(0, 0.94, 0, 0, Math.PI / 2, 1.4, 1, 0.9),
  );
  k.add(new THREE.CapsuleGeometry(0.16, 0.3, 4, 12), top, place(0, 1.26, 0, 0, 0, 1.2, 1, 0.78));
  if (o.apron) {
    k.add(new THREE.BoxGeometry(0.34, 0.66, 0.02), o.apron, place(0, 1.02, 0.135));
    k.add(new THREE.BoxGeometry(0.2, 0.2, 0.02), o.apron, place(0, 1.42, 0.13));
  }
  head(k, r, 1.73, 0);
  const hand = pick(r, SKIN);
  for (const s of [-1, 1]) {
    const shoulder = V(s * 0.21, 1.46, 0),
      elbow = o.apron ? V(s * 0.24, 1.18, 0.12) : V(s * 0.24, 1.15, 0),
      wrist = o.apron ? V(s * 0.16, 1.12, 0.42) : V(s * 0.23, 0.88, 0.04);
    k.limb(shoulder, elbow, 0.055, top);
    k.limb(elbow, wrist, 0.045, top);
    k.add(new THREE.SphereGeometry(0.042, 8, 6), hand, place(wrist.x, wrist.y, wrist.z));
  }
  return k;
}

/**
 * A passer-by facing +z, built to walk: a body, and each leg and arm on its own pivot. A woman
 * wears a long manteau over her trousers.
 * @param {() => number} r @param {THREE.Material} mat @param {{ gender?: "male" | "female" }} [o]
 */
export function walker(r, mat, o = {}) {
  const body = new Kit(),
    female = o.gender === "female",
    top = pick(r, TOP),
    legs = pick(r, LEGS),
    bag = pick(r, ["#3a2a20", "#2b2f3a", "#6b4a2b", "#8a5a3c"]),
    shoulderX = female ? 0.18 : 0.21,
    hipX = female ? 0.085 : 0.1,
    g = new THREE.Group();
  if (female) {
    // A manteau fitted at the waist and flaring a little to the knee, tied with a belt.
    body.add(
      lathe([
        [0.2, 0.6],
        [0.192, 0.7],
        [0.172, 0.92],
        [0.168, 1.02],
        [0.142, 1.18],
        [0.15, 1.3],
        [0.168, 1.42],
        [0.15, 1.5],
        [0.075, 1.56],
      ]),
      top,
      place(0, 0, 0, 0, 0, 1, 1, 0.76),
    );
    body.add(
      new THREE.TorusGeometry(0.142, 0.014, 6, 20),
      new THREE.Color(top).multiplyScalar(0.62),
      place(0, 1.18, 0, 0, Math.PI / 2, 1, 1, 0.76),
    );
    // A bag on one shoulder, its strap across the body.
    if (r() < 0.6) {
      body.add(new THREE.BoxGeometry(0.07, 0.17, 0.2), bag, place(-0.2, 1.0, 0));
      body.limb(V(0.12, 1.47, 0.11), V(-0.19, 1.07, 0.1), 0.012, bag);
      body.limb(V(0.12, 1.47, -0.11), V(-0.19, 1.07, -0.1), 0.012, bag);
    }
  } else {
    body.add(
      new THREE.CapsuleGeometry(0.14, 0.1, 3, 10),
      legs,
      place(0, 0.94, 0, 0, Math.PI / 2, 1.4, 1, 0.9),
    );
    body.add(
      new THREE.CapsuleGeometry(0.16, 0.3, 4, 12),
      top,
      place(0, 1.26, 0, 0, 0, 1.2, 1, 0.78),
    );
    if (r() < 0.4) body.add(new THREE.BoxGeometry(0.28, 0.34, 0.12), bag, place(0, 1.28, -0.2));
  }
  head(body, r, 1.73, 0, o.gender);
  g.add(new THREE.Mesh(body.geometry(), mat));
  const hand = pick(r, SKIN);
  /** @type {THREE.Object3D[]} */
  const legPivots = [],
    armPivots = [];
  for (const s of [-1, 1]) {
    const leg = new Kit();
    leg.limb(V(0, 0, 0), V(0, -0.42, 0.01), female ? 0.066 : 0.08, legs);
    leg.limb(V(0, -0.42, 0.01), V(0, -0.83, 0), female ? 0.052 : 0.062, legs);
    leg.add(
      new THREE.BoxGeometry(female ? 0.085 : 0.1, 0.07, female ? 0.21 : 0.24),
      "#1c1a18",
      place(0, -0.885, 0.05),
    );
    const lp = new THREE.Mesh(leg.geometry(), mat);
    lp.position.set(s * hipX, 0.92, 0);
    g.add(lp);
    legPivots.push(lp);
    const arm = new Kit();
    arm.limb(V(0, 0, 0), V(0, -0.29, 0), female ? 0.05 : 0.055, top);
    arm.limb(V(0, -0.29, 0), V(0, -0.56, 0.04), female ? 0.042 : 0.045, top);
    arm.add(new THREE.SphereGeometry(female ? 0.038 : 0.042, 8, 6), hand, place(0, -0.6, 0.04));
    const ap = new THREE.Mesh(arm.geometry(), mat);
    ap.position.set(s * shoulderX, 1.46, 0);
    g.add(ap);
    armPivots.push(ap);
  }
  g.traverse((o) => (o.castShadow = true));
  /** Moves the limbs through a stride; `phase` in radians. @param {number} phase */
  g.userData.stride = (phase) => {
    const a = Math.sin(phase) * 0.5;
    legPivots[0].rotation.x = a;
    legPivots[1].rotation.x = -a;
    armPivots[0].rotation.x = -a * 0.8;
    armPivots[1].rotation.x = a * 0.8;
    g.children[0].position.y = Math.abs(Math.cos(phase)) * 0.03;
  };
  return g;
}

/** The material every figure shares: colours come from the vertices. */
export const peopleMaterial = () =>
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
