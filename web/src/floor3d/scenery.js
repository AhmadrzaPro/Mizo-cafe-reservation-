// What surrounds the floor in the entrance and walk views (engine.js): a street at dusk, the café's
// façade with its neon sign and doors, the ceiling and its pendant lamps, and the light that changes
// from the booking view's daylight to the evening inside. The booking view itself stays the plain,
// readable dollhouse: everything here that would hide a table is shown only when the camera is in
// the room or on the street.
import * as THREE from "three";
import { fit } from "./surfaces.js";
import { FONT, canvasTexture, glowTexture, whenFont } from "./paint.js";
import { DOOR_HALF, mapBoard, menuBoard, rightWindows, stairSpot } from "./model.js";
import { drawLocation } from "./location.js";
import { peopleMaterial } from "./people.js";
import { wallBlockers, wallDressing, windowLettering } from "./interior.js";
import { streetLife, terraceDressing } from "./street.js";
import { slabShape, spiralStair, upperFloor } from "./upstairs.js";

const lerp = (a, b, t) => a + (b - a) * t;

/** A lit room behind a window with its curtains half drawn, seen from the street. @param {CanvasRenderingContext2D} g */
function drawLitWindow(g, w, h) {
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#ffe2b0");
  bg.addColorStop(1, "#d98f52");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // A lamp's glow, and the shadow of a plant on the sill.
  const lamp = g.createRadialGradient(w * 0.5, h * 0.25, 4, w * 0.5, h * 0.25, w * 0.6);
  lamp.addColorStop(0, "rgba(255,248,225,0.9)");
  lamp.addColorStop(1, "rgba(255,248,225,0)");
  g.fillStyle = lamp;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(60,40,25,0.55)";
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.ellipse(
      w * (0.3 + i * 0.05),
      h * (0.74 - (i % 2) * 0.05),
      w * 0.07,
      h * 0.04,
      i * 0.6,
      0,
      Math.PI * 2,
    );
    g.fill();
  }
  g.fillRect(w * 0.27, h * 0.8, w * 0.16, h * 0.2);
  // Curtains, gathered to the sides.
  for (const s of [0, 1]) {
    const x0 = s ? w * 0.8 : 0,
      cg = g.createLinearGradient(x0, 0, x0 + w * 0.2, 0);
    cg.addColorStop(0, "#8c3a2c");
    cg.addColorStop(0.5, "#b3523d");
    cg.addColorStop(1, "#7a3024");
    g.fillStyle = cg;
    g.fillRect(x0, 0, w * 0.2, h);
  }
  // The frame and its cross.
  g.fillStyle = "#2a1d15";
  g.fillRect(0, 0, w, 10);
  g.fillRect(0, h - 10, w, 10);
  g.fillRect(0, 0, 10, h);
  g.fillRect(w - 10, 0, 10, h);
  g.fillRect(w / 2 - 5, 0, 10, h);
  g.fillRect(0, h * 0.42, w, 8);
}

/** @param {CanvasRenderingContext2D} g @param {string} name */
function drawSign(g, w, h, name) {
  g.fillStyle = "#1a120d";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "#6b4426";
  g.lineWidth = 10;
  g.strokeRect(8, 8, w - 16, h - 16);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.direction = "rtl";
  let size = 132;
  g.font = `800 ${size}px ${FONT}`;
  while (g.measureText(name).width > w - 300 && size > 50) {
    size -= 6;
    g.font = `800 ${size}px ${FONT}`;
  }
  const tw = g.measureText(name).width,
    cx = w / 2 + 60;
  // Neon: the glow drawn wide and soft, then the tube bright and thin.
  g.shadowColor = "#ff9a3c";
  for (const blur of [48, 26, 10]) {
    g.shadowBlur = blur;
    g.fillStyle = "#ffd9a8";
    g.fillText(name, cx, h / 2 + 8);
  }
  g.shadowBlur = 0;
  g.fillStyle = "#fff6e8";
  g.fillText(name, cx, h / 2 + 8);
  // A steaming cup beside the name.
  const x = cx - tw / 2 - 110,
    y = h / 2 + 26;
  g.shadowColor = "#ff9a3c";
  g.shadowBlur = 22;
  g.strokeStyle = "#ffe2bd";
  g.lineWidth = 9;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(x - 46, y - 34);
  g.lineTo(x - 38, y + 26);
  g.quadraticCurveTo(x, y + 44, x + 38, y + 26);
  g.lineTo(x + 46, y - 34);
  g.closePath();
  g.stroke();
  g.beginPath();
  g.arc(x + 56, y - 6, 18, -Math.PI / 2, Math.PI / 2);
  g.stroke();
  for (const dx of [-18, 4, 26]) {
    g.beginPath();
    g.moveTo(x + dx - 6, y - 50);
    g.bezierCurveTo(x + dx + 10, y - 66, x + dx - 16, y - 82, x + dx, y - 98);
    g.stroke();
  }
}

/** The drinks on the menu board, by column from the right: Persian name, then English. */
export const MENU = [
  {
    title: "قهوه",
    icon: "cup",
    items: [
      ["اسپرسو", "Espresso"],
      ["دوپیو", "Doppio"],
      ["ریسترتو", "Ristretto"],
      ["آمریکانو", "Americano"],
      ["کاپوچینو", "Cappuccino"],
      ["لاته", "Latte"],
      ["فلت وایت", "Flat White"],
      ["کورتادو", "Cortado"],
      ["ماکیاتو", "Macchiato"],
      ["موکا", "Mocha"],
      ["قهوه‌ی ترک", "Turkish Coffee"],
      ["قهوه‌ی دمی V60", "Pour Over"],
    ],
  },
  {
    title: "نوشیدنی‌های گرم",
    icon: "mug",
    items: [
      ["هات چاکلت", "Hot Chocolate"],
      ["وایت چاکلت", "White Chocolate"],
      ["ماچا لاته", "Matcha Latte"],
      ["چای لاته", "Chai Latte"],
      ["چای ماسالا", "Masala Chai"],
      ["چای سیاه", "Black Tea"],
      ["چای سبز", "Green Tea"],
      ["دمنوش به‌لیمو", "Lemon Verbena"],
      ["دمنوش گل‌گاوزبان", "Borage Tea"],
      ["شیر عسل دارچین", "Honey Cinnamon Milk"],
      ["سیب و دارچین", "Hot Apple Cider"],
      ["زنجبیل و عسل", "Ginger & Honey"],
    ],
  },
  {
    title: "نوشیدنی‌های سرد",
    icon: "glass",
    items: [
      ["آیس آمریکانو", "Iced Americano"],
      ["آیس لاته", "Iced Latte"],
      ["آیس موکا", "Iced Mocha"],
      ["کلد برو", "Cold Brew"],
      ["فراپه", "Frappé"],
      ["آفوگاتو", "Affogato"],
      ["آیس ماچا", "Iced Matcha"],
      ["آیس تی هلو", "Peach Iced Tea"],
      ["لیموناد", "Lemonade"],
      ["موهیتو", "Mojito"],
      ["اسموتی توت‌فرنگی", "Strawberry Smoothie"],
      ["میلک‌شیک شکلات", "Chocolate Shake"],
    ],
  },
];

/** A chalk drawing of a cup, a mug with steam or an iced glass, about 60 units high. */
function chalkIcon(g, kind, x, y) {
  g.save();
  g.translate(x, y);
  g.lineWidth = 4;
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  if (kind === "glass") {
    g.moveTo(-20, -30);
    g.lineTo(-15, 30);
    g.lineTo(15, 30);
    g.lineTo(20, -30);
    g.moveTo(-9, -12);
    g.rect(-9, -12, 10, 10);
    g.rect(3, 2, 10, 10);
    g.moveTo(8, -30);
    g.lineTo(16, -46);
  } else {
    const wide = kind === "cup";
    g.moveTo(-22, -12);
    g.lineTo(-18, wide ? 18 : 26);
    g.quadraticCurveTo(0, wide ? 28 : 32, 18, wide ? 18 : 26);
    g.lineTo(22, -12);
    g.closePath();
    g.moveTo(22, -4);
    g.arc(26, 2, 8, -Math.PI / 2, Math.PI / 2);
    if (wide) {
      g.moveTo(-34, 28);
      g.quadraticCurveTo(0, 40, 34, 28);
    }
    for (const dx of [-8, 6]) {
      g.moveTo(dx, -20);
      g.bezierCurveTo(dx + 8, -28, dx - 8, -36, dx, -46);
    }
  }
  g.stroke();
  g.restore();
}

/**
 * A board column: its title, chalk icon and rows of Persian name, English name and price.
 * @typedef {{ title: string, icon: string, items: (string[])[] }} MenuColumn
 */

/**
 * The menu board: a chalkboard of coffees, hot drinks and cold drinks in three columns, drawn on
 * 2048 by 1084 units and scaled to the canvas. With the café's own menu, each row has its price.
 * @param {CanvasRenderingContext2D} g @param {MenuColumn[] | null} [own]
 */
function drawMenu(g, w, h, own = null) {
  const columns = own || MENU,
    priced = Boolean(own);
  const W = 2048,
    H = 1084;
  g.save();
  g.scale(w / W, h / H);
  g.fillStyle = "#1e2723";
  g.fillRect(0, 0, W, H);
  // Smudges of old chalk.
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(255,255,255,${0.012 + (i % 7) * 0.004})`;
    const x = (i * 7919) % W,
      y = (i * 104729) % H;
    g.fillRect(x, y, 60 + (i % 5) * 30, 3);
  }
  const chalk = "#f3ece0",
    gold = "#f0c27c",
    soft = "rgba(222, 232, 224, 0.62)";
  g.strokeStyle = "rgba(243, 236, 224, 0.35)";
  g.lineWidth = 3;
  g.strokeRect(28, 28, W - 56, H - 56);
  g.textBaseline = "alphabetic";
  g.direction = "rtl";
  g.textAlign = "center";
  g.fillStyle = chalk;
  g.font = `800 88px ${FONT}`;
  g.fillText("منوی کافه", W / 2, 122);
  g.fillStyle = soft;
  g.font = `500 32px ${FONT}`;
  g.fillText(
    priced
      ? "قهوه‌ی تخصصی · نوشیدنی‌های گرم و سرد · قیمت‌ها به هزار تومان"
      : "قهوه‌ی تخصصی · نوشیدنی‌های گرم و سرد",
    W / 2,
    172,
  );
  g.strokeStyle = gold;
  g.lineWidth = 3;
  for (const side of [-1, 1]) {
    g.beginPath();
    g.moveTo(W / 2 + side * 250, 92);
    g.lineTo(W / 2 + side * 520, 92);
    g.stroke();
  }
  const pad = 70,
    colW = (W - pad * 2) / 3,
    top = 250,
    row = 62;
  columns.forEach((col, c) => {
    const right = W - pad - c * colW - 24,
      left = right - colW + 48,
      mid = (left + right) / 2;
    if (c) {
      g.strokeStyle = "rgba(243, 236, 224, 0.22)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(right + 24, top - 30);
      g.lineTo(right + 24, H - 70);
      g.stroke();
    }
    g.fillStyle = gold;
    g.direction = "rtl";
    g.textAlign = "center";
    g.font = `800 50px ${FONT}`;
    const titleW = g.measureText(col.title).width;
    g.fillText(col.title, mid - 30, top);
    g.strokeStyle = gold;
    chalkIcon(g, col.icon, mid - 30 + titleW / 2 + 52, top - 20);
    g.setLineDash([10, 10]);
    g.strokeStyle = "rgba(240, 194, 124, 0.5)";
    g.beginPath();
    g.moveTo(left, top + 30);
    g.lineTo(right, top + 30);
    g.stroke();
    g.setLineDash([]);
    if (!col.items.length) {
      g.direction = "rtl";
      g.textAlign = "center";
      g.fillStyle = soft;
      g.font = `500 32px ${FONT}`;
      g.fillText("به‌زودی", mid, top + 110);
    }
    col.items.forEach(([fa, en, price], i) => {
      const y = top + 100 + i * row;
      // At the left: the price, or the English name on the house list.
      g.direction = priced ? "rtl" : "ltr";
      g.textAlign = "left";
      g.fillStyle = priced ? gold : soft;
      g.font = priced ? `700 36px ${FONT}` : `400 26px ${FONT}`;
      const label = (priced ? price : en) || "",
        end = left + g.measureText(label).width;
      g.fillText(label, left, y);
      g.direction = "rtl";
      g.textAlign = "right";
      g.fillStyle = chalk;
      g.font = `600 40px ${FONT}`;
      // A long name is squeezed rather than written over the price.
      const room = right - end - 40;
      let start = right - Math.min(g.measureText(fa).width, room);
      g.fillText(fa, right, y, room);
      if (priced && en) {
        // The English name beside the Persian one, if there is room.
        g.font = `400 24px ${FONT}`;
        const enW = g.measureText(en).width;
        if (start - 16 - enW > end + 60) {
          g.direction = "ltr";
          g.fillStyle = soft;
          g.fillText(en, start - 16, y);
          start -= 16 + enW;
        }
      }
      // A dotted leader between the two.
      g.fillStyle = "rgba(243, 236, 224, 0.28)";
      for (let x = end + 18; x < start - 14; x += 14) g.fillRect(x, y - 8, 4, 4);
    });
  });
  g.restore();
}

/** Lit and dark windows of the buildings next door. @param {CanvasRenderingContext2D} g */
function drawBlock(g, w, h) {
  g.fillStyle = "#3b3440";
  g.fillRect(0, 0, w, h);
  const cols = 6,
    rows = 5,
    cw = w / cols,
    rh = h / rows;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const lit = Math.random() < 0.45;
      g.fillStyle = lit ? (Math.random() < 0.5 ? "#ffd391" : "#ffe9c4") : "#1f1c26";
      g.fillRect(c * cw + cw * 0.2, r * rh + rh * 0.22, cw * 0.6, rh * 0.5);
    }
}

/**
 * @param {THREE.Scene} scene
 * @param {(c: THREE.ColorRepresentation, o?: object) => THREE.MeshStandardMaterial} M a plain material
 * @param {(kind: import("./surfaces.js").Kind, c: THREE.ColorRepresentation, o?: object) => THREE.MeshStandardMaterial} S
 *   a material of a real surface (plain without a GPU)
 * @param {{ rich: boolean }} o without a GPU, fewer people walk by
 */
export function createScenery(scene, M, S, { rich }) {
  const glow = glowTexture();
  /** Everything built for one room, removed together when the room changes. */
  let root = new THREE.Group();
  scene.add(root);
  /** The street, sky and neighbours: only outside the booking view. */
  let outdoor = new THREE.Group();
  /** The façade and the hall's right wall: sink into the ground as the dollhouse opens. */
  let cutaway = new THREE.Group();
  /** The ceiling, its lamps and the dust in the air: gone once the camera rises above them. */
  let overhead = new THREE.Group();
  /** @type {THREE.Group[]} */
  let leaves = [];
  /** @type {THREE.PointLight[]} */
  let roomLights = [];
  /** @type {THREE.PointLight | null} */
  let doorLight = null;
  /** @type {THREE.Points | null} */
  let dust = null;
  /** @type {{ sprite: THREE.Sprite, x: number, y: number, z: number, phase: number }[]} */
  let steam = [];
  let brand = "کافیو";
  /** @type {(() => void) | null} */
  let redrawSign = null;
  let ambience = 0;
  /** What is shown and how far the doors are open: kept, so a rebuilt room looks the same. */
  let shown = { outdoor: false, sink: 1, overhead: false };
  let door = 1;
  let cutawayHeight = 4.4;
  /** @type {THREE.ShaderMaterial | null} */
  let skyMat = null;
  const SKY = {
    day: new THREE.Color("#f3ede6"),
    top: new THREE.Color("#141a35"),
    mid: new THREE.Color("#5b3b6b"),
    low: new THREE.Color("#f39a5c"),
  };

  // Shared materials, so the light can change them all at once.
  const bulbM = new THREE.MeshStandardMaterial({ color: "#fff1d6", emissive: "#ffc46b" });
  const haloM = new THREE.SpriteMaterial({
    map: glow,
    color: "#ffbf6e",
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0,
  });
  const fairyM = new THREE.MeshStandardMaterial({ color: "#fff4d8", emissive: "#ffcf7a" });
  const windowM = new THREE.MeshStandardMaterial({
    color: "#f3d7a8",
    emissive: "#ffb867",
    emissiveIntensity: 0,
    transparent: true,
    opacity: 0.32,
    roughness: 0.05,
    metalness: 0.1,
    depthWrite: false,
  });
  const neonM = new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#ffffff" });
  const shadeM = M("#2b211b", { roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide });
  const brassM = M("#c9a15a", { roughness: 0.3, metalness: 0.8 });
  const cordM = M("#1b1410");
  const pendantGeo = {
    cord: new THREE.CylinderGeometry(0.008, 0.008, 1, 4),
    shade: new THREE.CylinderGeometry(0.07, 0.26, 0.26, 20, 1, true),
    cap: new THREE.CylinderGeometry(0.07, 0.07, 0.04, 12),
    bulb: new THREE.SphereGeometry(0.075, 12, 10),
  };

  /** @param {THREE.Object3D} parent @param {number} x @param {number} y @param {number} z */
  function halo(parent, x, y, z, s = 1.1) {
    const sp = new THREE.Sprite(haloM);
    sp.position.set(x, y, z);
    sp.scale.set(s, s, s);
    sp.renderOrder = 2;
    parent.add(sp);
    return sp;
  }
  /** @param {THREE.Object3D} g @param {THREE.Material} mat */
  function box(g, w, h, d, x, y, z, mat, cast = true) {
    const m = new THREE.Mesh(fit(new THREE.BoxGeometry(w, h, d), mat), mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
    return m;
  }

  function sky() {
    const geo = new THREE.SphereGeometry(320, 32, 16),
      mat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: { value: new THREE.Color("#141a35") },
          mid: { value: new THREE.Color("#5b3b6b") },
          low: { value: new THREE.Color("#f39a5c") },
        },
        vertexShader:
          "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader:
          "uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h < 0.06 ? mix(low, mid, smoothstep(-0.05, 0.06, h)) : mix(mid, top, smoothstep(0.06, 0.45, h)); gl_FragColor = vec4(c, 1.0); }",
      });
    const s = new THREE.Mesh(geo, mat);
    s.renderOrder = -1;
    s.onBeforeRender = (_r, _s, cam) => s.position.copy(cam.position);
    skyMat = mat;
    outdoor.add(s);
    // Stars, only high up.
    const n = 260,
      pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        e = 0.25 + Math.random() * 1.2;
      pos.set(
        [Math.cos(a) * Math.cos(e) * 300, Math.sin(e) * 300, Math.sin(a) * Math.cos(e) * 300],
        i * 3,
      );
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    outdoor.add(
      new THREE.Points(
        sg,
        new THREE.PointsMaterial({ color: "#fff", size: 1.6, sizeAttenuation: false, fog: false }),
      ),
    );
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(7, 20, 14),
      new THREE.MeshBasicMaterial({ color: "#fff3d6", fog: false }),
    );
    moon.position.set(-120, 150, -200);
    outdoor.add(moon);
    halo(outdoor, -120, 150, -200, 60);
  }

  /** @param {import("./model.js").Room} room */
  function street(room) {
    const { w, d, terrace } = room,
      zFront = d / 2 + (terrace > 0 ? terrace + 0.9 : 0.4);
    const paveM = S("stone", "#a39b91");
    box(outdoor, 140, 0.1, 4, 0, 0.05, zFront + 2, paveM, false);
    box(outdoor, 140, 0.16, 0.25, 0, 0.08, zFront + 4, S("stone", "#d8d1c6"), false);
    const roadM = S("asphalt", "#34343a"),
      road = new THREE.Mesh(fit(new THREE.PlaneGeometry(140, 8), roadM), roadM);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.012, zFront + 8.1);
    road.receiveShadow = true;
    outdoor.add(road);
    const dash = M("#e9e2c9");
    for (let x = -68; x < 68; x += 4)
      box(outdoor, 2, 0.01, 0.14, x, 0.02, zFront + 8.1, dash, false);
    box(outdoor, 140, 0.1, 5, 0, 0.05, zFront + 14.6, paveM, false);
    // Street lamps and trees along the pavement.
    const pole = M("#26262b", { metalness: 0.6, roughness: 0.4 });
    for (const x of [-w / 2 - 2.5, w / 2 + 2.5]) {
      box(outdoor, 0.14, 4.6, 0.14, x, 2.3, zFront + 3.3, pole);
      box(outdoor, 0.1, 0.1, 1.1, x, 4.55, zFront + 2.8, pole);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), bulbM);
      head.position.set(x, 4.4, zFront + 2.3);
      outdoor.add(head);
      halo(outdoor, x, 4.4, zFront + 2.3, 2.4);
    }
    const trunk = M("#5b4030"),
      leaf = M("#3f6b4a", { roughness: 0.9 });
    for (const x of [-w / 2 - 6.5, w / 2 + 6.5, -w / 2 - 12, w / 2 + 12]) {
      box(outdoor, 0.22, 2.2, 0.22, x, 1.1, zFront + 2.4, trunk);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 1), leaf);
      crown.position.set(x, 3, zFront + 2.4);
      crown.castShadow = true;
      outdoor.add(crown);
    }
    // The buildings next door, with lit windows.
    for (const s of [-1, 1]) {
      const bw = 14,
        bh = s < 0 ? 9 : 11.5,
        tex = canvasTexture(256, 256, drawBlock).texture,
        mat = new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: "#ffffff",
          emissiveIntensity: 0.6,
          roughness: 0.9,
        });
      // Next door sinks with the façade, so it never stands between the camera and the hall.
      box(cutaway, bw, bh, d + 6, s * (w / 2 + 0.4 + bw / 2 + 0.6), bh / 2, -3 + 0.2, mat);
    }
    // Rooftops behind the café, darker, so the sky line is not empty.
    box(cutaway, w + 2, 7, 4, 0, 3.5, -d / 2 - 3.5, M("#2e2933"));
    // Cars, bicycles, a flower cart and passers-by.
    life = streetLife(room, zFront, { plain: !rich });
    outdoor.add(life.group);
  }

  /** The front of the café: walls of glass, a door that opens, the sign and the awnings. */
  function facade(room, layout) {
    const { w, d } = room,
      W = w + 0.4,
      zf = d / 2 + 0.2,
      H = 4.4,
      wallM = S("brick", "#7a4a37"),
      trimM = S("wood", "#2a1d15", { roughness: 0.8 }),
      stoneM = S("stone", "#8a7767");
    cutawayHeight = 12;
    const sideW = W / 2 - DOOR_HALF;
    for (const s of [-1, 1]) {
      const cx = s * (DOOR_HALF + sideW / 2);
      box(cutaway, sideW, 0.62, 0.36, cx, 0.31, zf, stoneM);
      // Pillars: by the door, at the end, and every few metres between.
      const n = Math.max(1, Math.round((sideW - 0.4) / 3.4));
      for (let i = 0; i <= n; i++) {
        const x = s * (DOOR_HALF + 0.17 + (i / n) * (sideW - 0.34));
        box(cutaway, 0.34, 2.1, 0.4, x, 1.67, zf, trimM);
      }
      box(cutaway, sideW - 0.2, 2.05, 0.06, cx, 1.66, zf, windowM, false);
      cutaway.add(windowLettering(cx, 1.2, zf + 0.045, sideW - 0.6, s));
      // A striped awning over the windows.
      const aw = sideW - 0.6,
        stripes = canvasTexture(256, 64, (g, cw, ch) => {
          for (let i = 0; i < 16; i++) {
            g.fillStyle = i % 2 ? "#f2e6d4" : "#7a4b2a";
            g.fillRect((i * cw) / 16, 0, cw / 16 + 1, ch);
          }
        }).texture;
      stripes.wrapS = THREE.RepeatWrapping;
      stripes.repeat.set(Math.max(1, aw / 2.2), 1);
      const awning = box(
        cutaway,
        aw,
        0.05,
        1.2,
        cx,
        2.92,
        zf + 0.62,
        M("#ffffff", { map: stripes }),
      );
      awning.rotation.x = 0.38;
      const valance = box(cutaway, aw, 0.22, 0.03, cx, 2.62, zf + 1.18, M("#7a4b2a"));
      valance.castShadow = false;
    }
    box(cutaway, W, H - 2.72, 0.42, 0, 2.72 + (H - 2.72) / 2, zf, wallM);
    box(cutaway, W + 0.2, 0.14, 0.6, 0, H + 0.07, zf + 0.05, trimM);
    upperFacade(W, zf, H, wallM, trimM);
    // The neon sign over the door.
    neonM.map?.dispose();
    const sign = canvasTexture(1024, 256, (g, cw, ch) => drawSign(g, cw, ch, brand));
    redrawSign = sign.redraw;
    whenFont(sign.redraw);
    neonM.map = sign.texture;
    neonM.emissiveMap = sign.texture;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), neonM);
    plate.position.set(0, 3.58, zf + 0.22);
    cutaway.add(plate);
    halo(cutaway, 0, 3.58, zf + 0.35, 3.4);
    // The door: two leaves of glass in dark frames, hinged at the outer edges.
    const frameM = M("#24180f", { roughness: 0.45 }),
      doorGlass = new THREE.MeshStandardMaterial({
        color: "#ffe0b0",
        emissive: "#ffb867",
        emissiveIntensity: 0,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
    leaves = [-1, 1].map((s) => {
      const leaf = new THREE.Group();
      leaf.position.set(s * DOOR_HALF, 0, zf);
      const lw = DOOR_HALF,
        cx = -s * (lw / 2);
      box(leaf, 0.1, 2.6, 0.07, -s * 0.05, 1.3, 0, frameM);
      box(leaf, 0.1, 2.6, 0.07, -s * (lw - 0.05), 1.3, 0, frameM);
      box(leaf, lw, 0.12, 0.07, cx, 2.56, 0, frameM);
      box(leaf, lw, 0.5, 0.07, cx, 0.25, 0, frameM);
      box(leaf, lw - 0.2, 1.95, 0.03, cx, 1.47, 0, doorGlass, false);
      box(leaf, 0.04, 0.9, 0.06, -s * (lw - 0.22), 1.25, 0.08, brassM);
      cutaway.add(leaf);
      return leaf;
    });
    windowsGlass.push(doorGlass);
    // Wall lamps by the door, a mat and two potted shrubs.
    for (const s of [-1, 1]) {
      const x = s * (DOOR_HALF + 0.35);
      box(cutaway, 0.08, 0.3, 0.2, x, 2.35, zf + 0.28, brassM);
      const b = new THREE.Mesh(pendantGeo.bulb, bulbM);
      b.scale.setScalar(1.3);
      b.position.set(x, 2.25, zf + 0.42);
      cutaway.add(b);
      halo(cutaway, x, 2.25, zf + 0.45, 1.6);
      const px = s * (DOOR_HALF + 0.75);
      box(cutaway, 0.5, 0.5, 0.5, px, 0.25, zf + 0.55, S("plaster", "#b9825f"));
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1), M("#4f8a5a"));
      bush.position.set(px, 0.8, zf + 0.55);
      bush.scale.y = 1.25;
      bush.castShadow = true;
      cutaway.add(bush);
    }
    box(cutaway, 2.2, 0.03, 1, 0, 0.215, zf + 0.75, S("fabric", "#5a3a22"), false);
    doorLight = new THREE.PointLight("#ffb15c", 0, 16, 1.6);
    doorLight.position.set(0, 2.4, zf + 1.6);
    root.add(doorLight);
    // The hall's right wall: missing in the dollhouse, there when walking.
    const rightM = S("plaster", "#efe6dc");
    box(cutaway, 0.3, 3.2, d + 0.6, w / 2 + 0.2, 1.7, 0, rightM);
    for (const z of rightWindows(room).z) {
      box(cutaway, 0.05, 1.6, 2.4, w / 2 + 0.03, 1.9, z, windowM, false);
      box(cutaway, 0.2, 0.12, 2.6, w / 2 - 0.02, 1.05, z, S("wood", "#8a5a36"));
    }
    // The bar's coffee machines steam.
    for (const it of layout.items)
      if (it.kind === "decor" && it.type === "bar") {
        const a = (-(it.rot || 0) * Math.PI) / 180,
          lx = 1.6,
          lz = -0.1;
        for (let i = 0; i < 7; i++) {
          const sm = new THREE.SpriteMaterial({
              map: glow,
              color: "#ffffff",
              transparent: true,
              depthWrite: false,
              opacity: 0,
            }),
            sprite = new THREE.Sprite(sm);
          overhead.add(sprite);
          steam.push({
            sprite,
            x: it.x + Math.cos(a) * lx + Math.sin(a) * lz,
            y: 2.15,
            z: it.z - Math.sin(a) * lx + Math.cos(a) * lz,
            phase: i / 7,
          });
        }
      }
  }

  /** @type {THREE.MeshStandardMaterial[]} */
  let windowsGlass = [];
  /** The pink neon on the back wall, brighter at dusk. @type {THREE.MeshStandardMaterial | null} */
  let insideNeon = null;
  /**
   * A board's face, and where it hangs.
   * @typedef {{ face: THREE.Mesh, x: number, y: number, z: number, w: number, h: number }} BoardAt
   */
  /** The menu board. @type {BoardAt | null} */
  let menuAt = null;
  /** The location board. @type {BoardAt | null} */
  let mapAt = null;
  /** Where the café is, for the location board. @type {import("./place.js").CafeLocation | null} */
  let place = null;
  /** @type {(() => void) | null} */
  let redrawMap = null;
  /** The café's own menu on the board, or null for the house list. @type {MenuColumn[] | null} */
  let menuColumns = null;
  /** @type {(() => void) | null} */
  let redrawMenu = null;
  /** The terrace heaters' glow. @type {THREE.MeshStandardMaterial | null} */
  let heat = null;
  /** The upper storey's lit windows, brighter at dusk. @type {THREE.MeshStandardMaterial[]} */
  let upperGlass = [];
  /** The upstairs room's lamps, on bright devices. @type {THREE.PointLight[]} */
  let upperLights = [];
  /** The street's moving parts. @type {{ group: THREE.Group, update: (t: number) => void } | null} */
  let life = null;

  /**
   * The upper storey of the front: lit windows with curtains, and a balcony with flowers over the
   * sign. @param {THREE.Material} wallM @param {THREE.Material} trimM
   */
  function upperFacade(W, zf, H, wallM, trimM) {
    const top = 7.3;
    box(cutaway, W, top - H - 0.14, 0.42, 0, H + 0.14 + (top - H - 0.14) / 2, zf, wallM);
    box(cutaway, W + 0.3, 0.22, 0.62, 0, top + 0.11, zf + 0.06, trimM);
    const tex = canvasTexture(256, 320, drawLitWindow).texture,
      lit = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: "#ffffff",
        emissiveIntensity: 0.3,
        roughness: 0.3,
      });
    upperGlass.push(lit);
    // An odd count, so the balcony's door is in the middle, over the sign.
    const n = Math.max(3, Math.floor(W / 3.4)) | 1,
      sill = S("stone", "#cbbfae");
    for (let i = 0; i < n; i++) {
      const x = -W / 2 + ((i + 0.5) * W) / n;
      // The middle opens onto the balcony; the others are windows with a flower box.
      const mid = i === (n - 1) / 2,
        h = mid ? 2.15 : 1.6,
        y = mid ? H + 0.35 + h / 2 : 5.7;
      box(cutaway, 1.3, h, 0.46, x, y, zf, lit, false);
      box(cutaway, 1.5, 0.12, 0.5, x, y + h / 2 + 0.06, zf + 0.02, trimM, false);
      if (mid) continue;
      box(cutaway, 1.5, 0.08, 0.36, x, y - h / 2 - 0.04, zf + 0.24, sill);
      box(cutaway, 1.2, 0.2, 0.22, x, y - h / 2 + 0.06, zf + 0.33, S("wood", "#5a3a24"));
      for (let k = 0; k < 6; k++) {
        const b = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.11 + (k % 3) * 0.02, 0),
          M(k % 2 ? "#4d7f55" : "#c0465a"),
        );
        b.position.set(x - 0.5 + k * 0.2, y - h / 2 + 0.22, zf + 0.34);
        cutaway.add(b);
      }
    }
    // The balcony: a stone slab, iron railing and pots.
    const bw = Math.min(3.2, W / n + 0.6);
    box(cutaway, bw, 0.14, 0.9, 0, H + 0.28, zf + 0.62, sill);
    const iron = M("#1e1a17", { roughness: 0.5, metalness: 0.5 });
    box(cutaway, bw, 0.05, 0.05, 0, H + 1.33, zf + 1.04, iron);
    box(cutaway, bw, 0.04, 0.04, 0, H + 0.45, zf + 1.04, iron);
    for (let x = -bw / 2 + 0.05; x <= bw / 2; x += 0.16)
      box(cutaway, 0.025, 0.9, 0.025, x, H + 0.88, zf + 1.04, iron, false);
    for (const s of [-1, 1]) {
      box(cutaway, 0.05, 1, 0.85, (s * bw) / 2, H + 0.85, zf + 0.62, iron, false);
      box(cutaway, 0.4, 0.4, 0.4, s * (bw / 2 - 0.35), H + 0.55, zf + 0.7, S("plaster", "#b9825f"));
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), M("#4d7f55"));
      bush.position.set(s * (bw / 2 - 0.35), H + 0.95, zf + 0.7);
      bush.castShadow = true;
      cutaway.add(bush);
    }
  }

  /**
   * The ceiling with beams, warm lights, and dust in the air; with a stairwell when there is an
   * upper floor. @param {import("./model.js").Room} room
   * @param {{ x: number, z: number, a: number } | null} stair
   */
  function ceiling(room, stair) {
    const { w, d } = room,
      ceilM = S("wood", "#5a4030");
    if (stair) {
      const geo = new THREE.ExtrudeGeometry(slabShape(w, d, stair), {
        depth: 0.15,
        bevelEnabled: false,
        curveSegments: 40,
      }).rotateX(-Math.PI / 2);
      const slab = new THREE.Mesh(fit(geo, ceilM), ceilM);
      slab.position.y = 3.3;
      slab.receiveShadow = true;
      overhead.add(slab);
    } else box(overhead, w + 0.4, 0.12, d + 0.4, 0, 3.36, 0, ceilM, false);
    const beam = S("wood", "#3a2a1f"),
      hole = stair ? 1.2 : 0;
    for (let x = -w / 2 + 1; x < w / 2; x += 2.4) {
      // A beam stops either side of the stairwell.
      if (stair && Math.abs(x - stair.x) < hole) {
        const z0 = -d / 2 - 0.2,
          z1 = d / 2 + 0.2,
          a = stair.z - hole,
          b = stair.z + hole;
        if (a > z0) box(overhead, 0.18, 0.2, a - z0, x, 3.2, (z0 + a) / 2, beam, false);
        if (b < z1) box(overhead, 0.18, 0.2, z1 - b, x, 3.2, (b + z1) / 2, beam, false);
      } else box(overhead, 0.18, 0.2, d + 0.4, x, 3.2, 0, beam, false);
    }
    const n = Math.max(2, Math.min(4, Math.round((w * d) / 55)));
    roomLights = Array.from({ length: n }, (_, i) => {
      const l = new THREE.PointLight("#ffc77d", 0, Math.max(w, d) * 0.9, 1.4);
      l.position.set(-w / 2 + ((i + 0.5) * w) / n, 2.7, 0);
      root.add(l);
      return l;
    });
    const count = Math.min(320, Math.round(w * d * 1.4)),
      pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++)
      pos.set(
        [(Math.random() - 0.5) * w, 0.4 + Math.random() * 2.8, (Math.random() - 0.5) * d],
        i * 3,
      );
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    dust = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        map: glow,
        color: "#ffd9a0",
        size: 0.05,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    dust.userData.base = pos.slice();
    overhead.add(dust);
  }

  /**
   * Fairy lights along the top of the back and left walls, the menu board, paintings and a neon:
   * always there.
   * @param {import("./model.js").Room} room @param {import("./model.js").FloorLayout} layout
   */
  function walls(room, layout) {
    const { w, d } = room;
    const pts = [];
    const run = (from, to, sag) => {
      const len = from.distanceTo(to),
        n = Math.max(6, Math.round(len / 0.4));
      for (let i = 0; i <= n; i++) {
        const t = i / n,
          p = from.clone().lerp(to, t);
        p.y -= Math.sin(t * Math.PI) * sag;
        pts.push(p);
      }
    };
    const top = 3.12,
      seg = 3.2;
    for (let x = -w / 2; x < w / 2 - 0.1; x += seg)
      run(
        new THREE.Vector3(x, top, -d / 2 - 0.02),
        new THREE.Vector3(Math.min(w / 2, x + seg), top, -d / 2 - 0.02),
        0.32,
      );
    for (let z = -d / 2; z < d / 2 - 0.1; z += seg)
      run(
        new THREE.Vector3(-w / 2 - 0.02, top, z),
        new THREE.Vector3(-w / 2 - 0.02, top, Math.min(d / 2, z + seg)),
        0.32,
      );
    // None hang in front of the menu board.
    const spot = menuBoard(room),
      lit = pts.filter(
        (p) =>
          p.x > -w / 2 + 0.01 ||
          Math.abs(p.z - spot.z) > spot.w / 2 + 0.15 ||
          p.y > spot.y + spot.h / 2 + 0.16,
      );
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.04, 8, 6), fairyM, lit.length),
      m = new THREE.Matrix4();
    lit.forEach((p, i) => bulbs.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
    root.add(bulbs);
    // The menu, a chalkboard on the left wall: sharp enough to read up close where there is a GPU.
    const paint = (/** @type {CanvasRenderingContext2D} */ g, cw, ch) =>
        drawMenu(g, cw, ch, menuColumns),
      menu = rich ? canvasTexture(2048, 1084, paint) : canvasTexture(1024, 542, paint);
    redrawMenu = menu.redraw;
    whenFont(menu.redraw);
    const board = new THREE.Group();
    board.position.set(-w / 2 - 0.04, spot.y, spot.z);
    board.rotation.y = Math.PI / 2;
    box(board, spot.w + 0.16, spot.h + 0.16, 0.06, 0, 0, 0, S("wood", "#5a3a24"));
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(spot.w, spot.h),
      M("#ffffff", { map: menu.texture }),
    );
    face.position.z = 0.035;
    board.add(face);
    root.add(board);
    menuAt = { face, x: -w / 2 - 0.005, ...spot };
    // Paintings, a neon and a shelf on the walls.
    const dressing = wallDressing(room, {
      M,
      seed: Math.round(w * 7 + d * 13),
      menu: spot,
      blocked: wallBlockers(layout),
    });
    root.add(dressing.group);
    insideNeon = dressing.neon;
    // The location board, between two windows on the right wall: it sinks with that wall.
    const at = mapBoard(room);
    mapAt = null;
    redrawMap = null;
    if (at) {
      const map = canvasTexture(rich ? 2048 : 1024, rich ? 1280 : 640, (g, cw, ch) =>
        drawLocation(g, cw, ch, place),
      );
      redrawMap = map.redraw;
      whenFont(map.redraw);
      const frame = new THREE.Group();
      frame.position.set(w / 2 + 0.02, at.y, at.z);
      frame.rotation.y = -Math.PI / 2;
      box(frame, at.w + 0.14, at.h + 0.14, 0.06, 0, 0, 0, S("wood", "#3b2618"));
      const mapFace = new THREE.Mesh(
        new THREE.PlaneGeometry(at.w, at.h),
        // Lit a little from within, like a print under its lamp: the hall's warm light alone
        // tints the map orange.
        M("#ffffff", {
          map: map.texture,
          emissiveMap: map.texture,
          emissive: "#ffffff",
          emissiveIntensity: 0.35,
          roughness: 0.7,
        }),
      );
      mapFace.position.z = 0.035;
      frame.add(mapFace);
      // A small brass lamp over it.
      box(frame, 0.5, 0.05, 0.05, 0, at.h / 2 + 0.16, 0.12, brassM);
      cutaway.add(frame);
      mapAt = { face: mapFace, x: w / 2 + 0.005, ...at };
    }
  }

  const api = {
    /** Builds everything for a room; the items' own lamps come from pendant(). */
    build(/** @type {import("./model.js").FloorLayout} */ layout) {
      api.dispose();
      root = new THREE.Group();
      outdoor = new THREE.Group();
      cutaway = new THREE.Group();
      overhead = new THREE.Group();
      root.add(outdoor, cutaway, overhead);
      scene.add(root);
      windowsGlass = [windowM];
      upperGlass = [];
      upperLights = [];
      steam = [];
      sky();
      street(layout.room);
      const terrace = terraceDressing(layout, { S, bulb: fairyM });
      outdoor.add(terrace.group);
      heat = terrace.heat;
      facade(layout.room, layout);
      const stair = stairSpot(layout);
      ceiling(layout.room, stair);
      if (stair) {
        overhead.add(spiralStair(stair, { S, rich }));
        const upper = upperFloor(layout, stair, {
          M,
          S,
          rich,
          pendant: (g) => api.pendant(g),
          people: peopleMaterial(),
          litWindow: upperGlass[0],
        });
        overhead.add(upper.group);
        upperLights = upper.lights;
      }
      walls(layout.room, layout);
      api.setAmbience(ambience);
      api.show(shown);
      api.setDoor(door);
    },
    /** A lamp hanging over a table, from the ceiling; in the table's own group. */
    pendant(/** @type {THREE.Group} */ g) {
      const p = new THREE.Group(),
        low = 2.25;
      const cord = new THREE.Mesh(pendantGeo.cord, cordM);
      cord.scale.y = 3.3 - low;
      cord.position.y = (3.3 + low) / 2;
      const shade = new THREE.Mesh(pendantGeo.shade, shadeM);
      shade.position.y = low;
      const cap = new THREE.Mesh(pendantGeo.cap, brassM);
      cap.position.y = low + 0.14;
      const bulb = new THREE.Mesh(pendantGeo.bulb, bulbM);
      bulb.position.y = low - 0.1;
      p.add(cord, shade, cap, bulb);
      halo(p, 0, low - 0.12, 0, 1.3);
      // Shared geometry and materials: the table's group must not dispose of them.
      p.traverse((o) => (o.userData.shared = true));
      g.add(p);
      return p;
    },
    /** 0 is the booking view's daylight; 1 is dusk, with every lamp on. */
    setAmbience(/** @type {number} */ a) {
      ambience = a;
      bulbM.emissiveIntensity = lerp(0.3, 2.6, a);
      fairyM.emissiveIntensity = lerp(0.5, 3.2, a);
      haloM.opacity = lerp(0, 0.85, a);
      neonM.emissiveIntensity = lerp(0.7, 1.05, a);
      if (insideNeon) insideNeon.emissiveIntensity = lerp(0.9, 1.6, a);
      if (heat) heat.emissiveIntensity = lerp(0.3, 2.4, a);
      neonM.color.setScalar(lerp(1, 0.2, a));
      windowsGlass.forEach((m) => (m.emissiveIntensity = lerp(0, 0.9, a)));
      upperGlass.forEach((m) => (m.emissiveIntensity = lerp(0.25, 1.1, a)));
      // A light at zero still costs every pixel its sum, and without a GPU that slows the
      // floor plan a lot: the lamps exist only while they are on.
      [...roomLights, ...upperLights].forEach((l) => {
        l.intensity = lerp(0, 9, a);
        l.visible = a > 0;
      });
      if (doorLight) {
        doorLight.intensity = lerp(0, 11, a);
        doorLight.visible = a > 0;
      }
      if (dust) /** @type {THREE.PointsMaterial} */ (dust.material).opacity = lerp(0, 0.55, a);
      if (skyMat)
        for (const k of ["top", "mid", "low"])
          skyMat.uniforms[k].value.lerpColors(SKY.day, SKY[k], Math.min(1, a * 1.25));
    },
    /** What shows: the street, the façade and right wall (sunk by `sink`, 0 up to 1 gone), the ceiling. */
    show(/** @type {{ outdoor: boolean, sink: number, overhead: boolean }} */ s) {
      shown = { ...s };
      outdoor.visible = s.outdoor;
      cutaway.visible = s.sink < 1;
      cutaway.position.y = -s.sink * cutawayHeight;
      overhead.visible = s.overhead;
    },
    /** The parts on screen now, read from the scene itself: "street", "walls", "ceiling". */
    parts: () =>
      [
        outdoor.visible && "street",
        cutaway.visible && "walls",
        overhead.visible && "ceiling",
      ].filter(Boolean),
    /** Opens the doors, 0 shut to 1 wide open (inwards). */
    setDoor(/** @type {number} */ open) {
      door = open;
      const a = open * 1.75;
      if (leaves[0]) leaves[0].rotation.y = a;
      if (leaves[1]) leaves[1].rotation.y = -a;
    },
    /** The menu board on the left wall: its face, to tap, and its middle, size and wall (x). */
    menuBoard: () => menuAt,
    /** The location board on the right wall, like menuBoard(); null in a hall too short for one. */
    mapBoard: () => mapAt,
    /** Where the café is: drawn on the location board. */
    setLocation(/** @type {import("./place.js").CafeLocation | null} */ loc) {
      place = loc;
      redrawMap?.();
    },
    /** The café's coffees and drinks with their prices on the menu board; null for the house list. */
    setMenu(/** @type {MenuColumn[] | null} */ columns) {
      menuColumns = columns;
      redrawMenu?.();
    },
    /** The café's name on the neon sign. */
    setBrand(/** @type {string} */ name) {
      brand = (name || "کافیو").trim().slice(0, 28) || "کافیو";
      redrawSign?.();
    },
    /** Moves the dust and steam; only while the camera is inside or outside, not in the dollhouse. */
    update(/** @type {number} */ t) {
      if (life && outdoor.visible) life.update(t);
      if (dust && overhead.visible) {
        const attr = /** @type {THREE.BufferAttribute} */ (dust.geometry.getAttribute("position")),
          base = dust.userData.base,
          arr = /** @type {Float32Array} */ (attr.array);
        for (let i = 0; i < arr.length; i += 3) {
          const k = i * 0.37;
          arr[i] = base[i] + Math.sin(t * 0.21 + k) * 0.35;
          arr[i + 1] = base[i + 1] + Math.sin(t * 0.17 + k * 1.3) * 0.25;
          arr[i + 2] = base[i + 2] + Math.cos(t * 0.19 + k) * 0.35;
        }
        attr.needsUpdate = true;
      }
      for (const s of steam) {
        const p = (t / 2.6 + s.phase) % 1;
        s.sprite.position.set(s.x + Math.sin(t * 1.3 + s.phase * 9) * 0.06 * p, s.y + p * 0.9, s.z);
        s.sprite.scale.setScalar(0.12 + p * 0.45);
        s.sprite.material.opacity = Math.sin(p * Math.PI) * 0.35 * Math.max(0.35, ambience);
      }
    },
    dispose() {
      root.traverse((o) => {
        const mesh = /** @type {THREE.Mesh} */ (o);
        if (mesh.geometry && !Object.values(pendantGeo).includes(mesh.geometry))
          mesh.geometry.dispose();
        const own = [mesh.material]
          .flat()
          .filter(
            (m) => m && ![bulbM, haloM, fairyM, windowM, neonM, shadeM, brassM, cordM].includes(m),
          );
        own.forEach((m) => {
          const tex = /** @type {any} */ (m).map;
          if (tex && tex !== glow && tex !== neonM.map) tex.dispose();
          m.dispose();
        });
      });
      [...roomLights, ...upperLights].forEach((l) => l.dispose());
      doorLight?.dispose();
      roomLights = [];
      doorLight = null;
      dust = null;
      scene.remove(root);
    },
  };
  return api;
}
