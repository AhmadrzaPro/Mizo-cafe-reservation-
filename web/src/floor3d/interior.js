// The café's furnishings beyond tables: the bar's pastry case, back counter and shelves; paintings
// and a neon on the walls; and the lettering on the shop window. Small things are coloured per
// vertex and merged, so a shelf of cups and jars costs one draw.
import * as THREE from "three";
import { BACK_BAR, UPSTAIRS, backBarFits, stairSpot } from "./model.js";
import { Kit, place, seeded } from "./people.js";
import { FONT, canvasTexture, whenFont } from "./paint.js";

/** @typedef {(c: THREE.ColorRepresentation, o?: object) => THREE.MeshStandardMaterial} Plain */
/** @typedef {(kind: import("./surfaces.js").Kind, c: THREE.ColorRepresentation, o?: object) => THREE.MeshStandardMaterial} Surface */

const glassM = () =>
  new THREE.MeshStandardMaterial({
    color: "#e8f1f4",
    roughness: 0.05,
    metalness: 0.1,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
const propsM = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });

/** A whole cake with its layers, on a plate. @param {Kit} k */
function cake(k, x, y, z, sponge, cream) {
  k.add(new THREE.CylinderGeometry(0.13, 0.13, 0.012, 20), "#f4efe7", place(x, y + 0.006, z));
  k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.035, 20), sponge, place(x, y + 0.03, z));
  k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 20), cream, place(x, y + 0.053, z));
  k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.035, 20), sponge, place(x, y + 0.077, z));
  k.add(new THREE.CylinderGeometry(0.102, 0.1, 0.014, 20), cream, place(x, y + 0.101, z));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    k.add(
      new THREE.SphereGeometry(0.014, 6, 5),
      "#b3262e",
      place(x + Math.cos(a) * 0.07, y + 0.115, z + Math.sin(a) * 0.07),
    );
  }
}

/**
 * The bar's dressing, in the bar's own frame (the floor at y 0.2): a lit pastry case on the
 * counter and, when there is room, a back counter with open shelves of cups, jars and syrups.
 * Without a GPU the glass goes: every see-through layer costs its whole area again.
 * @param {{ M: Plain, S: Surface, rich: boolean, backBar: boolean, seed: number }} o
 */
export function barDressing({ M, S, rich, backBar, seed }) {
  const g = new THREE.Group(),
    r = seeded(seed),
    props = new Kit(),
    glass = new Kit(),
    top = 1.38;
  // The pastry case at the counter's left end.
  const cx = -2.1,
    cz = 0.08;
  props.add(new THREE.BoxGeometry(1.5, 0.05, 0.62), "#2a1d15", place(cx, top + 0.025, cz));
  props.add(new THREE.BoxGeometry(1.44, 0.012, 0.56), "#d9d2c8", place(cx, top + 0.27, cz));
  for (const sx of [-0.74, 0.74])
    props.add(new THREE.BoxGeometry(0.02, 0.52, 0.62), "#2a1d15", place(cx + sx, top + 0.3, cz));
  props.add(new THREE.BoxGeometry(1.5, 0.03, 0.62), "#2a1d15", place(cx, top + 0.57, cz));
  glass.add(new THREE.BoxGeometry(1.46, 0.5, 0.6), "#ffffff", place(cx, top + 0.3, cz));
  const sponges = ["#5a3220", "#e9d3a8", "#c9844e", "#f2c6c9", "#7b4a2c"],
    creams = ["#f6efe3", "#3a2116", "#f8e6b0", "#ffffff"];
  for (const [i, x] of [-0.5, 0, 0.5].entries()) {
    cake(
      props,
      cx + x,
      top + 0.05,
      cz,
      sponges[(i + seed) % sponges.length],
      creams[i % creams.length],
    );
  }
  // Croissants and cookies on the upper shelf.
  for (let i = 0; i < 6; i++) {
    const x = cx - 0.6 + i * 0.24;
    if (i % 2)
      props.add(
        new THREE.CylinderGeometry(0.05, 0.05, 0.015, 14),
        "#b98a52",
        place(x, top + 0.285, cz + 0.05),
      );
    else
      props.add(
        new THREE.TorusGeometry(0.06, 0.03, 8, 12, Math.PI * 1.2),
        "#d49a4e",
        place(x, top + 0.3, cz, r() * 3, Math.PI / 2),
      );
  }
  // Cups stacked by the coffee machine, and a jar of biscotti.
  for (let i = 0; i < 4; i++)
    props.add(
      new THREE.CylinderGeometry(0.045, 0.036, 0.07, 14),
      "#f4efe7",
      place(0.6, top + 0.035 + i * 0.065, -0.25),
    );
  glass.add(
    new THREE.CylinderGeometry(0.09, 0.09, 0.22, 16),
    "#ffffff",
    place(-0.5, top + 0.11, -0.15),
  );
  props.add(
    new THREE.CylinderGeometry(0.075, 0.075, 0.14, 12),
    "#c9944e",
    place(-0.5, top + 0.07, -0.15),
  );
  // The till.
  props.add(new THREE.BoxGeometry(0.36, 0.05, 0.3), "#1d1d22", place(-0.1, top + 0.025, -0.2));
  props.add(
    new THREE.BoxGeometry(0.32, 0.22, 0.03),
    "#1d1d22",
    place(-0.1, top + 0.16, -0.28, 0, -0.3),
  );

  if (backBar) {
    const z = BACK_BAR.z,
      half = BACK_BAR.half;
    // The counter, its top and a tiled wall panel behind the shelves.
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(half * 2, 0.95, BACK_BAR.depth),
      S("wood", "#4a3020"),
    );
    body.position.set(0, 0.2 + 0.475, z);
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(half * 2 + 0.1, 0.04, BACK_BAR.depth + 0.05),
      S("marble", "#ece6de"),
    );
    slab.position.set(0, 1.17, z);
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(half * 2, 1.5, 0.04),
      S("plaster", "#2f4a43"),
    );
    panel.position.set(0, 1.95, z - BACK_BAR.depth / 2 + 0.02);
    for (const m of [body, slab, panel]) {
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    const shelf = "#5a3a24";
    for (const y of [1.75, 2.25])
      props.add(new THREE.BoxGeometry(half * 2 - 0.2, 0.04, 0.3), shelf, place(0, y, z - 0.08));
    // A grinder and a blender on the counter.
    props.add(new THREE.BoxGeometry(0.2, 0.32, 0.24), "#2a2a2e", place(-1.6, 1.35, z));
    glass.add(new THREE.CylinderGeometry(0.06, 0.1, 0.18, 12), "#ffffff", place(-1.6, 1.6, z));
    props.add(new THREE.CylinderGeometry(0.055, 0.09, 0.14, 12), "#3a2116", place(-1.6, 1.58, z));
    props.add(new THREE.BoxGeometry(0.18, 0.12, 0.18), "#c9ccd1", place(1.7, 1.25, z));
    glass.add(new THREE.CylinderGeometry(0.08, 0.06, 0.26, 12), "#ffffff", place(1.7, 1.44, z));
    // Shelves: cups, jars of beans, syrup bottles, small plants.
    const syrups = ["#8e2b2b", "#c98a2b", "#5b7a3a", "#d4b26a", "#6b3a5a", "#2b5a7a"];
    for (const y of [1.77, 2.27])
      for (let x = -half + 0.3; x <= half - 0.3; x += 0.22) {
        const kind = r();
        if (kind < 0.3) {
          for (const dz of [-0.04, 0.06])
            props.add(
              new THREE.CylinderGeometry(0.04, 0.032, 0.075, 12),
              r() < 0.7 ? "#f4efe7" : "#2d3a4a",
              place(x, y + 0.058, z - 0.08 + dz),
            );
        } else if (kind < 0.55) {
          glass.add(
            new THREE.CylinderGeometry(0.065, 0.065, 0.2, 14),
            "#ffffff",
            place(x, y + 0.12, z - 0.1),
          );
          props.add(
            new THREE.CylinderGeometry(0.058, 0.058, 0.15, 12),
            r() < 0.5 ? "#3a2116" : "#5a3220",
            place(x, y + 0.095, z - 0.1),
          );
          props.add(
            new THREE.CylinderGeometry(0.068, 0.068, 0.025, 14),
            "#c9a15a",
            place(x, y + 0.232, z - 0.1),
          );
        } else if (kind < 0.85) {
          const c = syrups[Math.floor(r() * syrups.length)];
          props.add(
            new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10),
            c,
            place(x, y + 0.12, z - 0.1),
          );
          props.add(
            new THREE.CylinderGeometry(0.012, 0.03, 0.08, 8),
            c,
            place(x, y + 0.26, z - 0.1),
          );
          props.add(
            new THREE.CylinderGeometry(0.014, 0.014, 0.03, 8),
            "#1d1d22",
            place(x, y + 0.31, z - 0.1),
          );
        } else {
          props.add(
            new THREE.CylinderGeometry(0.06, 0.045, 0.1, 10),
            "#b9825f",
            place(x, y + 0.07, z - 0.1),
          );
          props.add(
            new THREE.SphereGeometry(0.085, 8, 6),
            "#4d7f55",
            place(x, y + 0.17, z - 0.1, 0, 0, 1, 0.8, 1),
          );
          x += 0.08;
        }
      }
  }
  const pm = new THREE.Mesh(props.geometry(), propsM());
  pm.castShadow = pm.receiveShadow = true;
  g.add(pm);
  const gm = glass.geometry();
  if (rich) g.add(new THREE.Mesh(gm, glassM()));
  else gm.dispose();
  // A warm light strip inside the pastry case.
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 0.015, 0.04),
    new THREE.MeshStandardMaterial({
      color: "#fff1d6",
      emissive: "#ffcf8a",
      emissiveIntensity: 1.4,
    }),
  );
  strip.position.set(cx, top + 0.54, cz + 0.2);
  g.add(strip);
  return g;
}

/* ------------------------------------------------------------------ the walls */

/** A painting, drawn: each style a different hand. @param {CanvasRenderingContext2D} g */
function drawArt(g, w, h, style, seed) {
  const r = seeded(seed),
    m = Math.round(w * 0.08);
  g.fillStyle = "#f7f2ea";
  g.fillRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.rect(m, m, w - m * 2, h - m * 2);
  g.clip();
  const W = w - m * 2,
    H = h - m * 2;
  g.translate(m, m);
  if (style === 0) {
    // Abstract: arches and suns in earth colours.
    g.fillStyle = "#e9dcc6";
    g.fillRect(0, 0, W, H);
    const cols = ["#c2673f", "#d9a441", "#7d8f6a", "#3d4a5c", "#e8b9a0", "#8c4a3c"];
    for (let i = 0; i < 7; i++) {
      g.fillStyle = cols[Math.floor(r() * cols.length)];
      const x = r() * W,
        y = r() * H,
        s = (0.15 + r() * 0.35) * W;
      g.beginPath();
      if (r() < 0.5) g.arc(x, y, s / 2, 0, Math.PI * 2);
      else {
        g.moveTo(x - s / 2, y + s / 2);
        g.lineTo(x - s / 2, y);
        g.arc(x, y, s / 2, Math.PI, 0);
        g.lineTo(x + s / 2, y + s / 2);
      }
      g.fill();
    }
  } else if (style === 1) {
    // A coffee cup in line, with its name.
    g.fillStyle = "#efe2cc";
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "#3a2116";
    g.lineWidth = W * 0.025;
    g.lineCap = "round";
    const x = W / 2,
      y = H * 0.55,
      s = W * 0.28;
    g.beginPath();
    g.moveTo(x - s, y - s * 0.4);
    g.lineTo(x - s * 0.8, y + s * 0.7);
    g.quadraticCurveTo(x, y + s * 1.1, x + s * 0.8, y + s * 0.7);
    g.lineTo(x + s, y - s * 0.4);
    g.closePath();
    g.stroke();
    g.beginPath();
    g.arc(x + s * 1.15, y + s * 0.05, s * 0.35, -Math.PI / 2, Math.PI / 2);
    g.stroke();
    for (const dx of [-0.4, 0, 0.4]) {
      g.beginPath();
      g.moveTo(x + dx * s, y - s * 0.6);
      g.bezierCurveTo(
        x + dx * s + s * 0.3,
        y - s,
        x + dx * s - s * 0.3,
        y - s * 1.3,
        x + dx * s,
        y - s * 1.7,
      );
      g.stroke();
    }
    g.fillStyle = "#8c4a3c";
    g.textAlign = "center";
    g.direction = "rtl";
    g.font = `800 ${Math.round(W * 0.16)}px ${FONT}`;
    g.fillText("قهوه", x, H * 0.92);
  } else if (style === 2) {
    // Mountains at sunset, a snowy peak among them.
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#f3b27a");
    sky.addColorStop(0.55, "#f6d7a8");
    sky.addColorStop(1, "#e9c79c");
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#fbe9c6";
    g.beginPath();
    g.arc(W * 0.7, H * 0.35, W * 0.09, 0, Math.PI * 2);
    g.fill();
    const layers = ["#b98a7a", "#8f6a66", "#5e4a50", "#3b3038"];
    layers.forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(0, H);
      const base = H * (0.55 + i * 0.1);
      for (let x = 0; x <= W; x += W / 12)
        g.lineTo(
          x,
          base - r() * H * 0.12 - (i === 0 && Math.abs(x - W * 0.4) < W * 0.1 ? H * 0.2 : 0),
        );
      g.lineTo(W, H);
      g.fill();
    });
    g.fillStyle = "#fbf6ee";
    g.beginPath();
    g.moveTo(W * 0.32, H * 0.42);
    g.lineTo(W * 0.4, H * 0.33);
    g.lineTo(W * 0.48, H * 0.42);
    g.fill();
  } else if (style === 3) {
    // Leaves.
    g.fillStyle = "#eef0e6";
    g.fillRect(0, 0, W, H);
    const greens = ["#4d7f55", "#6b9a6a", "#2f5a3e", "#9bb88a"];
    for (let i = 0; i < 9; i++) {
      g.save();
      g.translate(W * (0.2 + r() * 0.6), H * (0.15 + r() * 0.75));
      g.rotate(r() * Math.PI * 2);
      g.fillStyle = greens[i % greens.length];
      g.beginPath();
      g.ellipse(0, 0, W * 0.07, W * 0.22, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(255,255,255,0.4)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, -W * 0.2);
      g.lineTo(0, W * 0.2);
      g.stroke();
      g.restore();
    }
  } else {
    // A poster: a big circle and a word.
    g.fillStyle = "#2d3a4a";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#e0a04f";
    g.beginPath();
    g.arc(W / 2, H * 0.4, W * 0.3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f4ead8";
    g.textAlign = "center";
    g.direction = "rtl";
    g.font = `800 ${Math.round(W * 0.17)}px ${FONT}`;
    g.fillText("اسپرسو", W / 2, H * 0.86);
  }
  g.restore();
}

/** Free stretches along a wall from `from` to `to`, between the given spans. */
function gaps(from, to, taken) {
  const sorted = [...taken].sort((a, b) => a[0] - b[0]),
    out = [];
  let at = from;
  for (const [a, b] of sorted) {
    if (a > at) out.push([at, Math.min(a, to)]);
    at = Math.max(at, b);
  }
  if (at < to) out.push([at, to]);
  return out.filter(([a, b]) => b - a > 0.2);
}

/** @param {CanvasRenderingContext2D} g */
function drawNeon(g, w, h, text) {
  g.clearRect(0, 0, w, h);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.direction = "rtl";
  g.font = `700 ${Math.round(h * 0.52)}px ${FONT}`;
  g.shadowColor = "#ff5f8a";
  for (const blur of [40, 20, 8]) {
    g.shadowBlur = blur;
    g.fillStyle = "#ffb3c6";
    g.fillText(text, w / 2, h / 2 + 4);
  }
  g.shadowBlur = 0;
  g.fillStyle = "#fff0f4";
  g.fillText(text, w / 2, h / 2 + 4);
}

/**
 * Paintings on the back and left walls, a pink neon among them, and a shelf of plants and books.
 * @param {import("./model.js").Room} room
 * @param {{ M: Plain, seed: number, menu: { z: number, w: number }, blocked: { back: number[][], left: number[][] } }} o
 * @returns {{ group: THREE.Group, neon: THREE.MeshStandardMaterial | null }}
 */
export function wallDressing(room, { M, seed, menu, blocked }) {
  const { w, d } = room,
    group = new THREE.Group(),
    frameM = M("#1f1712", { roughness: 0.5 }),
    brass = M("#b8924f", { roughness: 0.35, metalness: 0.8 });
  let style = seed % 5,
    n = 0;
  /** @type {THREE.MeshStandardMaterial | null} */
  let neon = null;
  /** Hangs a painting `fw` by `fh` facing +z (the back wall) or +x (the left wall). */
  const art = (x, y, z, fw, fh, turn) => {
    const s = style++ % 5,
      at = n++,
      { texture, redraw } = canvasTexture(Math.round(320 * fw), Math.round(320 * fh), (g, cw, ch) =>
        drawArt(g, cw, ch, s, seed + at * 31),
      );
    // The coffee cup and the poster carry words: draw them again once the font is in.
    if (s === 1 || s === 4) whenFont(redraw);
    const f = new THREE.Group();
    f.position.set(x, y, z);
    f.rotation.y = turn ? Math.PI / 2 : 0;
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(fw + 0.08, fh + 0.08, 0.04),
      n % 3 ? frameM : brass,
    );
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(fw, fh),
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.7 }),
    );
    face.position.z = 0.021;
    frame.castShadow = true;
    f.add(frame, face);
    group.add(f);
  };
  // The back wall, between its windows; the widest stretch gets the neon.
  const nWin = Math.max(1, Math.floor(w / 6)),
    wins = Array.from({ length: nWin }, (_, i) => {
      const x = -w / 2 + (i + 0.5) * (w / nWin) - 1;
      return [x - 1.7, x + 1.7];
    }),
    back = gaps(-w / 2 + 0.3, w / 2 - 0.3, [...wins, ...blocked.back]).sort(
      (a, b) => b[1] - b[0] - (a[1] - a[0]),
    ),
    zb = -d / 2 - 0.02;
  back.forEach(([a, b], i) => {
    const span = b - a,
      mid = (a + b) / 2;
    if (i === 0 && span >= 2.6) {
      const tex = canvasTexture(768, 192, (g, cw, ch) => drawNeon(g, cw, ch, "یک فنجان آرامش"));
      whenFont(tex.redraw);
      neon = new THREE.MeshStandardMaterial({
        map: tex.texture,
        emissiveMap: tex.texture,
        emissive: "#ffffff",
        emissiveIntensity: 1,
        transparent: true,
        depthWrite: false,
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.58), neon);
      sign.position.set(mid, 2.45, zb + 0.02);
      group.add(sign);
      if (span >= 3.4) art(mid, 1.55, zb, 0.7, 0.9, false);
      return;
    }
    if (span >= 2.2) {
      art(mid - 0.5, 1.95, zb, 0.7, 0.9, false);
      art(mid + 0.5, 1.75, zb, 0.6, 0.6, false);
    } else if (span >= 1.1) art(mid, 1.9, zb, Math.min(0.8, span - 0.3), 1, false);
  });
  // The left wall, around the menu board: paintings and a shelf of plants and books.
  const xl = -w / 2 - 0.02,
    left = gaps(-d / 2 + 0.4, d / 2 - 0.4, [
      [menu.z - menu.w / 2 - 0.25, menu.z + menu.w / 2 + 0.25],
      ...blocked.left,
    ]);
  const props = new Kit(),
    r = seeded(seed + 7);
  left.forEach(([a, b]) => {
    for (let z = a + 0.7; z + 0.6 <= b; z += 2.6) {
      if (r() < 0.6) art(xl, 1.9, z + 0.3, 0.75, 0.95, true);
      else {
        // A floating shelf.
        props.add(
          new THREE.BoxGeometry(0.25, 0.04, 1.3),
          "#5a3a24",
          place(xl + 0.13, 1.7, z + 0.4),
        );
        for (let k = 0; k < 5; k++) {
          const zz = z + 0.4 - 0.5 + k * 0.25;
          if (k % 2) {
            props.add(
              new THREE.CylinderGeometry(0.06, 0.045, 0.1, 10),
              "#b9825f",
              place(xl + 0.13, 1.77, zz),
            );
            props.add(new THREE.SphereGeometry(0.09, 8, 6), "#4d7f55", place(xl + 0.13, 1.87, zz));
          } else
            for (let j = 0; j < 3; j++)
              props.add(
                new THREE.BoxGeometry(0.16, 0.2 + r() * 0.06, 0.04),
                ["#8c4a3c", "#2f4a43", "#d9c6a5", "#3d4a5c"][Math.floor(r() * 4)],
                place(xl + 0.12, 1.82, zz - 0.05 + j * 0.045),
              );
        }
      }
    }
  });
  const pm = new THREE.Mesh(props.geometry(), propsM());
  pm.castShadow = true;
  group.add(pm);
  return { group, neon };
}

/** @param {CanvasRenderingContext2D} g */
function drawLettering(g, w, h, lines) {
  g.clearRect(0, 0, w, h);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.direction = "rtl";
  g.fillStyle = "#e6c47e";
  g.font = `800 ${Math.round(h * 0.3)}px ${FONT}`;
  g.fillText(lines[0], w / 2, h * 0.36);
  g.font = `500 ${Math.round(h * 0.17)}px ${FONT}`;
  g.fillText(lines[1], w / 2, h * 0.72);
  g.strokeStyle = "#e6c47e";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(w * 0.3, h * 0.55);
  g.lineTo(w * 0.7, h * 0.55);
  g.stroke();
}

/**
 * Gilt lettering on each shop window, facing the street.
 * @param {number} cx the pane's centre @param {number} y @param {number} z @param {number} side -1 left, 1 right
 */
export function windowLettering(cx, y, z, width, side) {
  const lines =
    side < 0 ? ["قهوه‌ی تخصصی", "دم‌آوری دستی · اسپرسو"] : ["کیک و صبحانه", "هر روز تازه"];
  const tex = canvasTexture(768, 256, (g, cw, ch) => drawLettering(g, cw, ch, lines));
  whenFont(tex.redraw);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.min(2.4, width), Math.min(2.4, width) / 3),
    new THREE.MeshStandardMaterial({
      map: tex.texture,
      transparent: true,
      depthWrite: false,
      roughness: 0.35,
      metalness: 0.4,
      emissive: "#5a4520",
      emissiveMap: tex.texture,
      emissiveIntensity: 0.35,
    }),
  );
  m.position.set(cx, y, z);
  return m;
}

/**
 * The stretches of the back and left walls a bar's shelves or the stair stand against, where no
 * painting goes.
 * @param {import("./model.js").FloorLayout} layout
 */
export function wallBlockers(layout) {
  const { w, d } = layout.room,
    /** @type {{ back: number[][], left: number[][] }} */
    out = { back: [], left: [] };
  for (const it of layout.items) {
    if (it.kind !== "decor" || it.type !== "bar" || !backBarFits(layout, it)) continue;
    const a = (-(it.rot || 0) * Math.PI) / 180,
      pts = [-2.9, 2.9].flatMap((lx) =>
        [0.7, BACK_BAR.z - BACK_BAR.depth / 2].map((lz) => ({
          x: it.x + Math.cos(a) * lx + Math.sin(a) * lz,
          z: it.z - Math.sin(a) * lx + Math.cos(a) * lz,
        })),
      ),
      xs = pts.map((p) => p.x),
      zs = pts.map((p) => p.z);
    if (Math.min(...zs) < -d / 2 + 1.2) out.back.push([Math.min(...xs), Math.max(...xs)]);
    if (Math.min(...xs) < -w / 2 + 1.2) out.left.push([Math.min(...zs), Math.max(...zs)]);
  }
  // The spiral stair, if it stands by one of these walls.
  const st = stairSpot(layout),
    R = UPSTAIRS.stairR + 0.25;
  if (st && st.z - R < -d / 2 + 0.6) out.back.push([st.x - R, st.x + R]);
  if (st && st.x - R < -w / 2 + 0.6) out.left.push([st.z - R, st.z + R]);
  return out;
}
