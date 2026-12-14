// The upper floor, for show: a spiral stair from the hall, and upstairs a room of café tables,
// most of them taken, a lounge by the front windows, a bookcase, plants and lamps. Nothing up
// there is booked; it is seen when walking and in the entrance, never in the floor plan.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { UPSTAIRS, upperPlan } from "./model.js";
import { Kit, place, seated, seeded, standing } from "./people.js";
import { FONT, canvasTexture, whenFont } from "./paint.js";
import { fit } from "./surfaces.js";

/** @typedef {(c: THREE.ColorRepresentation, o?: object) => THREE.MeshStandardMaterial} Plain */
/** @typedef {(kind: import("./surfaces.js").Kind, c: THREE.ColorRepresentation, o?: object) => THREE.MeshStandardMaterial} Surface */
/** @typedef {{ x: number, z: number, a: number }} Stair */

const STEPS = 16;
const TAU = Math.PI * 2;
const propsM = (o = {}) =>
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, ...o });
const dir = (a) => new THREE.Vector3(Math.cos(a), 0, Math.sin(a));

/**
 * The point on the walking line of the stair, `s` of the way up (0 at the hall, 1 upstairs),
 * and the way a climber faces there.
 * @param {Stair} st @param {number} s
 */
export function stairPath(st, s) {
  const phi = st.a + s * TAU,
    r = UPSTAIRS.stairR * 0.6;
  return {
    x: st.x + Math.cos(phi) * r,
    z: st.z + Math.sin(phi) * r,
    y: s * UPSTAIRS.floor,
    // Climbing, the walker faces along the turn: d/dphi of (cos, sin) is (-sin, cos).
    yaw: Math.atan2(Math.sin(phi), -Math.cos(phi)),
  };
}

/** A wedge of a disc from angle a0 to a1 (x = cos a, z = sin a), `h` thick, its top at y = 0. */
function wedge(r, a0, a1, h) {
  // A cylinder's angle runs from +z towards +x: theta = pi/2 - a.
  const g = new THREE.CylinderGeometry(r, r, h, 6, 1, false, Math.PI / 2 - a1, a1 - a0);
  return g.translate(0, -h / 2, 0);
}

/** A small sign with words and an arrow, as a plane. @param {string} text */
function plaque(text, w = 0.62, h = 0.24) {
  const tex = canvasTexture(512, 200, (g, cw, ch) => {
    g.fillStyle = "#2a1d15";
    g.fillRect(0, 0, cw, ch);
    g.strokeStyle = "#c9a15b";
    g.lineWidth = 8;
    g.strokeRect(10, 10, cw - 20, ch - 20);
    g.fillStyle = "#f3e2c0";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `bold 72px ${FONT}`;
    g.direction = "rtl";
    g.fillText(text, cw / 2, ch / 2 + 4);
  });
  whenFont(tex.redraw);
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({
      map: tex.texture,
      emissiveMap: tex.texture,
      emissive: "#ffffff",
      emissiveIntensity: 0.25,
      roughness: 0.6,
    }),
  );
}

/**
 * The spiral stair: wooden treads round a steel column, balusters and a handrail on the outside,
 * and a sign at the foot.
 * @param {Stair} st @param {{ S: Surface, rich: boolean }} o
 */
export function spiralStair(st, { S, rich }) {
  const group = new THREE.Group(),
    R = UPSTAIRS.stairR,
    F = UPSTAIRS.floor,
    rise = F / STEPS,
    half = Math.PI / STEPS,
    metal = new Kit(),
    steel = "#2b2826",
    treads = [];
  group.position.set(st.x, 0, st.z);
  for (let i = 0; i < STEPS; i++) {
    const phi = st.a + ((i + 0.5) / STEPS) * TAU,
      top = (i + 1) * rise;
    const t = wedge(R, phi - half * 1.04, phi + half * 1.04, 0.06);
    t.translate(0, top, 0);
    treads.push(t);
    // A baluster at the outer edge, and a bracket under the tread.
    const p = dir(phi).multiplyScalar(R - 0.06);
    metal.add(
      new THREE.CylinderGeometry(0.014, 0.014, 0.92, 6),
      steel,
      place(p.x, top + 0.46, p.z),
    );
    const b = dir(phi).multiplyScalar(R / 2);
    metal.add(
      new THREE.BoxGeometry(R - 0.1, 0.05, 0.04),
      steel,
      place(b.x, top - 0.085, b.z, -phi),
    );
  }
  const tm = S("wood", "#7a5234");
  const tg = mergeGeometries(treads);
  treads.forEach((t) => t.dispose());
  const treadMesh = new THREE.Mesh(fit(tg, tm), tm);
  treadMesh.castShadow = treadMesh.receiveShadow = true;
  group.add(treadMesh);
  // The column, up past the upper floor to carry the sign there.
  metal.add(
    new THREE.CylinderGeometry(0.085, 0.085, F + 1.15, 14),
    steel,
    place(0, (F + 1.15) / 2, 0),
  );
  metal.add(new THREE.CylinderGeometry(0.22, 0.26, 0.05, 20), steel, place(0, 0.025, 0));
  const metalMesh = new THREE.Mesh(
    metal.geometry(),
    propsM({ metalness: rich ? 0.6 : 0.3, roughness: 0.4 }),
  );
  metalMesh.castShadow = true;
  group.add(metalMesh);
  // The handrail along the tops of the balusters, then round the landing.
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const s = 0.03 + (i / 48) * 0.95,
      phi = st.a + s * TAU;
    pts.push(
      dir(phi)
        .multiplyScalar(R - 0.06)
        .setY(s * F + 0.95),
    );
  }
  const rail = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, 0.026, 6),
    S("wood", "#4a3020"),
  );
  group.add(rail);
  // Signs: up at the foot, down at the top, both facing the way in.
  const turn = Math.atan2(Math.cos(st.a), Math.sin(st.a));
  const up = plaque("طبقه‌ی دوم ↑");
  up.position.copy(dir(st.a).multiplyScalar(0.095)).setY(1.45);
  up.rotation.y = turn;
  const down = plaque("پایین ↓", 0.5, 0.2);
  down.position.copy(dir(st.a).multiplyScalar(0.095)).setY(F + 1.0);
  down.rotation.y = turn;
  group.add(up, down);
  return group;
}

/**
 * The slab between the floors, as a flat shape with a round stairwell; to extrude, or to lay as
 * the upper floor. @param {number} w @param {number} d @param {Stair} st
 */
export function slabShape(w, d, st) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 - 0.2, -d / 2 - 0.2);
  s.lineTo(w / 2 + 0.2, -d / 2 - 0.2);
  s.lineTo(w / 2 + 0.2, d / 2 + 0.2);
  s.lineTo(-w / 2 - 0.2, d / 2 + 0.2);
  s.lineTo(-w / 2 - 0.2, -d / 2 - 0.2);
  const hole = new THREE.Path();
  // Shape space is x and -z: it is turned to lie flat.
  hole.absarc(st.x, -st.z, UPSTAIRS.stairR + 0.08, 0, TAU, true);
  s.holes.push(hole);
  return s;
}

const CHAIRS = ["#8a5a3c", "#5f6b4e", "#a8744a", "#3f4f5f", "#7a4a4a"];
const BOOKS = ["#8c4a3c", "#2f4a43", "#d9c6a5", "#3d4a5c", "#b98a3c", "#5b3b5a", "#e6ddcc"];

/**
 * The room upstairs: walls, ceiling and lamps, the railing round the stairwell, and its things.
 * @param {import("./model.js").FloorLayout} layout @param {Stair} st
 * @param {{ M: Plain, S: Surface, rich: boolean, pendant: (g: THREE.Group) => THREE.Object3D, people: THREE.Material, litWindow: THREE.Material }} o
 * @returns {{ group: THREE.Group, lights: THREE.PointLight[] }}
 */
export function upperFloor(layout, st, { M, S, rich, pendant, people, litWindow }) {
  const { w, d } = layout.room,
    F = UPSTAIRS.floor,
    H = UPSTAIRS.height,
    R = UPSTAIRS.stairR,
    group = new THREE.Group(),
    plan = upperPlan(layout, st),
    r = seeded(Math.round(w * 13 + d * 29));
  /** @param {THREE.Material} m */
  const box = (sx, sy, sz, x, y, z, m, cast = true) => {
    const mesh = new THREE.Mesh(fit(new THREE.BoxGeometry(sx, sy, sz), m), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  // The floor, with the stairwell cut out.
  const floorM = rich ? S("parquet", "#b98d66") : M("#cfa77f");
  const fg = new THREE.ShapeGeometry(slabShape(w, d, st), 48).rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(fit(fg, floorM), floorM);
  floor.position.y = F + 0.003;
  floor.receiveShadow = true;
  group.add(floor);
  // Walls: brick at the back, plaster on the sides; the façade closes the front.
  const top = F + H,
    wallH = top - 3.3 + 0.12,
    wy = 3.3 + wallH / 2,
    brick = S("brick", "#8d5c46"),
    plaster = S("plaster", "#eee5d9");
  box(w + 0.4, wallH, 0.3, 0, wy, -d / 2 - 0.2, brick, false);
  box(0.3, wallH, d + 0.6, -w / 2 - 0.2, wy, 0, plaster, false);
  box(0.3, wallH, d + 0.6, w / 2 + 0.2, wy, 0, plaster, false);
  const skirt = S("wood", "#4e3424");
  box(w + 0.1, 0.12, 0.04, 0, F + 0.06, -d / 2 - 0.03, skirt, false);
  box(0.04, 0.12, d + 0.1, -w / 2 - 0.03, F + 0.06, 0, skirt, false);
  box(0.04, 0.12, d + 0.1, w / 2 + 0.03, F + 0.06, 0, skirt, false);
  // Windows in the back wall, where the hall has its own, and in the right wall: curtained and
  // lit by the evening, like those at the front, since next door stands close.
  const glass = litWindow;
  const nWin = Math.max(1, Math.floor(w / 6)),
    sill = S("wood", "#8a5a36");
  for (let i = 0; i < nWin; i++) {
    const x = -w / 2 + (i + 0.5) * (w / nWin) - 1;
    if (Math.abs(x - st.x) < R + 1.8 && st.z < -d / 2 + R + 1) continue;
    for (const s of [-0.8, 0.8]) box(1.4, 1.5, 0.05, x + s, F + 1.75, -d / 2 - 0.03, glass, false);
    box(3.2, 0.1, 0.18, x, F + 0.97, -d / 2 + 0.02, sill);
  }
  for (let z = -d / 2 + 2.5; z < d / 2 - 1.5; z += 5) {
    if (Math.abs(z - st.z) < R + 1.6 && st.x > w / 2 - R - 1) continue;
    if (plan.some((o) => o.kind === "shelf" && o.x > 0 && Math.abs(o.z - z) < 3)) continue;
    box(0.05, 1.5, 1.3, w / 2 + 0.03, F + 1.75, z, glass, false);
    box(0.18, 0.1, 1.5, w / 2 - 0.02, F + 0.97, z, sill);
  }
  // Ceiling and beams.
  box(w + 0.4, 0.12, d + 0.4, 0, top + 0.06, 0, S("wood", "#5a4030"), false);
  const beam = S("wood", "#3a2a1f");
  for (let x = -w / 2 + 1; x < w / 2; x += 2.4)
    box(0.18, 0.2, d + 0.4, x, top - 0.1, 0, beam, false);

  // The railing round the stairwell, open where the stair arrives.
  const gap = 0.62,
    rr = R + 0.12,
    steel = new Kit(),
    railPts = [];
  for (let i = 0; i <= 40; i++) {
    const a = st.a + gap + (i / 40) * (TAU - 2 * gap);
    railPts.push(new THREE.Vector3(st.x + Math.cos(a) * rr, F + 1.02, st.z + Math.sin(a) * rr));
    if (i % 4 === 0)
      steel.add(
        new THREE.CylinderGeometry(0.02, 0.02, 1.02, 6),
        "#2b2826",
        place(st.x + Math.cos(a) * rr, F + 0.51, st.z + Math.sin(a) * rr),
      );
  }
  group.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 80, 0.03, 6),
      S("wood", "#4a3020"),
    ),
  );
  const pane = new THREE.Mesh(
    new THREE.CylinderGeometry(
      rr - 0.01,
      rr - 0.01,
      0.85,
      48,
      1,
      true,
      Math.PI / 2 - (st.a + TAU - gap),
      TAU - 2 * gap,
    ),
    new THREE.MeshStandardMaterial({
      color: "#cfe3ec",
      roughness: 0.05,
      metalness: 0.1,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  pane.position.set(st.x, F + 0.5, st.z);
  group.add(pane);
  // The stairwell's edge, so the slab has a thickness there.
  const edge = new THREE.Mesh(
    new THREE.CylinderGeometry(R + 0.08, R + 0.08, 0.16, 40, 1, true),
    M("#e9e0d4", { side: THREE.BackSide }),
  );
  edge.position.set(st.x, F - 0.08, st.z);
  group.add(edge);

  // Its things: furniture and plants in one mesh, table tops in wood, guests in another mesh.
  const kit = new Kit(),
    guests = new Kit(),
    tops = [];
  /** A chair facing +z at the origin of `m`. @param {THREE.Matrix4} m */
  const chair = (m, c) => {
    const k = new Kit();
    k.add(new THREE.BoxGeometry(0.46, 0.06, 0.46), c, place(0, 0.46, 0));
    k.add(new THREE.BoxGeometry(0.46, 0.5, 0.06), c, place(0, 0.74, -0.21));
    for (const [x, z] of [
      [-0.19, -0.19],
      [0.19, -0.19],
      [-0.19, 0.19],
      [0.19, 0.19],
    ])
      k.add(new THREE.CylinderGeometry(0.018, 0.018, 0.44, 6), "#2b2826", place(x, 0.22, z));
    kit.merge(k, m);
  };
  /** A cup and saucer. */
  const cup = (x, y, z) => {
    guests.add(
      new THREE.CylinderGeometry(0.07, 0.055, 0.012, 14),
      "#f4efe7",
      place(x, y + 0.006, z),
    );
    guests.add(
      new THREE.CylinderGeometry(0.04, 0.032, 0.08, 12),
      r() < 0.5 ? "#f4efe7" : "#2d3a4a",
      place(x, y + 0.05, z),
    );
  };
  const plant = (x, z, s = 1) => {
    kit.add(
      new THREE.CylinderGeometry(0.22 * s, 0.17 * s, 0.4 * s, 12),
      "#b9825f",
      place(x, F + 0.2 * s, z),
    );
    for (let i = 0; i < 4; i++)
      kit.add(
        new THREE.IcosahedronGeometry((0.22 + r() * 0.1) * s, 0),
        ["#3f6e47", "#4d7f55", "#5a8f5e"][i % 3],
        place(x + (r() - 0.5) * 0.25 * s, F + (0.55 + i * 0.16) * s, z + (r() - 0.5) * 0.25 * s),
      );
  };
  for (const o of plan) {
    const turn = (-o.rot * Math.PI) / 180,
      at = (lx, ly, lz, ry = 0) =>
        place(
          o.x + Math.cos(turn) * lx + Math.sin(turn) * lz,
          F + ly,
          o.z - Math.sin(turn) * lx + Math.cos(turn) * lz,
          turn + ry,
        );
    if (o.kind === "table") {
      const tr = o.seats === 2 ? 0.45 : 0.62;
      const t = new THREE.CylinderGeometry(tr, tr, 0.05, 32);
      t.translate(o.x, F + 0.755, o.z);
      tops.push(t);
      kit.add(
        new THREE.CylinderGeometry(0.045, 0.045, 0.72, 8),
        "#2b2826",
        place(o.x, F + 0.37, o.z),
      );
      kit.add(
        new THREE.CylinderGeometry(0.24, 0.28, 0.03, 16),
        "#2b2826",
        place(o.x, F + 0.015, o.z),
      );
      const c = CHAIRS[Math.floor(r() * CHAIRS.length)];
      for (let i = 0; i < o.seats; i++) {
        const a = (i / o.seats) * TAU + (o.seats === 2 ? Math.PI / 2 : Math.PI / 4) + turn,
          cr = tr + 0.42,
          x = o.x + Math.cos(a) * cr,
          z = o.z + Math.sin(a) * cr,
          // Facing the table: +z turned towards the centre.
          ry = Math.atan2(-Math.cos(a), -Math.sin(a));
        chair(place(x, F, z, ry), c);
        if (o.busy && (i < 2 || r() < 0.7)) {
          guests.merge(seated(r, 0.49, 0.27), place(x, F + 0.49, z, ry));
          cup(o.x + Math.cos(a) * (tr - 0.16), F + 0.78, o.z + Math.sin(a) * (tr - 0.16));
        }
      }
    } else if (o.kind === "lounge") {
      kit.add(new THREE.BoxGeometry(3.2, 0.015, 2.4), "#8a3f35", at(0, 0.008, 0));
      kit.add(new THREE.BoxGeometry(2.9, 0.01, 2.1), "#c98d5c", at(0, 0.012, 0));
      // The sofa, its back to the windows, and a chair either side.
      const sofa = "#3f5a52";
      kit.add(new THREE.BoxGeometry(2.2, 0.42, 0.85), sofa, at(0, 0.21, 0.95));
      kit.add(new THREE.BoxGeometry(2.2, 0.5, 0.2), sofa, at(0, 0.62, 1.3));
      const arm = new Kit()
        .add(new THREE.BoxGeometry(0.75, 0.42, 0.72), "#b5653f", place(0, 0.21, 0))
        .add(new THREE.BoxGeometry(0.75, 0.45, 0.16), "#b5653f", place(0, 0.62, -0.3));
      for (const s of [-1, 1]) {
        kit.add(new THREE.BoxGeometry(0.2, 0.62, 0.85), sofa, at(s * 1.1, 0.31, 0.95));
        kit.merge(arm, at(s * 1.45, 0, -0.15, -s * 1.25));
      }
      kit.add(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 28), "#5a3a24", at(0, 0.4, 0));
      kit.add(new THREE.CylinderGeometry(0.06, 0.12, 0.38, 10), "#2b2826", at(0, 0.19, 0));
      kit.add(new THREE.BoxGeometry(0.3, 0.05, 0.22), "#d9c6a5", at(0.15, 0.45, 0.05, 0.4));
      for (const lx of [-0.45, 0.45]) {
        guests.merge(seated(r, 0.42, 0.02), at(lx, 0.42, 0.85, Math.PI));
        const p = at(lx * 0.5, 0.43, -0.05);
        const v = new THREE.Vector3().setFromMatrixPosition(p);
        cup(v.x, v.y, v.z);
      }
      const pot = new THREE.Vector3().setFromMatrixPosition(at(1.75, 0, 1.15));
      plant(pot.x, pot.z, 1.2);
    } else if (o.kind === "shelf") {
      const wood = "#4a3020";
      kit.add(new THREE.BoxGeometry(2.9, 2.3, 0.05), wood, at(0, 1.15, -0.15));
      for (const lx of [-1.45, 1.45])
        kit.add(new THREE.BoxGeometry(0.05, 2.3, 0.36), wood, at(lx, 1.15, 0));
      for (let k = 0; k < 6; k++) {
        const y = 0.05 + k * 0.44;
        kit.add(new THREE.BoxGeometry(2.9, 0.04, 0.36), wood, at(0, y, 0));
        if (k === 5) break;
        for (let lx = -1.35; lx < 1.3;) {
          if (r() < 0.035) {
            kit.add(
              new THREE.CylinderGeometry(0.07, 0.06, 0.16, 10),
              "#e6ddcc",
              at(lx + 0.1, y + 0.1, 0),
            );
            kit.add(new THREE.IcosahedronGeometry(0.1, 0), "#4d7f55", at(lx + 0.1, y + 0.24, 0));
            lx += 0.3;
            continue;
          }
          const bw = 0.03 + r() * 0.035,
            bh = 0.24 + r() * 0.12;
          kit.add(
            new THREE.BoxGeometry(bw, bh, 0.24),
            BOOKS[Math.floor(r() * BOOKS.length)],
            at(lx + bw / 2, y + 0.02 + bh / 2, 0.02, 0),
          );
          lx += bw + 0.004 + (r() < 0.08 ? 0.12 : 0);
        }
      }
    } else plant(o.x, o.z, 1.3);
  }
  // Someone leaning on the railing, looking down into the hall.
  const lean = st.a + Math.PI,
    lx = st.x + Math.cos(lean) * (rr + 0.28),
    lz = st.z + Math.sin(lean) * (rr + 0.28);
  if (Math.abs(lx) < w / 2 - 0.4 && Math.abs(lz) < d / 2 - 0.4)
    guests.merge(standing(r), place(lx, F, lz, Math.atan2(st.x - lx, st.z - lz)));

  const things = new THREE.Mesh(kit.geometry(), propsM());
  things.castShadow = things.receiveShadow = true;
  const crowd = new THREE.Mesh(guests.geometry(), people);
  crowd.castShadow = true;
  group.add(things, crowd);
  if (tops.length) {
    const wood = S("wood", "#8a5a36"),
      tg = mergeGeometries(tops);
    tops.forEach((t) => t.dispose());
    const m = new THREE.Mesh(fit(tg, wood), wood);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  // A lamp over every table, and the room's own light on bright devices.
  for (const o of plan)
    if (o.kind === "table" || o.kind === "lounge") {
      const g = new THREE.Group();
      g.position.set(o.x, F, o.z);
      pendant(g);
      group.add(g);
    }
  /** @type {THREE.PointLight[]} */
  const lights = [];
  if (rich) {
    const n = w > 14 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight("#ffc77d", 0, Math.max(w, d) * 0.9, 1.4);
      l.position.set(-w / 2 + ((i + 0.5) * w) / n, F + 2.6, 0);
      group.add(l);
      lights.push(l);
    }
  }
  return { group, lights };
}
