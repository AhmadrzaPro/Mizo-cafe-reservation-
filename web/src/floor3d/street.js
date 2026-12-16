// Outside the café: the terrace's pergola, string lights, heaters and olive trees, and the life
// of the street — parked cars, a passing car, bicycles, a flower cart and people walking by.
// Seen only from the street and when walking; the floor plan stays clear.
import * as THREE from "three";
import { terraceProps } from "./model.js";
import { Kit, peopleMaterial, place, seeded, walker } from "./people.js";

/** @typedef {(c: THREE.ColorRepresentation, o?: object) => THREE.MeshStandardMaterial} Plain */
/** @typedef {(kind: import("./surfaces.js").Kind, c: THREE.ColorRepresentation, o?: object) => THREE.MeshStandardMaterial} Surface */

const propsM = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });

/** A bulb every `step` metres along sagging runs between the given points. */
function garland(runs, sag, step = 0.45) {
  /** @type {THREE.Vector3[]} */
  const pts = [];
  for (const [a, b] of runs) {
    const n = Math.max(4, Math.round(a.distanceTo(b) / step));
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        p = a.clone().lerp(b, t);
      p.y -= Math.sin(t * Math.PI) * sag;
      pts.push(p);
    }
  }
  return pts;
}

/**
 * The terrace's pergola with string lights, its heaters and its olive trees.
 * @param {import("./model.js").FloorLayout} layout
 * @param {{ S: Surface, bulb: THREE.Material }} o
 * @returns {{ group: THREE.Group, heat: THREE.MeshStandardMaterial | null }}
 */
export function terraceDressing(layout, { S, bulb }) {
  const { w, d, terrace } = layout.room,
    group = new THREE.Group();
  if (terrace < 2) return { group, heat: null };
  const wood = S("wood", "#6b4a30"),
    z0 = d / 2 + 0.35,
    z1 = d / 2 + terrace - 0.15,
    x0 = w / 2 - 0.15,
    H = 2.95;
  const bar = (sx, sy, sz, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), wood);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  };
  // Posts at the corners and along the sides, beams on them, slats across.
  const rows = terrace > 6 ? [z0, (z0 + z1) / 2, z1] : [z0, z1];
  for (const z of rows) for (const s of [-1, 1]) bar(0.14, H, 0.14, s * x0, H / 2 + 0.14, z);
  for (const z of [z0, z1]) bar(w - 0.1, 0.16, 0.12, 0, H + 0.1, z);
  for (const s of [-1, 1]) bar(0.12, 0.16, z1 - z0 + 0.3, s * x0, H + 0.1, (z0 + z1) / 2);
  for (let x = -x0 + 0.6; x < x0 - 0.3; x += 0.75)
    bar(0.06, 0.1, z1 - z0 + 0.5, x, H + 0.23, (z0 + z1) / 2);
  // String lights zig-zagging from side to side.
  /** @type {THREE.Vector3[][]} */
  const runs = [],
    n = Math.max(2, Math.round(terrace / 1.4));
  for (let i = 0; i < n; i++) {
    const za = z0 + ((z1 - z0) * i) / n,
      zb = z0 + ((z1 - z0) * (i + 1)) / n,
      sa = i % 2 ? 1 : -1;
    runs.push([
      new THREE.Vector3(sa * (x0 - 0.1), H - 0.05, za),
      new THREE.Vector3(-sa * (x0 - 0.1), H - 0.05, zb),
    ]);
  }
  const pts = garland(runs, 0.32),
    bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.032, 8, 6), bulb, pts.length),
    m = new THREE.Matrix4();
  pts.forEach((p, i) => bulbs.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
  group.add(bulbs);
  // Heaters and olive trees.
  const props = new Kit(),
    heat = new THREE.MeshStandardMaterial({
      color: "#ff9a4a",
      emissive: "#ff6a1a",
      emissiveIntensity: 0.4,
      roughness: 0.4,
    }),
    r = seeded(w * 31 + d);
  const y = 0.14;
  for (const p of terraceProps(layout)) {
    if (p.kind === "heater") {
      props.add(
        new THREE.CylinderGeometry(0.28, 0.32, 0.08, 18),
        "#2a2a2e",
        place(p.x, y + 0.04, p.z),
      );
      props.add(
        new THREE.CylinderGeometry(0.035, 0.035, 2.0, 10),
        "#8f9399",
        place(p.x, y + 1.08, p.z),
      );
      props.add(
        new THREE.CylinderGeometry(0.11, 0.11, 0.3, 14),
        "#2a2a2e",
        place(p.x, y + 2.15, p.z),
      );
      props.add(
        new THREE.ConeGeometry(0.42, 0.18, 20, 1, true),
        "#b5b9bf",
        place(p.x, y + 2.42, p.z),
      );
      const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.24, 14), heat);
      glow.position.set(p.x, y + 2.15, p.z);
      group.add(glow);
    } else {
      props.add(
        new THREE.CylinderGeometry(0.34, 0.26, 0.55, 16),
        "#c9b8a2",
        place(p.x, y + 0.275, p.z),
      );
      props.add(
        new THREE.CylinderGeometry(0.05, 0.07, 1.1, 8),
        "#6b5a48",
        place(p.x, y + 1.05, p.z, 0, 0.08),
      );
      for (let i = 0; i < 6; i++)
        props.add(
          new THREE.IcosahedronGeometry(0.32 + r() * 0.12, 1),
          r() < 0.5 ? "#7d8f6a" : "#93a37d",
          place(p.x + (r() - 0.5) * 0.6, y + 1.7 + r() * 0.5, p.z + (r() - 0.5) * 0.6),
        );
    }
  }
  const pm = new THREE.Mesh(props.geometry(), propsM());
  pm.castShadow = true;
  group.add(pm);
  return { group, heat };
}

/* ------------------------------------------------------------------ the street */

/** A small car, its nose towards +x. @param {Kit} k */
function car(k, color, x, z, ry = 0) {
  const at = (/** @type {number} */ lx, /** @type {number} */ ly, /** @type {number} */ lz) => {
    const c = Math.cos(ry),
      s = Math.sin(ry);
    return [x + c * lx + s * lz, ly, z - s * lx + c * lz];
  };
  const P = (geo, col, lx, ly, lz) => {
    const [px, py, pz] = at(lx, ly, lz);
    k.add(geo, col, place(px, py, pz, ry));
  };
  P(new THREE.BoxGeometry(4.1, 0.6, 1.75), color, 0, 0.62, 0);
  P(new THREE.BoxGeometry(2.3, 0.55, 1.6), color, -0.25, 1.18, 0);
  P(new THREE.BoxGeometry(2.2, 0.47, 1.64), "#1c232b", -0.25, 1.18, 0);
  P(new THREE.BoxGeometry(0.06, 0.14, 0.32), "#fff3d0", 2.05, 0.72, 0.6);
  P(new THREE.BoxGeometry(0.06, 0.14, 0.32), "#fff3d0", 2.05, 0.72, -0.6);
  P(new THREE.BoxGeometry(0.06, 0.12, 0.3), "#b3262e", -2.05, 0.74, 0.62);
  P(new THREE.BoxGeometry(0.06, 0.12, 0.3), "#b3262e", -2.05, 0.74, -0.62);
  for (const lx of [-1.35, 1.35])
    for (const lz of [-0.82, 0.82]) {
      const [px, , pz] = at(lx, 0, lz);
      k.add(
        new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16),
        "#18181a",
        place(px, 0.34, pz, ry, Math.PI / 2),
      );
    }
}

/** A bicycle standing along z. @param {Kit} k */
function bicycle(k, x, z, color) {
  for (const dz of [-0.55, 0.55])
    k.add(
      new THREE.TorusGeometry(0.33, 0.025, 6, 24),
      "#1c1c1e",
      place(x, 0.36, z + dz, Math.PI / 2),
    );
  k.limb(new THREE.Vector3(x, 0.36, z - 0.55), new THREE.Vector3(x, 0.78, z - 0.05), 0.02, color);
  k.limb(new THREE.Vector3(x, 0.78, z - 0.05), new THREE.Vector3(x, 0.78, z + 0.45), 0.02, color);
  k.limb(new THREE.Vector3(x, 0.36, z + 0.55), new THREE.Vector3(x, 0.84, z + 0.42), 0.02, color);
  k.limb(new THREE.Vector3(x, 0.36, z), new THREE.Vector3(x, 0.78, z - 0.05), 0.02, color);
  k.add(new THREE.BoxGeometry(0.12, 0.05, 0.26), "#2a1d15", place(x, 0.86, z - 0.08));
  k.add(new THREE.BoxGeometry(0.5, 0.03, 0.03), "#1c1c1e", place(x, 0.9, z + 0.42));
}

/** A flower cart under a small awning. @param {Kit} k @param {() => number} r */
function flowerCart(k, x, z, r) {
  k.add(new THREE.BoxGeometry(1.8, 0.7, 0.9), "#7a4b2a", place(x, 0.55, z));
  for (const dx of [-0.8, 0.8])
    k.add(
      new THREE.CylinderGeometry(0.22, 0.22, 0.06, 14),
      "#2a1d15",
      place(x + dx, 0.22, z + 0.48, 0, Math.PI / 2),
    );
  for (const dx of [-0.85, 0.85])
    for (const dz of [-0.4, 0.4])
      k.add(new THREE.BoxGeometry(0.04, 1.3, 0.04), "#2a1d15", place(x + dx, 1.5, z + dz));
  for (let i = 0; i < 8; i++)
    k.add(
      new THREE.BoxGeometry(0.24, 0.03, 1.1),
      i % 2 ? "#f2e6d4" : "#3e6b4f",
      place(x - 0.84 + i * 0.24, 2.18, z, 0, 0.12),
    );
  const blooms = ["#d6336c", "#f59f00", "#f8f0e3", "#e64980", "#7048e8", "#fa5252", "#ffd43b"];
  for (let i = 0; i < 9; i++) {
    const bx = x - 0.7 + (i % 5) * 0.35,
      bz = z - 0.2 + Math.floor(i / 5) * 0.4;
    k.add(new THREE.CylinderGeometry(0.1, 0.08, 0.2, 10), "#6b5a48", place(bx, 1.0, bz));
    for (let j = 0; j < 4; j++)
      k.add(
        new THREE.SphereGeometry(0.06, 6, 5),
        blooms[Math.floor(r() * blooms.length)],
        place(bx + (r() - 0.5) * 0.14, 1.18 + r() * 0.12, bz + (r() - 0.5) * 0.14),
      );
  }
}

/**
 * Cars, bicycles, a flower cart and people walking by, along the pavement in front of the café.
 * @param {import("./model.js").Room} room @param {number} zFront where the pavement starts
 * @param {{ plain: boolean }} o with `plain`, fewer passers-by (no GPU)
 */
export function streetLife(room, zFront, { plain }) {
  const { w } = room,
    group = new THREE.Group(),
    r = seeded(Math.round(w * 17 + zFront * 5)),
    props = new Kit();
  const colours = ["#e9e4da", "#1f2a36", "#8c2b2b", "#6b7078", "#2f4a43", "#c9b27c"];
  const parkZ = zFront + 5.1;
  [
    [-(w / 2 + 3.5), 0],
    [w / 2 + 6, Math.PI],
    [-(w / 2 + 15), 0],
    [w / 2 + 17, 0],
  ].forEach(([x, ry], i) => car(props, colours[i % colours.length], x, parkZ, ry));
  const bx = w / 2 + 4.3;
  for (let i = 0; i < 3; i++)
    bicycle(props, bx + i * 0.45, zFront + 2.2, ["#2b5a7a", "#8c2b2b", "#e9e4da"][i]);
  props.add(
    new THREE.TorusGeometry(0.4, 0.03, 6, 20, Math.PI),
    "#8f9399",
    place(bx - 0.35, 0, zFront + 2.2, Math.PI / 2),
  );
  flowerCart(props, -(w / 2 + 9.2), zFront + 2.4, r);
  const pm = new THREE.Mesh(props.geometry(), propsM());
  pm.castShadow = true;
  group.add(pm);

  // A car that drives by in the far lane, its lamps lit.
  const mover = new Kit();
  car(mover, "#d9a441", 0, 0, 0);
  const passing = new THREE.Group(),
    lamps = new THREE.MeshStandardMaterial({
      color: "#fff3d0",
      emissive: "#ffe2a8",
      emissiveIntensity: 2,
    });
  passing.add(new THREE.Mesh(mover.geometry(), propsM()));
  for (const lz of [-0.6, 0.6]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.28), lamps);
    l.position.set(2.08, 0.72, lz);
    passing.add(l);
  }
  passing.position.z = zFront + 10;
  group.add(passing);

  // People walking along the pavement, both ways.
  const mat = peopleMaterial(),
    count = plain ? 3 : 7,
    /** @type {{ g: THREE.Group, x0: number, speed: number, dir: number }[]} */
    walkers = [];
  for (let i = 0; i < count; i++) {
    const dir = i % 2 ? 1 : -1,
      g = walker(r, mat, { gender: r() < 0.5 ? "female" : "male" });
    g.rotation.y = (dir * Math.PI) / 2;
    g.position.z = zFront + (dir > 0 ? 1.0 : 3.55) + (r() - 0.5) * 0.25;
    group.add(g);
    walkers.push({ g, x0: r() * 80, speed: 1.1 + r() * 0.5, dir });
  }
  return {
    group,
    /** Moves the passing car and the passers-by. @param {number} t seconds */
    update(t) {
      passing.position.x = -70 + ((t * 9) % 140);
      for (const p of walkers) {
        const x = -40 + ((p.x0 + t * p.speed) % 80);
        p.g.position.x = p.dir > 0 ? x : -x;
        p.g.userData.stride(t * p.speed * 5.2 + p.x0);
      }
    },
  };
}
