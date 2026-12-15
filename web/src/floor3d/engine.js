// The 3D floor scene (three.js): the room, tables and decor of a FloorLayout, an isometric camera,
// picking and, in edit mode, dragging. Bundled on its own as /floor3d.js and loaded only on a
// café's page; the booking logic lives in view.js and talks to it through createFloor().
//
// Besides the isometric booking view (the "dollhouse"), the camera has two more: the entrance, a
// film from the street at dusk through the café's door that ends in the dollhouse as its front
// walls sink away; and walking, in first person, where tapping a table walks up to it and books it
// in the same panel. A perspective camera shoots both, and hands over to the orthographic one with
// a dolly zoom, so the switch cannot be seen.
//
// With a GPU the café is drawn rich (surfaces.js, a room's reflected light, soft shadows and shade);
// without one it keeps plain colours, so a software renderer draws no more than it did.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  DOOR_HALF,
  TYPES,
  UPSTAIRS,
  WALKER_R,
  backBarFits,
  clampPos,
  seatsOf,
  snap,
  stairSpot,
  upperObstacles,
  upperPlan,
  walkObstacles,
  walkTo,
  zoneOf,
} from "./model.js";
import { barDressing } from "./interior.js";
import { createScenery } from "./scenery.js";
import { createSurfaces, fit } from "./surfaces.js";
import { createWalker } from "./walker.js";
import { stairPath } from "./upstairs.js";
import { canvasTexture, whenFont } from "./paint.js";
import { drawGreeting } from "./greeting.js";
import {
  Kit,
  hashOf,
  peopleMaterial,
  place,
  seated,
  seeded,
  standing,
  walker as figure,
} from "./people.js";

const fa = (n) => Number(n).toLocaleString("fa-IR");
/**
 * A white-on-clear mask drawn on a small canvas, for patches of shade.
 * @param {(g: CanvasRenderingContext2D, n: number) => void} paint
 */
function shadeTexture(paint, n = 128) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  paint(g, n);
  return new THREE.CanvasTexture(c);
}
const ISO = new THREE.Vector3(26, 26, 26),
  TOP = new THREE.Vector3(0, 45, 0.01);
const EYE = 1.62,
  WALK_FOV = 74,
  /**
   * Walking, the camera follows a little behind and above the walker, who is seen from behind:
   * `back` metres back at most (less near a wall), `up` higher, and tilted down by `tilt`.
   */
  FOLLOW = { back: 2.1, up: 0.55, tilt: -0.12 },
  WALK_AMBIENCE = 0.78,
  FAR = 400;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const outCubic = (t) => 1 - Math.pow(1 - t, 3);

/**
 * A camera shot: where it looks, the direction from there to the camera, how far away it stands,
 * and how much height it frames at the point it looks at. Blending two shots blends these, so a
 * shot from far away with a narrow lens and an orthographic view frame the same.
 * @typedef {{ look: THREE.Vector3, dir: THREE.Vector3, dist: number, h: number }} Shot
 */
/** @param {THREE.Vector3} look @param {THREE.Vector3} from @param {number} fov degrees @returns {Shot} */
function shotAt(look, from, fov) {
  const off = from.clone().sub(look),
    dist = off.length();
  return { look, dir: off.normalize(), dist, h: 2 * dist * Math.tan((fov * Math.PI) / 360) };
}
/** @param {THREE.Vector3} a @param {THREE.Vector3} b @param {number} t */
function slerpDir(a, b, t) {
  const dot = Math.max(-1, Math.min(1, a.dot(b))),
    th = Math.acos(dot);
  if (th < 1e-4) return a.clone().lerp(b, t).normalize();
  const s = Math.sin(th);
  return a
    .clone()
    .multiplyScalar(Math.sin((1 - t) * th) / s)
    .addScaledVector(b, Math.sin(t * th) / s)
    .normalize();
}
/** @param {Shot} a @param {Shot} b @param {number} t @returns {Shot} */
function blendShot(a, b, t) {
  return {
    look: a.look.clone().lerp(b.look, t),
    dir: slerpDir(a.dir, b.dir, t),
    dist: Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * t),
    h: Math.exp(Math.log(a.h) + (Math.log(b.h) - Math.log(a.h)) * t),
  };
}

/**
 * @typedef {import("./model.js").FloorItem & { group?: THREE.Group,
 *   ringMat?: THREE.MeshBasicMaterial, glowMat?: THREE.MeshBasicMaterial, label?: HTMLElement,
 *   y0?: number, pulse?: boolean, party?: THREE.Mesh }} SceneItem
 */

/** @typedef {"iso" | "intro" | "move" | "walk"} View */
/**
 * @param {HTMLElement} container
 * @param {{ onPick: (item: SceneItem) => void, onEmpty: () => void,
 *   onDragEnd: (item: SceneItem, moved: boolean) => void, onView?: (view: View) => void,
 *   onMenu?: (state: string, columns: number, board: string) => void }} hooks
 */
export function createFloor(container, hooks) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // A film-like response to light: bright lamps roll off softly instead of clipping flat.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  // Without a GPU (a software renderer), shadows and a high pixel ratio cost too much: drop them.
  const gl = renderer.getContext(),
    info = gl.getExtension("WEBGL_debug_renderer_info"),
    software = /swiftshader|llvmpipe|software/i.test(
      String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : ""),
    );
  /** Pixels per CSS pixel: in the floor plan, and in the entrance and walking views. */
  const RATIO = {
    plan: software ? 1 : Math.min(devicePixelRatio, 2),
    // Without a GPU every frame of the street and the lit café costs too much at full size:
    // the moving views draw at half size, which in motion barely shows.
    moving: software ? 0.5 : Math.min(devicePixelRatio, 2),
  };
  /** @param {"plan" | "moving"} kind */
  function useRatio(kind) {
    if (renderer.getPixelRatio() === RATIO[kind]) return;
    renderer.setPixelRatio(RATIO[kind]);
    fitCam();
  }
  if (software) {
    renderer.shadowMap.enabled = false;
    renderer.setPixelRatio(1);
  }
  /**
   * With a GPU the café is drawn rich: real surfaces (wood, parquet, plaster, fabric, marble,
   * brick, stone) and the light of a room reflected in them. Without one it keeps plain colours.
   */
  const rich = !software;
  if (!rich) renderer.toneMapping = THREE.NoToneMapping;
  container.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer();
  Object.assign(labels.domElement.style, { position: "absolute", top: "0", left: "0" });
  labels.domElement.className = "floor-labels";
  labels.domElement.dir = "ltr";
  container.appendChild(labels.domElement);

  /** @type {import("./model.js").FloorLayout} */
  let layout = { room: { w: 16, d: 11, terrace: 0 }, items: [] };
  let mode = "book";
  const size = () => ({
    w: container.clientWidth || innerWidth,
    h: container.clientHeight || innerHeight,
  });

  const scene = new THREE.Scene();
  /** The walker, seen from behind by the follow camera. */
  let self = figure(seeded(11), peopleMaterial());
  self.visible = false;
  scene.add(self);
  /** Who walks: the name and gender the visitor gave, for their figure and the greeting. */
  let guest = { name: "", gender: /** @type {"male" | "female" | undefined} */ (undefined) };
  let brandName = "";
  // The greeting in a speech bubble over the host at the door, drawn on a canvas.
  const bubble = canvasTexture(1024, 300, (g, w, h) =>
    drawGreeting(g, w, h, guest.name, brandName),
  );
  whenFont(bubble.redraw);
  const bubbleM = new THREE.SpriteMaterial({
    map: bubble.texture,
    transparent: true,
    depthWrite: false,
    opacity: 0,
    toneMapped: false,
  });
  const DAY_BG = new THREE.Color("#f3ede6");
  scene.background = DAY_BG.clone();
  // Fog only far behind what the camera looks at: it hides the ground's edge at the horizon.
  const fog = new THREE.Fog("#c98a68", 45, 260);
  /** No fog in the floor plan: it would only cost every pixel there. */
  const fogOn = (on) => (scene.fog = on ? fog : null);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -200, 400);
  const persp = new THREE.PerspectiveCamera(60, 1, 0.05, 1000);
  /** The camera drawing the scene: the orthographic one in the dollhouse, else the perspective one. */
  /** @type {THREE.Camera} */
  let active = camera;
  /** @type {View} */
  let view = "iso";
  /** How strongly the floor shows tables' states: less when walking among them. */
  const statusK = () => (view === "walk" ? 0.4 : 1);
  /** The last colouring, repainted when the view changes. @type {((item: SceneItem) => any) | null} */
  let lastStyle = null;
  const frust = () => {
    const { w, h } = size(),
      span = Math.max(layout.room.w, layout.room.d + layout.room.terrace) + 6;
    return w < h ? ((span * 0.9) / (w / h)) * 0.62 : span;
  };
  function fitCam() {
    const { w, h } = size(),
      f = frust(),
      a = w / h;
    Object.assign(camera, { left: (-f * a) / 2, right: (f * a) / 2, top: f / 2, bottom: -f / 2 });
    camera.updateProjectionMatrix();
    persp.aspect = a;
    persp.updateProjectionMatrix();
    renderer.setSize(w, h);
    labels.setSize(w, h);
  }
  const homeTarget = () => new THREE.Vector3(0, 0, layout.room.terrace / 2);
  camera.position.copy(homeTarget()).add(ISO);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(homeTarget());
  Object.assign(controls, {
    enableDamping: true,
    dampingFactor: 0.08,
    minZoom: 0.6,
    maxZoom: 4,
    minPolarAngle: 0,
    maxPolarAngle: 1.2,
    screenSpacePanning: true,
  });

  const hemi = new THREE.HemisphereLight("#fff8f0", "#d9c8b5", 1.5);
  scene.add(hemi);
  // Rich: the soft light and reflections of a bright room fall on every surface, so the sky light
  // only tints. A shadowed corner then still shows its wood, and varnish and metal shine.
  /** @type {THREE.Texture | null} */
  let envMap = null;
  if (rich) {
    const pmrem = new THREE.PMREMGenerator(renderer),
      room = new RoomEnvironment();
    envMap = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    scene.environment = envMap;
  }
  const HEMI = rich ? [0.55, 0.25] : [1.5, 0.55],
    ENV = [0.55, 0.22];
  const sun = new THREE.DirectionalLight("#fff3e3", 2.0);
  sun.position.set(14, 26, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -26,
    right: 26,
    top: 26,
    bottom: -26,
    near: 1,
    far: 90,
  });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  // Soft-edged shadows, as from a sky rather than a point.
  sun.shadow.radius = 4;
  scene.add(sun);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(700, 700),
    new THREE.MeshStandardMaterial({ color: "#ebe2d8", roughness: 0.9, envMapIntensity: 0.4 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  /** @param {THREE.ColorRepresentation} c @param {object} [o] */
  const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
  const surfaces = createSurfaces({
    rich,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    onReady: () => invalidate(),
  });
  /**
   * A material of a real surface, tinted by its colour; the surface's map gives the roughness.
   * @param {import("./surfaces.js").Kind} kind @param {THREE.ColorRepresentation} c @param {object} [o]
   */
  const S = (kind, c, o = {}) =>
    surfaces.material(kind, { color: c, roughness: rich ? 1 : 0.8, ...o });
  const scenery = createScenery(scene, M, S, { rich });
  let sceneryStale = true;
  /** The lamps over the tables, shown with the ceiling. @type {THREE.Object3D[]} */
  let pendants = [];
  let overheadOn = false;

  // Daylight in the dollhouse, dusk on the street and inside: 0 to 1.
  let ambience = 0;
  const C = (c) => new THREE.Color(c);
  const LIGHT = {
    hemiSky: [C("#fff8f0"), C("#8d93c4")],
    hemiGround: [C("#d9c8b5"), C("#4a3326")],
    sun: [C("#fff3e3"), C("#ff9d5c")],
  };
  /** @param {number} a */
  function setAmbience(a) {
    ambience = a;
    hemi.intensity = HEMI[0] + (HEMI[1] - HEMI[0]) * a;
    scene.environmentIntensity = ENV[0] + (ENV[1] - ENV[0]) * a;
    hemi.color.lerpColors(LIGHT.hemiSky[0], LIGHT.hemiSky[1], a);
    hemi.groundColor.lerpColors(LIGHT.hemiGround[0], LIGHT.hemiGround[1], a);
    sun.intensity = 2 + (0.55 - 2) * a;
    sun.color.lerpColors(LIGHT.sun[0], LIGHT.sun[1], a);
    fog.color.lerpColors(DAY_BG, C("#c98a68"), a);
    scenery.setAmbience(a);
  }
  /** @param {{ outdoor: boolean, sink: number, overhead: boolean }} s */
  function showScenery(s) {
    scenery.show(s);
    overheadOn = s.overhead;
    pendants.forEach((p) => (p.visible = s.overhead));
    markParts();
  }
  /** Says on the container what surrounds the floor now, for tests and styles. */
  const markParts = () => (container.dataset.scenery = scenery.parts().join(" "));
  /** @param {THREE.Group | null} g */
  function disposeGroup(g) {
    if (!g) return;
    /** @type {THREE.Object3D[]} */
    const css = [];
    g.traverse((o) => {
      if (/** @type {any} */ (o).isCSS2DObject) css.push(o);
      if (o.userData.shared) return;
      const mesh = /** @type {THREE.Mesh} */ (o);
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) [mesh.material].flat().forEach((m) => m.dispose());
    });
    css.forEach((o) => o.parent?.remove(o));
    scene.remove(g);
  }
  /** @param {THREE.Group} g @param {THREE.Material} mat */
  function box(g, w, h, d, x, y, z, mat, cast = true) {
    const m = new THREE.Mesh(fit(new THREE.BoxGeometry(w, h, d), mat), mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
    return m;
  }
  /** @param {THREE.Group} g @param {string} text */
  function zlabel(g, text, x, z) {
    const el = document.createElement("div");
    el.className = "zlabel";
    el.dir = "rtl";
    el.textContent = text;
    const o = new CSS2DObject(el);
    o.position.set(x, 0.3, z);
    g.add(o);
  }

  // Contact shade: the dark patch a table or a plant holds over the floor, and the dusk where floor
  // meets wall. Light the room's own things block, which plain lighting misses, and which keeps
  // them from looking pasted on the floor.
  const shadeTex = {
    round: shadeTexture((g, n) => {
      const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      grad.addColorStop(0, "#fff");
      grad.addColorStop(0.45, "rgba(255,255,255,0.75)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, n, n);
    }),
    square: shadeTexture((g, n) => {
      g.filter = `blur(${n / 10}px)`;
      g.fillStyle = "#fff";
      g.fillRect(n * 0.22, n * 0.22, n * 0.56, n * 0.56);
    }),
    edge: shadeTexture((g, n) => {
      const grad = g.createLinearGradient(0, 0, 0, n);
      grad.addColorStop(0, "#fff");
      grad.addColorStop(0.3, "rgba(255,255,255,0.45)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, n, n);
    }),
  };
  /**
   * A patch of shade, flat on the floor unless `geo` is turned otherwise.
   * @param {THREE.Group} g @param {THREE.BufferGeometry} geo @param {keyof typeof shadeTex} kind
   */
  function shade(g, geo, kind, strength, x, y, z) {
    // Without a GPU every see-through layer costs its whole area again: the plain look goes without.
    if (!rich) {
      geo.dispose();
      return null;
    }
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: "#1d130c",
        alphaMap: shadeTex[kind],
        transparent: true,
        opacity: strength,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    m.position.set(x, y, z);
    m.renderOrder = -1;
    g.add(m);
    return m;
  }
  /** Shade lying on the floor, `w` by `d`. */
  const floorShade = (g, w, d, kind, strength, x, y, z) =>
    shade(g, new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), kind, strength, x, y, z);

  /**
   * A box with softened edges, as furniture has; a plain box without a GPU, where every extra
   * vertex counts.
   */
  const roundedBox = (w, h, d, segments, radius) =>
    rich ? new RoundedBoxGeometry(w, h, d, segments, radius) : new THREE.BoxGeometry(w, h, d);

  /** @type {THREE.Group | null} */
  let roomG = null;
  /** @type {THREE.GridHelper | null} */
  let grid = null;
  function buildRoom() {
    scenery.build(layout);
    sceneryStale = false;
    markParts();
    disposeGroup(roomG);
    const g = (roomG = new THREE.Group());
    scene.add(g);
    const { w, d, terrace } = layout.room;
    box(g, w + 0.4, 0.2, d + 0.4, 0, 0.1, 0, rich ? S("parquet", "#c79f7b") : M("#d9b48c"), false);
    if (!rich)
      for (let x = -w / 2; x < w / 2; x += 1.2)
        box(g, 0.03, 0.01, d + 0.2, x, 0.205, 0, M("#c49a6f"), false);
    const wallM = S("plaster", "#f7f1ea");
    box(g, w + 0.4, 3.2, 0.3, 0, 1.7, -d / 2 - 0.2, wallM);
    box(g, 0.3, 3.2, d + 0.6, -w / 2 - 0.2, 1.7, 0, wallM);
    // Skirting along the walls, and the dusk where they meet the floor.
    const skirtM = S("wood", "#5e3f2b");
    box(g, w + 0.1, 0.12, 0.04, 0, 0.26, -d / 2 - 0.03, skirtM, false);
    box(g, 0.04, 0.12, d + 0.1, -w / 2 - 0.03, 0.26, 0, skirtM, false);
    const ao = 0.3;
    floorShade(g, w, 1.1, "edge", ao, 0, 0.203, -d / 2 + 0.5);
    shade(
      g,
      new THREE.PlaneGeometry(d, 1.1).rotateX(-Math.PI / 2).rotateY(Math.PI / 2),
      "edge",
      ao,
      -w / 2 + 0.5,
      0.203,
      0,
    );
    shade(
      g,
      new THREE.PlaneGeometry(w, 0.9).rotateZ(Math.PI),
      "edge",
      ao * 0.6,
      0,
      0.65,
      -d / 2 - 0.045,
    );
    shade(
      g,
      new THREE.PlaneGeometry(d, 0.9).rotateZ(Math.PI).rotateY(Math.PI / 2),
      "edge",
      ao * 0.6,
      -w / 2 - 0.045,
      0.65,
      0,
    );
    const glass = new THREE.MeshStandardMaterial({
      color: "#bcd7e6",
      roughness: 0.1,
      metalness: 0.2,
      transparent: true,
      opacity: 0.75,
    });
    const nWin = Math.max(1, Math.floor(w / 6));
    for (let i = 0; i < nWin; i++) {
      const x = -w / 2 + (i + 0.5) * (w / nWin) - 1;
      box(g, 3, 1.6, 0.05, x, 1.9, -d / 2 - 0.03, glass, false);
      box(g, 3.2, 0.12, 0.2, x, 1.05, -d / 2 + 0.02, S("wood", "#8a5a36"));
    }
    if (terrace > 0) {
      box(
        g,
        w + 0.4,
        0.14,
        terrace + 0.6,
        0,
        0.07,
        d / 2 + terrace / 2 + 0.3,
        rich ? S("stone", "#e0d8cd") : M("#e3dbd1"),
        false,
      );
      if (!rich)
        for (let x = -w / 2; x <= w / 2; x += 2)
          box(
            g,
            0.04,
            0.01,
            terrace + 0.4,
            x,
            0.145,
            d / 2 + terrace / 2 + 0.3,
            M("#d3c8bb"),
            false,
          );
      const half = (w - 3) / 2,
        lowM = S("plaster", "#efe6dc"),
        gl = new THREE.MeshStandardMaterial({
          color: "#d6e6ee",
          transparent: true,
          opacity: 0.28,
          roughness: 0.1,
        });
      [-1, 1].forEach((s) => {
        const cx = s * (1.5 + half / 2);
        box(g, half, 0.6, 0.25, cx, 0.5, d / 2 + 0.2, lowM);
        box(g, half, 1.6, 0.05, cx, 1.6, d / 2 + 0.2, gl, false);
      });
      for (let x = -w / 2 + 1; x <= w / 2 - 1; x += 2.2) {
        // A way in from the street, in line with the door.
        if (Math.abs(x) < 1.4) continue;
        box(g, 1.6, 0.5, 0.5, x, 0.4, d / 2 + terrace + 0.3, S("wood", "#8d6a4c"));
        const hedge = new THREE.Mesh(
          new THREE.SphereGeometry(0.45, 12, 10),
          M("#4d7f55", { roughness: 0.9 }),
        );
        hedge.castShadow = true;
        hedge.position.set(x, 0.8, d / 2 + terrace + 0.3);
        hedge.scale.set(1.6, 0.7, 0.9);
        g.add(hedge);
      }
      zlabel(g, "تراس", -w / 2 + 1.5, d / 2 + 1);
    }
    zlabel(g, "سالن اصلی", w / 2 - 3, d / 2 - 1.2);
    const span = Math.max(w, d + terrace) + 4;
    grid = new THREE.GridHelper(span, span * 2, "#c9a988", "#e2cdb6");
    grid.position.set(0, 0.23, terrace / 2);
    grid.visible = mode === "edit";
    const gridMat = /** @type {THREE.Material} */ (grid.material);
    gridMat.transparent = true;
    gridMat.opacity = 0.45;
    g.add(grid);
  }

  /** @type {THREE.Group | null} */
  let itemsG = null;
  /** @type {THREE.Object3D[]} */
  const pickables = [];
  /** @param {SceneItem} it @param {THREE.Group} g @param {THREE.BufferGeometry} geo @param {THREE.Material} m */
  function part(it, g, geo, m, x, y, z, ry = 0) {
    const o = new THREE.Mesh(fit(geo, m), m);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    o.castShadow = true;
    o.receiveShadow = true;
    o.userData.item = it;
    g.add(o);
    pickables.push(o);
    return o;
  }
  /** @param {SceneItem} it */
  function addDecor(it) {
    const g = new THREE.Group();
    g.position.set(it.x, 0, it.z);
    g.rotation.y = (-it.rot * Math.PI) / 180;
    it.group = g;
    /** @param {THREE.ColorRepresentation} c @param {import("./surfaces.js").Kind} [kind] @param {object} [o] */
    const mat = (c, kind, o = {}) => (kind ? S(kind, c, o) : M(c, o));
    const metal = mat("#2b2622", undefined, { metalness: 0.75, roughness: 0.35 });
    if (it.type === "vip") {
      const w = it.w || 6,
        d = it.d || 6;
      part(it, g, roundedBox(w, 0.14, d, 2, 0.04), mat("#7d5236", "wood"), 0, 0.27, 0);
      part(
        it,
        g,
        new THREE.BoxGeometry(w - 1, 0.02, d - 1.2),
        mat("#8e3b34", "fabric"),
        0,
        0.35,
        0,
      );
      zlabel(g, "VIP", 0, d / 2 + 0.5);
    } else if (it.type === "bar") {
      floorShade(g, 7.6, 2.6, "square", 0.32, 0, 0.215, 0.1);
      part(it, g, new THREE.BoxGeometry(6.4, 1.1, 1.1), mat("#5b3a26", "wood"), 0, 0.75, 0);
      part(
        it,
        g,
        roundedBox(6.6, 0.08, 1.3, 2, 0.03),
        mat("#ece6de", "marble", { roughness: rich ? 1 : 0.3 }),
        0,
        1.34,
        0,
      );
      part(
        it,
        g,
        roundedBox(1, 0.7, 0.6, 2, 0.06),
        mat(
          "#e3e6ea",
          undefined,
          rich
            ? { metalness: 0.65, roughness: 0.28, envMapIntensity: 2 }
            : { metalness: 0.3, roughness: 0.3 },
        ),
        1.6,
        1.73,
        -0.1,
      );
      // The barista, behind the counter by the coffee machine.
      const barista = new THREE.Mesh(
        standing(seeded(hashOf(`bar${it.x},${it.z}`)), { apron: "#3b2a20" }).geometry(),
        peopleMaterial(),
      );
      barista.position.set(0.9, 0.21, -0.85);
      barista.castShadow = true;
      g.add(barista);
      // The pastry case, and the back counter with its shelves where there is room for them.
      g.add(
        barDressing({
          M,
          S,
          rich,
          backBar: backBarFits(layout, it),
          seed: hashOf(`${it.x},${it.z}`),
        }),
      );
      const leather = mat("#3a2a20", undefined, { roughness: 0.55 });
      for (let i = 0; i < 4; i++) {
        part(
          it,
          g,
          new THREE.CylinderGeometry(0.25, 0.25, 0.1, 24),
          leather,
          -2.2 + i * 1.5,
          0.95,
          1,
        );
        part(
          it,
          g,
          new THREE.CylinderGeometry(0.04, 0.04, 0.8, 10),
          metal,
          -2.2 + i * 1.5,
          0.55,
          1,
        );
        if (rich)
          part(
            it,
            g,
            new THREE.TorusGeometry(0.18, 0.015, 6, 24).rotateX(Math.PI / 2),
            metal,
            -2.2 + i * 1.5,
            0.45,
            1,
          );
      }
    } else {
      floorShade(g, 1.5, 1.5, "round", 0.4, 0, 0.215, 0);
      part(
        it,
        g,
        new THREE.CylinderGeometry(0.32, 0.25, 0.5, 24),
        mat("#b9825f", "plaster"),
        0,
        0.45,
        0,
      );
      part(
        it,
        g,
        new THREE.SphereGeometry(0.55, 16, 12),
        mat("#4d7f55", undefined, { roughness: 0.9 }),
        0,
        1.05,
        0,
      ).scale.y = 1.3;
    }
    const r =
      it.type === "vip" ? Math.max(it.w || 6, it.d || 6) / 2 + 0.3 : it.type === "bar" ? 3.6 : 0.8;
    it.ringMat = new THREE.MeshBasicMaterial({
      color: "#7a4b2a",
      transparent: true,
      opacity: 0,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.12, r, 48), it.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.4;
    g.add(ring);
    itemsG?.add(g);
  }
  /** @param {SceneItem} t */
  function addTable(t) {
    const g = new THREE.Group();
    g.position.set(t.x, 0, t.z);
    g.rotation.y = (-t.rot * Math.PI) / 180;
    const zn = zoneOf(layout, t),
      seats = seatsOf(t);
    /** @param {THREE.ColorRepresentation} c @param {import("./surfaces.js").Kind} [kind] @param {object} [o] */
    const mat = (c, kind, o = {}) => (kind ? S(kind, c, o) : M(c, o));
    const y0 = zn === "vip" ? 0.35 : zn === "terrace" ? 0.14 : 0.21;
    const wood = mat("#a06c47", "wood"),
      dark = mat("#2b2622", undefined, { metalness: 0.7, roughness: 0.35 }),
      seat = mat(zn === "vip" ? "#4f3560" : zn === "terrace" ? "#e4dccf" : "#c8a888", "fabric");
    const shape = t.type.replace(/\d/g, "");
    let ringGeo, glowGeo;
    if (shape === "round") {
      const r = seats > 2 ? 1.55 : 1.25;
      ringGeo = new THREE.RingGeometry(r, r + 0.2, 40);
      glowGeo = new THREE.CircleGeometry(r, 40);
    } else {
      const w = shape === "long" ? 3.9 : shape === "booth" ? 3.4 : 2.7,
        d = shape === "long" ? 2.6 : shape === "booth" ? (seats > 4 ? 3.8 : 3) : 2.7,
        s = new THREE.Shape(),
        hole = new THREE.Path(),
        i = 0.18;
      s.moveTo(-w / 2, -d / 2);
      s.lineTo(w / 2, -d / 2);
      s.lineTo(w / 2, d / 2);
      s.lineTo(-w / 2, d / 2);
      s.lineTo(-w / 2, -d / 2);
      hole.moveTo(-w / 2 + i, -d / 2 + i);
      hole.lineTo(-w / 2 + i, d / 2 - i);
      hole.lineTo(w / 2 - i, d / 2 - i);
      hole.lineTo(w / 2 - i, -d / 2 + i);
      hole.lineTo(-w / 2 + i, -d / 2 + i);
      s.holes.push(hole);
      ringGeo = new THREE.ShapeGeometry(s);
      glowGeo = new THREE.PlaneGeometry(w - 0.2, d - 0.2);
    }
    t.ringMat = new THREE.MeshBasicMaterial({
      color: "#2fb87b",
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(ringGeo, t.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = y0 + 0.02;
    g.add(ring);
    t.glowMat = new THREE.MeshBasicMaterial({
      color: "#2fb87b",
      transparent: true,
      opacity: 0.12,
      toneMapped: false,
    });
    const glow = new THREE.Mesh(glowGeo, t.glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = y0 + 0.015;
    g.add(glow);
    /** @param {THREE.BufferGeometry} geo @param {THREE.Material} m */
    const P = (geo, m, x, y, z, ry = 0) => part(t, g, geo, m, x, y0 + y, z, ry);
    /** Where guests sit: the seat's centre, its turn, and the seat's and table's heights. */
    /** @type {{ x: number, z: number, ry: number, seat: number, table: number }[]} */
    const places = [];
    const chair = (x, z, ry) => {
      places.push({ x, z, ry, seat: 0.53, table: 0.25 });
      P(roundedBox(0.55, 0.1, 0.55, 2, 0.04), seat, x, 0.48, z, ry);
      const b = new THREE.Vector3(0, 0, -0.25).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      P(roundedBox(0.55, 0.55, 0.08, 2, 0.035), seat, x + b.x, 0.78, z + b.z, ry);
      P(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 10), dark, x, 0.23, z, 0);
      if (rich) P(new THREE.CylinderGeometry(0.2, 0.22, 0.02, 20), dark, x, 0.01, z, 0);
    };
    // The shade of the whole set on the floor.
    const strength = 0.26;
    if (shape === "round") {
      const r = seats > 2 ? 1.55 : 1.25;
      floorShade(g, r * 2.3, r * 2.3, "round", strength, 0, y0 + 0.004, 0);
    } else {
      const w = shape === "long" ? 3.9 : shape === "booth" ? 3.4 : 2.7,
        d = shape === "long" ? 2.6 : shape === "booth" ? (seats > 4 ? 3.8 : 3) : 2.7;
      floorShade(g, w * 1.25, d * 1.25, "square", strength, 0, y0 + 0.004, 0);
    }
    if (shape === "round") {
      const r = seats > 2 ? 0.75 : 0.55;
      P(new THREE.CylinderGeometry(r, r, 0.06, 48), wood, 0, 0.78, 0);
      P(new THREE.CylinderGeometry(0.05, 0.05, 0.72, 12), dark, 0, 0.39, 0);
      if (rich) P(new THREE.CylinderGeometry(0.28, 0.32, 0.04, 24), dark, 0, 0.02, 0);
      for (let i = 0; i < seats; i++) {
        const a = (i / seats) * Math.PI * 2 + (seats === 2 ? Math.PI / 2 : Math.PI / 4),
          cr = r + 0.45;
        chair(Math.cos(a) * cr, Math.sin(a) * cr, -a - Math.PI / 2);
      }
      if (zn === "terrace" && seats > 2) {
        P(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 8), dark, 0, 1.6, 0);
        P(
          new THREE.ConeGeometry(1.7, 0.6, 16, 1, true),
          mat("#efe5d4", "fabric", { side: THREE.DoubleSide }),
          0,
          2.8,
          0,
        );
      }
    } else if (shape === "square") {
      P(roundedBox(1.3, 0.06, 1.3, 2, 0.025), wood, 0, 0.78, 0);
      [
        [-0.5, -0.5],
        [0.5, -0.5],
        [-0.5, 0.5],
        [0.5, 0.5],
      ].forEach(([a, b]) => P(new THREE.BoxGeometry(0.06, 0.75, 0.06), dark, a, 0.38, b));
      chair(0, -1.05, 0);
      chair(0, 1.05, Math.PI);
      chair(-1.05, 0, Math.PI / 2);
      chair(1.05, 0, -Math.PI / 2);
    } else if (shape === "long") {
      P(roundedBox(2.8, 0.06, 1.2, 2, 0.025), wood, 0, 0.78, 0);
      [
        [-1.3, -0.5],
        [1.3, -0.5],
        [-1.3, 0.5],
        [1.3, 0.5],
      ].forEach(([a, b]) => P(new THREE.BoxGeometry(0.06, 0.75, 0.06), dark, a, 0.38, b));
      [-0.9, 0, 0.9].forEach((x) => {
        chair(x, -1, 0);
        chair(x, 1, Math.PI);
      });
    } else {
      const len = seats > 4 ? 2.8 : 2,
        off = (len + 0.6) / 2 + 0.1;
      P(roundedBox(1.1, 0.06, len - 0.3, 2, 0.025), wood, 0.2, 0.74, 0);
      const along = len > 2 ? [-0.5, 0.5] : [-0.35, 0.35];
      for (const z of along)
        places.push({ x: -0.82, z, ry: Math.PI / 2, seat: 0.455, table: 0.31 });
      for (const x of [-0.35, 0.45]) {
        places.push({ x, z: off - 0.12, ry: Math.PI, seat: 0.455, table: 0.31 });
        if (seats > 4) places.push({ x, z: -off + 0.12, ry: 0, seat: 0.455, table: 0.31 });
      }
      P(new THREE.BoxGeometry(0.08, 0.7, 0.08), dark, 0.2, 0.37, 0);
      P(roundedBox(0.8, 0.45, len + 0.6, 3, 0.08), seat, -0.95, 0.23, 0);
      P(roundedBox(0.25, 0.9, len + 0.6, 3, 0.08), seat, -1.35, 0.55, 0);
      P(roundedBox(len > 2 ? 2.3 : 1.7, 0.45, 0.7, 3, 0.08), seat, 0, 0.23, off);
      if (seats > 4) P(roundedBox(2.3, 0.45, 0.7, 3, 0.08), seat, 0, 0.23, -off);
    }
    // Guests at a booked table, with their cups; shown only while it is booked.
    if (places.length) {
      const r = seeded(hashOf(t.id || t.name || "t")),
        kit = new Kit();
      for (const p of places.slice(0, seats)) {
        const at = place(p.x, y0 + p.seat, p.z, p.ry);
        kit.merge(seated(r, p.seat, p.table), at);
        const fx = Math.sin(p.ry),
          fz = Math.cos(p.ry),
          top = y0 + p.seat + p.table + 0.03,
          cx = p.x + fx * 0.55,
          cz = p.z + fz * 0.55;
        kit.add(
          new THREE.CylinderGeometry(0.075, 0.06, 0.012, 16),
          "#f4efe7",
          place(cx, top + 0.006, cz),
        );
        kit.add(
          new THREE.CylinderGeometry(0.042, 0.034, 0.085, 14),
          r() < 0.5 ? "#f4efe7" : "#2d3a4a",
          place(cx, top + 0.055, cz),
        );
        kit.add(
          new THREE.CylinderGeometry(0.036, 0.036, 0.004, 14),
          "#6b3f22",
          place(cx, top + 0.098, cz),
        );
      }
      const party = new THREE.Mesh(kit.geometry(), peopleMaterial());
      party.castShadow = true;
      party.receiveShadow = true;
      party.visible = false;
      party.userData.item = t;
      g.add(party);
      pickables.push(party);
      t.party = party;
    }
    // A lamp over every table under the roof; seen only from inside.
    if (zn !== "terrace") {
      const lamp = scenery.pendant(g);
      lamp.visible = overheadOn;
      pendants.push(lamp);
    }
    // The label is a real button: customers can tap it as well as the table.
    const el = document.createElement("button");
    el.type = "button";
    el.className = "tlabel";
    el.dir = "rtl";
    el.dataset.table = t.id;
    const dot = document.createElement("i"),
      name = document.createElement("span");
    name.textContent = t.name || "";
    const count = document.createElement("small");
    count.textContent = `${fa(seats)} نفر`;
    el.append(dot, name, count);
    el.setAttribute(
      "aria-label",
      `${/^میز/.test(t.name || "") ? t.name : `میز ${t.name}`}، ${fa(seats)} نفره`,
    );
    el.addEventListener("click", () => hooks.onPick(t));
    const lo = new CSS2DObject(el);
    lo.userData.y0 = y0;
    lo.userData.y = y0 + 2.1 + (zn === "terrace" && seats > 2 ? 1.3 : 0);
    lo.position.set(0, view === "walk" ? y0 + 1.25 : lo.userData.y, 0);
    g.add(lo);
    labelObjs.push(lo);
    t.label = el;
    t.group = g;
    t.y0 = y0;
    itemsG?.add(g);
  }
  /** @type {CSS2DObject[]} */
  let labelObjs = [];
  /** @type {{ x: number, z: number, r: number }[]} */
  let obstacles = [];
  /** The spiral stair, if the hall has room for one, and what stands upstairs. */
  /** @type {{ x: number, z: number, a: number } | null} */
  let stair = null;
  /** @type {{ x: number, z: number, r: number }[]} */
  let upperObs = [];
  function buildItems() {
    disposeGroup(itemsG);
    itemsG = new THREE.Group();
    scene.add(itemsG);
    pickables.length = 0;
    pendants = [];
    labelObjs = [];
    layout.items.forEach((it) => (it.kind === "table" ? addTable(it) : addDecor(it)));
    obstacles = walkObstacles(layout);
    const before = JSON.stringify(stair);
    stair = stairSpot(layout);
    // A new floor while walking upstairs or on the stair: back down to the door.
    if (view === "walk" && (me.level || climb) && JSON.stringify(stair) !== before) {
      climb = null;
      dropGoal();
      Object.assign(me, startSpot(), { level: 0, lift: 0, vx: 0, vz: 0 });
      labels.domElement.classList.remove("hide");
      placeWalker();
    }
    upperObs = stair ? upperObstacles(upperPlan(layout, stair), stair) : [];
    placeHost();
    sceneryStale = true;
  }
  /**
   * The host who greets each visitor just inside the door, to one side of it: where no table, plant
   * or bar stands. None in a hall with no room by the door.
   * @type {{ x: number, z: number, bubble: THREE.Sprite } | null}
   */
  let host = null;
  let greetK = 0,
    greetUntil = 0,
    /** Whether a film walking in through the doors is playing, so the host greets. */
    greetFilm = false;
  function placeHost() {
    const { w, d } = layout.room,
      start = startSpot(),
      // A little ahead of where the walk begins and to one side, so the newcomer sees the host
      // as they come in; failing that, beside the door.
      ahead = [2.6, 3.4].flatMap((dz) =>
        [0.9, -0.9, 1.6, -1.6].map((dx) => ({ x: start.x + dx, z: start.z - dz })),
      ),
      byDoor = [DOOR_HALF + 0.8, -(DOOR_HALF + 0.8), DOOR_HALF + 1.7, -(DOOR_HALF + 1.7)].map(
        (x) => ({ x, z: d / 2 - 0.85 }),
      ),
      spot = [...ahead, ...byDoor].find(
        (p) =>
          Math.abs(p.x) < w / 2 - 0.5 &&
          Math.abs(p.z) < d / 2 - 0.5 &&
          obstacles.every((o) => Math.hypot(p.x - o.x, p.z - o.z) > o.r + 0.75),
      );
    host = null;
    if (!spot || !itemsG) return;
    const g = new THREE.Group(),
      body = new THREE.Mesh(
        standing(seeded(29), { apron: "#7a4b2a" }).geometry(),
        peopleMaterial(),
      );
    body.castShadow = true;
    g.add(body);
    g.position.set(spot.x, 0, spot.z);
    // Facing the doorway, to greet whoever comes in.
    g.rotation.y = Math.atan2(-spot.x, d / 2 - spot.z + 0.6);
    const sprite = new THREE.Sprite(bubbleM);
    sprite.scale.set(1.9, 1.9 * (300 / 1024), 1);
    sprite.position.set(spot.x, 2.32, spot.z);
    sprite.renderOrder = 5;
    sprite.visible = false;
    // Shared: the group's disposal must leave the bubble's material and texture alone.
    sprite.userData.shared = true;
    itemsG.add(g, sprite);
    obstacles.push({ x: spot.x, z: spot.z, r: 0.35 });
    host = { x: spot.x, z: spot.z, bubble: sprite };
  }
  /** Shows the greeting while walking in, for a while after, and whenever the walker is near. */
  function greetStep(/** @type {number} */ dt) {
    if (!host) return;
    const cam = persp.position;
    let want = false;
    if (view === "walk")
      want =
        !me.level &&
        !menuView &&
        (now() < greetUntil || Math.hypot(me.x - host.x, me.z - host.z) < 2.6);
    else if (greetFilm) want = underRoof(cam) && Math.hypot(cam.x - host.x, cam.z - host.z) < 11;
    const k = greetK + ((want ? 1 : 0) - greetK) * (1 - Math.exp(-dt * 6));
    if (Math.abs(k - greetK) < 1e-3 && !want && greetK < 0.01) {
      host.bubble.visible = false;
      return;
    }
    greetK = k;
    bubbleM.opacity = k;
    host.bubble.visible = k > 0.01;
    host.bubble.position.y = 2.32 + Math.sin(now() * 2.2) * 0.025 + (1 - k) * 0.12;
    invalid = true;
  }
  /** Labels stand above the tables in the dollhouse, and low, like table cards, when walking. */
  function placeLabels() {
    for (const lo of labelObjs) {
      lo.position.y = view === "walk" ? lo.userData.y0 + 1.25 : lo.userData.y;
      lo.visible = true;
    }
  }

  // The pin over the chosen table.
  const pin = new THREE.Group(),
    pinM = M("#7a4b2a", { roughness: 0.4 });
  const pc = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.7, 16), pinM);
  pc.rotation.x = Math.PI;
  pc.position.y = 0.35;
  const ps = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), pinM);
  ps.position.y = 0.85;
  const pd = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 12, 10),
    new THREE.MeshBasicMaterial({ color: "#fff" }),
  );
  pd.position.set(0, 0.85, 0.25);
  pin.add(pc, ps, pd);
  pin.visible = false;
  let pinOn = false;
  scene.add(pin);

  /** @type {{ target: THREE.Vector3, off: THREE.Vector3, zoom: number } | null} */
  let fly = null;
  const isMobile = () => size().w <= 760;

  // Picking and dragging.
  const ray = new THREE.Raycaster(),
    mv = new THREE.Vector2(),
    floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  /** @type {number[] | null} */
  let down = null;
  /** @type {{ it: SceneItem, ox: number, oz: number, moved: boolean } | null} */
  let drag = null;
  const setMv = (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    mv.set(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mv, active);
  };
  /** @returns {SceneItem | undefined} */
  const hitItem = () => ray.intersectObjects(pickables, false)[0]?.object.userData.item;
  const el = renderer.domElement;
  // Capture: runs before OrbitControls, so the camera stays put while an item is dragged.
  el.addEventListener(
    "pointerdown",
    (e) => {
      down = [e.clientX, e.clientY];
      // A tap during the walk in from the street steps straight in, and only that.
      if (view === "move" && tween?.skippable) {
        tween.t0 = -Infinity;
        down = null;
        return;
      }
      if (mode !== "edit" || view !== "iso") return;
      setMv(e);
      const it = hitItem();
      if (!it) return;
      const p = new THREE.Vector3();
      ray.ray.intersectPlane(floorPlane, p);
      drag = { it, ox: it.x - p.x, oz: it.z - p.z, moved: false };
      controls.enabled = false;
      el.setPointerCapture(e.pointerId);
    },
    { capture: true },
  );
  el.addEventListener("pointermove", (e) => {
    setMv(e);
    if (drag && down) {
      const p = new THREE.Vector3();
      if (!ray.ray.intersectPlane(floorPlane, p)) return;
      drag.it.x = snap(p.x + drag.ox);
      drag.it.z = snap(p.z + drag.oz);
      clampPos(layout, drag.it);
      drag.it.group?.position.set(drag.it.x, 0, drag.it.z);
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) drag.moved = true;
      return;
    }
    if (e.pointerType === "mouse" && (view === "iso" || view === "walk"))
      el.style.cursor =
        (view === "iso" || tablesHere()) && hitItem()
          ? mode === "edit"
            ? "move"
            : "pointer"
          : walker.dragging()
            ? "grabbing"
            : "grab";
  });
  el.addEventListener("pointerup", (e) => {
    if (drag) {
      const { it, moved } = drag;
      drag = null;
      controls.enabled = true;
      hooks.onDragEnd(it, moved);
      return;
    }
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    down = null;
    if (view !== "iso" && view !== "walk") return;
    setMv(e);
    // Reading the menu: a tap at either side of a narrow screen moves to the column there.
    if (view === "walk" && menuView) {
      const r = el.getBoundingClientRect(),
        at = (e.clientX - r.left) / r.width;
      if (menuView.open && at < 0.25) menuColumn(1);
      else if (menuView.open && at > 0.75) menuColumn(-1);
      return;
    }
    // Walking, a tap on a table books it; on the menu board, opens it; anywhere else, the
    // walker goes there.
    const it = view === "iso" || tablesHere() ? hitItem() : undefined,
      onBoard =
        view === "walk" && tablesHere()
          ? /** @type {const} */ (["menu", "map"])
              .map((kind) => {
                const b = boardOf(kind),
                  hit = b && ray.intersectObject(b.face, false)[0];
                return hit && hit.distance < 9 ? { kind, d: hit.distance } : null;
              })
              .filter((x) => x !== null)
              .sort((a, b) => a.d - b.d)[0]
          : undefined;
    if (it && (mode === "edit" || it.kind === "table")) hooks.onPick(it);
    else if (onBoard) {
      hooks.onEmpty();
      openMenu(true, onBoard.kind);
    } else {
      hooks.onEmpty();
      if (view === "walk") walkToward(ray.ray);
    }
  });
  controls.addEventListener("start", () => (fly = null));
  const onResize = () => {
    fitCam();
    invalid = true;
  };
  addEventListener("resize", onResize);

  let frame = 0,
    stopped = false;
  const now = () => performance.now() / 1000;
  // Drawn on demand: on camera moves, flights, drags and changes; the pulse of free tables and the
  // turning pin are drawn about ten times a second. An idle floor costs little battery or CPU.
  // The entrance and walking views draw every frame. Those who ask for less motion get a steady
  // glow and a still pin, and an idle floor is not drawn again at all.
  const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let invalid = true,
    lastAmbient = 0,
    lastFrame = now();
  const invalidate = () => (invalid = true);
  controls.addEventListener("change", invalidate);

  /* ---------------------------------------------------------------- views */

  const walker = createWalker(el, container);
  /** @param {View} next */
  function setView(next) {
    if (view === next) return;
    view = next;
    container.dataset.view = next;
    if (next !== "walk") {
      menuView = null;
      setMenuState("");
      self.visible = false;
    }
    controls.enabled = next === "iso";
    walker.enable(next === "walk");
    if (next !== "iso") fly = null;
    placeLabels();
    // Walking, the floor's colours only hint at a table's state: its label says it.
    if (lastStyle) api.paint(lastStyle);
    hooks.onView?.(next);
  }
  container.dataset.view = view;

  /** @param {Shot} s */
  function applyShot(s) {
    persp.position.copy(s.look).addScaledVector(s.dir, s.dist);
    persp.up.set(0, 1, 0);
    persp.lookAt(s.look);
    persp.fov = (2 * Math.atan(s.h / (2 * s.dist)) * 180) / Math.PI;
    persp.near = Math.max(0.05, s.dist - 80);
    persp.far = s.dist + 900;
    persp.updateProjectionMatrix();
    fog.near = s.dist + 45;
    fog.far = s.dist + 260;
  }
  /** The dollhouse as a shot, from so far away that perspective all but vanishes. @param {boolean} [top] */
  const isoShot = (top = false) => ({
    look: homeTarget(),
    dir: (top ? TOP : ISO).clone().normalize(),
    dist: FAR,
    h: frust(),
  });
  /** Where the orthographic camera is now, as a shot. @returns {Shot} */
  const orthoShot = () => ({
    look: controls.target.clone(),
    dir: camera.position.clone().sub(controls.target).normalize(),
    dist: FAR,
    h: (camera.top - camera.bottom) / camera.zoom,
  });
  /** The perspective camera's current shot. @returns {Shot} */
  function perspShot() {
    const fwd = new THREE.Vector3();
    persp.getWorldDirection(fwd);
    return shotAt(
      persp.position.clone().addScaledVector(fwd, 4),
      persp.position.clone(),
      persp.fov,
    );
  }
  /** Back to the orthographic dollhouse, exactly where the last shot ended. */
  function landIso() {
    tween = null;
    // Whatever the walker was doing ends with the walk.
    approach = climb = null;
    dropGoal();
    me.level = me.lift = 0;
    camera.position.copy(homeTarget()).add(ISO);
    controls.target.copy(homeTarget());
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.update();
    active = camera;
    fogOn(false);
    useRatio("plan");
    showScenery({ outdoor: false, sink: 1, overhead: false });
    scenery.setDoor(1);
    setAmbience(0);
    labels.domElement.classList.remove("hide");
    pinVisible();
    setView("iso");
    invalid = true;
  }

  /**
   * A camera move made of shots, eased as one; `step` gets the overall progress each frame.
   * With `paced`, each shot eases in and out by itself, so the camera can stop and look between
   * moves; otherwise the whole move eases as one.
   * `skippable` moves may be cut short to their end (the walk in from the street).
   * @type {{ t0: number, dur: number, shots: Shot[], marks: number[], paced?: boolean, skippable?: boolean, step?: (g: number, cam: THREE.Vector3) => void, done: () => void } | null}
   */
  let tween = null;
  function runTween() {
    if (!tween) return;
    const raw = clamp01((now() - tween.t0) / tween.dur),
      g = tween.paced ? raw : inOut(raw),
      { shots, marks } = tween;
    let i = 0;
    while (i < marks.length - 2 && g > marks[i + 1]) i++;
    const k = clamp01((g - marks[i]) / (marks[i + 1] - marks[i])),
      e = tween.paced ? inOut(k) : k;
    applyShot(blendShot(shots[i], shots[i + 1], e));
    tween.step?.(g, persp.position);
    if (raw >= 1) {
      const done = tween.done;
      tween = null;
      done();
    }
  }
  /**
   * The ceiling and lamps go once the camera rises above them; leaving from upstairs, above the
   * upper floor's. From the street they stay, seen through the windows and the door, until the
   * camera rises high enough to look over the front. @param {THREE.Vector3} cam
   */
  const underRoof = (cam, high = false) =>
    Math.abs(cam.x) < layout.room.w / 2 + 0.3 && Math.abs(cam.z) < layout.room.d / 2 + 0.3
      ? cam.y < (high ? UPSTAIRS.floor + UPSTAIRS.height - 0.1 : 3.25)
      : cam.y < 4.5;

  /* ---------------------------------------------------------------- walking */

  const me = { x: 0, z: 0, yaw: 0, pitch: -0.08, vx: 0, vz: 0, bob: 0, level: 0, lift: 0 };
  /**
   * A ride up or down the spiral stair: from where the walker stepped on, round the stair, to the
   * landing at the other floor. `then` runs on arrival.
   * @type {{ t0: number, up: boolean, from: { x: number, z: number }, then?: () => void } | null}
   */
  let climb = null;
  /** @type {{ t0: number, from: typeof me, to: { x: number, z: number, yaw: number, pitch: number } } | null} */
  let approach = null;
  /** How far back the follow camera goes: on a tall, narrow screen, where the walker fills more of the width, further. */
  const followMost = () => FOLLOW.back * (persp.aspect < 1 ? 1.25 : 1);
  /** Inside the door, far enough in for the camera to stand behind the walker. */
  const startSpot = () => ({
    ...walkTo(layout, 0, Math.max(0, layout.room.d / 2 - 0.35 - followMost()), obstacles),
    yaw: 0,
    pitch: -0.1,
  });
  /** On the pavement in front of the café, looking up at it, before stepping in. */
  const outsideSpot = () => {
    const { d, terrace } = layout.room;
    return { x: 0, z: d / 2 + (terrace > 0 ? terrace + 0.9 : 0.4) + 2.4, yaw: 0, pitch: 0.2 };
  };
  /**
   * Whether the follow camera may stand at (x, z): in the room the walker is in, clear of its
   * walls, and on the walker's side of the café's front.
   * @param {number} x @param {number} z @param {{ z: number, level?: number }} p the walker
   */
  function camClear(x, z, p) {
    const { w, d } = layout.room,
      inside = p.level || p.z < d / 2;
    if (inside) return Math.abs(x) <= w / 2 - 0.2 && z >= -d / 2 + 0.2 && z <= d / 2 - 0.25;
    return z >= d / 2 + 0.6 && Math.abs(x) <= w / 2 + 0.3;
  }
  /**
   * How far behind the walker the camera fits, up to FOLLOW.back (a little more on a phone).
   * @param {{ x: number, z: number, yaw: number, level?: number }} p
   */
  function roomBehind(p) {
    const sx = Math.sin(p.yaw),
      sz = Math.cos(p.yaw);
    const most = followMost();
    let back = 0;
    for (let b = 0.1; b <= most + 1e-6; b += 0.1) {
      if (!camClear(p.x + sx * b, p.z + sz * b, p)) break;
      back = b;
    }
    return back;
  }
  /**
   * Where the camera stands for a walker, `back` metres behind: higher and tilted down the
   * further back it is, at eye height when right on the walker.
   * @param {{ x: number, z: number, yaw: number, pitch: number, lift?: number }} p @param {number} back
   */
  function camPose(p, back) {
    // Close to a wall it stays high, and looks over the walker's head.
    const k = Math.min(1, back / 1.1);
    return {
      x: p.x + Math.sin(p.yaw) * back,
      y: (p.lift || 0) + EYE + FOLLOW.up * k,
      z: p.z + Math.cos(p.yaw) * back,
      pitch: p.pitch + FOLLOW.tilt * k,
    };
  }
  /** The shot a walker at a spot sees. @param {{ x: number, z: number, yaw: number, pitch: number }} p */
  function walkShot(p) {
    const c = camPose(p, roomBehind(p)),
      eye = new THREE.Vector3(c.x, c.y, c.z),
      fwd = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(c.pitch, p.yaw, 0, "YXZ"));
    return shotAt(eye.clone().addScaledVector(fwd, 4), eye, WALK_FOV);
  }
  /** How far behind the walker the camera is now: it backs off slowly, and closes in at once. */
  let camBack = 0,
    placedAt = 0;
  function placeWalker() {
    const t = now(),
      dt = Math.min(0.1, Math.max(0, t - placedAt)),
      // On the stair the camera rides in the walker's eyes.
      fits = climb ? 0 : roomBehind(me);
    placedAt = t;
    camBack = fits < camBack ? fits : camBack + (fits - camBack) * (1 - Math.exp(-dt * 4));
    const c = camPose(me, camBack);
    persp.position.set(c.x, c.y + Math.sin(me.bob) * 0.02, c.z);
    persp.rotation.set(c.pitch, me.yaw, 0, "YXZ");
    // The walker shows once the camera is far enough back to see more than the back of a head.
    self.visible = view === "walk" && camBack > 0.9 && !menuView;
    self.position.set(me.x, me.lift, me.z);
    self.rotation.y = me.yaw + Math.PI;
    const moving = Math.hypot(me.vx, me.vz) > 0.15 || Boolean(approach);
    self.userData.stride(moving ? me.bob * 1.7 : 0);
    persp.fov = WALK_FOV;
    persp.near = 0.05;
    persp.far = 1000;
    persp.updateProjectionMatrix();
    fog.near = 45;
    fog.far = 260;
  }
  /** Labels and tables are the hall's: upstairs, and on the way, they cannot be tapped. */
  const tablesHere = () => view === "walk" && !me.level && !climb;
  /** Starts up or down the stair. @param {boolean} up @param {() => void} [then] */
  function startClimb(up, then) {
    approach = null;
    dropGoal();
    climb = { t0: now(), up, from: { x: me.x, z: me.z }, then };
    me.vx = me.vz = 0;
    labels.domElement.classList.add("hide");
  }
  /** Where the ride is, `e` of the way: in from the step-on point, round, out to the landing. */
  function climbAt(/** @type {NonNullable<typeof climb>} */ c, /** @type {number} */ e) {
    const st = /** @type {NonNullable<typeof stair>} */ (stair),
      F = UPSTAIRS.floor,
      out = UPSTAIRS.stairR + 0.55,
      land = { x: st.x + Math.cos(st.a) * out, z: st.z + Math.sin(st.a) * out },
      helix = (/** @type {number} */ u) => stairPath(st, c.up ? u : 1 - u),
      a = { ...c.from, y: c.up ? 0 : F },
      b = { ...land, y: c.up ? F : 0 },
      mix = (p, q, k) => ({
        x: p.x + (q.x - p.x) * k,
        y: p.y + (q.y - p.y) * k,
        z: p.z + (q.z - p.z) * k,
      });
    if (e < 0.12) return mix(a, helix(0), e / 0.12);
    if (e > 0.88) return mix(helix(1), b, (e - 0.88) / 0.12);
    return helix((e - 0.12) / 0.76);
  }
  /** @param {number} dt */
  function climbStep(dt) {
    const c = /** @type {NonNullable<typeof climb>} */ (climb),
      k = clamp01((now() - c.t0) / 4.2),
      e = inOut(k),
      p = climbAt(c, e),
      q = climbAt(c, Math.min(1, e + 0.02)),
      turn = (from, to, rate) => {
        const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
        return from + d * (1 - Math.exp(-dt * rate));
      };
    if (Math.hypot(q.x - p.x, q.z - p.z) > 1e-4)
      me.yaw = turn(me.yaw, Math.atan2(-(q.x - p.x), -(q.z - p.z)), 7);
    me.pitch += ((k < 0.9 ? (c.up ? 0.18 : -0.38) : -0.08) - me.pitch) * (1 - Math.exp(-dt * 4));
    me.x = p.x;
    me.z = p.z;
    me.lift = p.y;
    me.bob += dt * 7;
    if (k >= 1) {
      climb = null;
      me.level = c.up ? 1 : 0;
      me.lift = c.up ? UPSTAIRS.floor : 0;
      if (!me.level) labels.domElement.classList.remove("hide");
      c.then?.();
    }
    placeWalker();
  }
  /**
   * Looking at a board up close, the menu on the left wall or the location map on the right:
   * `k` runs from 0 (the walker's own view) to 1 (the board filling the screen) and back when
   * `open` turns false. On a narrow screen the menu shows one column at a time: `col` 0 is the
   * right one, and `pan` eases towards it.
   * @type {{ kind: Board, open: boolean, k: number, col: number, pan: number, swipe: number, swiped: boolean } | null}
   */
  let menuView = null;
  /** "" in the walk, "near" close to a board and facing it, "open" looking at it up close. */
  let menuState = "";
  let menuCols = 0;
  /** @type {Board | ""} */
  let menuKind = "";
  /** @typedef {"menu" | "map"} Board */
  const boardOf = (/** @type {Board} */ kind) =>
    kind === "map" ? scenery.mapBoard() : scenery.menuBoard();
  function setMenuState(/** @type {string} */ next, /** @type {Board | ""} */ kind = "") {
    const cols = next === "open" && kind ? menuPose(0, kind).cols : 0;
    if (menuState === next && menuCols === cols && menuKind === kind) return;
    menuState = next;
    menuCols = cols;
    menuKind = kind;
    container.dataset.menu = next;
    container.dataset.board = kind;
    hooks.onMenu?.(next, cols, kind);
  }
  /**
   * Where the camera stands to read a board: back from its wall far enough to fit it, or, for the
   * menu on a narrow screen, one column. `yaw` faces the wall.
   */
  function menuPose(/** @type {number} */ col, /** @type {Board} */ kind) {
    const b = /** @type {NonNullable<ReturnType<typeof boardOf>>} */ (boardOf(kind)),
      t = Math.tan((WALK_FOV * Math.PI) / 360),
      a = persp.aspect,
      // The location board leaves room under it for the bar with its links.
      fitH = (b.h * (kind === "map" ? 1.24 : 1.12)) / 2 / t,
      fitW = (b.w * 1.06) / 2 / (t * a);
    if (kind === "map")
      return {
        x: b.x - Math.max(fitH, fitW),
        y: b.y - b.h * 0.07,
        z: b.z,
        pan: 0,
        cols: 1,
        yaw: -Math.PI / 2,
      };
    const wide = a >= 1.25,
      dist = wide ? Math.max(fitH, fitW) : Math.max(fitH * 0.94, ((b.w / 3) * 0.56) / (t * a)),
      // The columns run from the right as one faces the wall (-z) to the left (+z).
      pan = wide ? 0 : ((col - 1) * b.w) / 3;
    return { x: b.x + dist, y: b.y, z: b.z, pan, cols: wide ? 1 : 3, yaw: Math.PI / 2 };
  }
  /** Which board the walker is close to and facing, if any. @returns {Board | ""} */
  const nearBoard = () => {
    if (me.level || climb || view !== "walk") return "";
    const menu = scenery.menuBoard(),
      map = scenery.mapBoard(),
      side = Math.sin(me.yaw);
    if (menu && me.x - menu.x < 4.6 && Math.abs(me.z - menu.z) < menu.w / 2 + 1.2 && side > 0.45)
      return "menu";
    if (map && map.x - me.x < 4.6 && Math.abs(me.z - map.z) < map.w / 2 + 1.2 && side < -0.45)
      return "map";
    return "";
  };
  const nearState = () => {
    const kind = nearBoard();
    setMenuState(kind ? "near" : "", kind);
  };
  function openMenu(/** @type {boolean} */ on, /** @type {Board} */ kind = "menu") {
    if (view !== "walk") return;
    if (on) {
      if (me.level || climb || !boardOf(kind)) return;
      if (menuView) {
        if (menuView.kind === kind) menuView.open = true;
        return;
      }
      approach = null;
      dropGoal();
      me.vx = me.vz = 0;
      menuView = {
        kind,
        open: true,
        k: 0,
        col: 0,
        pan: menuPose(0, kind).pan,
        swipe: 0,
        swiped: false,
      };
      labels.domElement.classList.add("hide");
      setMenuState("open", kind);
    } else if (menuView) menuView.open = false;
  }
  /** Turns to the board, or back, and pans between columns on a narrow screen. @param {number} dt */
  function menuStep(dt) {
    const mvw = /** @type {NonNullable<typeof menuView>} */ (menuView),
      input = walker.read(),
      pose = menuPose(mvw.col, mvw.kind);
    if (mvw.open && (input.forward || input.strafe || input.turn)) mvw.open = false;
    if (mvw.open && pose.cols > 1 && walker.dragging()) {
      mvw.swipe += input.dx;
      if (!mvw.swiped && Math.abs(mvw.swipe) > 40) {
        // Dragging the board to the right brings the column on its left into view.
        mvw.col = Math.max(0, Math.min(2, mvw.col + Math.sign(mvw.swipe)));
        mvw.swiped = true;
      }
    } else mvw.swipe = 0;
    if (!walker.dragging()) mvw.swiped = false;
    mvw.k = clamp01(mvw.k + (mvw.open ? dt / 0.9 : -dt / 0.7));
    // A turned phone or a resized window can change how many columns fit.
    if (mvw.open) setMenuState("open", mvw.kind);
    mvw.pan += (pose.pan - mvw.pan) * (1 - Math.exp(-dt * 7));
    if (!mvw.open && mvw.k <= 0) {
      menuView = null;
      if (!me.level) labels.domElement.classList.remove("hide");
      nearState();
      return placeWalker();
    }
    const e = inOut(mvw.k),
      c = camPose(me, camBack),
      dy = Math.atan2(Math.sin(pose.yaw - me.yaw), Math.cos(pose.yaw - me.yaw));
    persp.position.set(
      c.x + (pose.x - c.x) * e,
      c.y + (pose.y - c.y) * e,
      c.z + (pose.z + mvw.pan - c.z) * e,
    );
    persp.rotation.set(c.pitch * (1 - e), me.yaw + dy * e, 0, "YXZ");
    persp.fov = WALK_FOV;
    persp.updateProjectionMatrix();
  }
  /** Moves between the board's columns on a narrow screen: -1 to the right, 1 to the left. */
  function menuColumn(/** @type {number} */ step) {
    if (menuView?.open && menuView.kind === "menu")
      menuView.col = Math.max(0, Math.min(2, menuView.col + step));
  }

  /** @param {number} dt */
  function walkStep(dt) {
    if (climb) return climbStep(dt);
    const input = walker.read();
    if (approach) {
      if (input.forward || input.strafe || input.turn || input.wheel) approach = null;
      else {
        const k = outCubic(clamp01((now() - approach.t0) / 0.9)),
          { from, to } = approach;
        me.x = from.x + (to.x - from.x) * k;
        me.z = from.z + (to.z - from.z) * k;
        let dy = to.yaw - from.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        me.yaw = from.yaw + dy * k;
        me.pitch = from.pitch + (to.pitch - from.pitch) * k;
        me.bob += dt * 6 * (1 - k);
        if (k >= 1) approach = null;
        placeWalker();
        return;
      }
    }
    // Keys, the joystick or the wheel take over from a walk to a tapped spot.
    if (goal && (input.forward || input.strafe || input.wheel)) dropGoal();
    me.yaw += input.dx * 0.0042 + input.turn * 1.9 * dt;
    me.pitch = Math.max(-1.05, Math.min(0.85, me.pitch + input.dy * 0.0035));
    const speed = input.run ? 4.2 : 2.4,
      sin = Math.sin(me.yaw),
      cos = Math.cos(me.yaw),
      k = 1 - Math.exp(-dt * 10);
    let tx = (-sin * input.forward + cos * input.strafe) * speed,
      tz = (-cos * input.forward - sin * input.strafe) * speed;
    if (goal) {
      const g = goal,
        dx = g.x - me.x,
        dz = g.z - me.z,
        dist = Math.hypot(dx, dz);
      if (dist < 0.15) return arrive();
      // Head for it, turning to face the way, and round whatever stands between.
      if (!walker.dragging() && dist > 0.4) me.yaw = turnTo(me.yaw, Math.atan2(-dx, -dz), dt * 5);
      const v = Math.min(2.4, dist * 2.5 + 0.5);
      tx = (dx / dist) * v;
      tz = (dz / dist) * v;
      if (dist < g.best - 0.05) {
        g.best = dist;
        g.seen = now();
      } else if (now() - g.seen > 0.8) {
        // Hemmed in: a table walk glides the rest of the way; a tap just stops.
        if (g.face) {
          approach = { t0: now(), from: { ...me }, to: { x: g.x, z: g.z, ...g.face } };
          dropGoal();
          return placeWalker();
        }
        dropGoal();
      }
    }
    me.vx += (tx - me.vx) * k + -sin * input.wheel * 2.2;
    me.vz += (tz - me.vz) * k + -cos * input.wheel * 2.2;
    // Coming to rest stops: a speed that only fades would keep the view and labels creeping.
    if (!goal && !input.forward && !input.strafe && !input.wheel && Math.hypot(me.vx, me.vz) < 0.05)
      me.vx = me.vz = 0;
    const wantX = me.x + me.vx * dt,
      wantZ = me.z + me.vz * dt,
      push = Math.hypot(tx, tz);
    // Walking into the stair from its open side takes the walker up, or down. What counts is
    // where the walker is heading: pressed against the stair, the speed itself is nearly nil.
    if (stair && push > 0.4) {
      const dx = me.x + (tx / push) * 0.12 - stair.x,
        dz = me.z + (tz / push) * 0.12 - stair.z,
        side = Math.atan2(dz, dx) - stair.a,
        inward = -(tx * dx + tz * dz) > 0;
      if (
        inward &&
        Math.hypot(dx, dz) < UPSTAIRS.stairR + WALKER_R + (me.level ? 0.22 : 0.1) &&
        Math.abs(Math.atan2(Math.sin(side), Math.cos(side))) < 0.75
      )
        return startClimb(!me.level);
    }
    const next = walkTo(layout, wantX, wantZ, me.level ? upperObs : obstacles, me.level ? 1 : 0);
    me.vx = (next.x - me.x) / Math.max(dt, 1e-3);
    me.vz = (next.z - me.z) / Math.max(dt, 1e-3);
    me.x = next.x;
    me.z = next.z;
    me.bob += Math.hypot(me.vx, me.vz) * dt * 3.2;
    placeWalker();
  }
  /** Turns an angle towards another by a share of the way. */
  const turnTo = (from, to, share) =>
    from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * Math.min(1, share);
  /**
   * A spot the walker is walking to by itself, round tables and chairs: a tapped spot, a table's
   * side, or the foot of the stair. `face` is the view to turn to on arrival; `then` runs there.
   * @type {{ x: number, z: number, best: number, seen: number, face?: { yaw: number, pitch: number }, then?: () => void } | null}
   */
  let goal = null;
  // A ring on the floor where a tap sends the walker.
  const mark = new THREE.Mesh(
    new THREE.RingGeometry(0.16, 0.24, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: "#fff4e0",
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mark.visible = false;
  scene.add(mark);
  /** @param {{ x: number, z: number, face?: { yaw: number, pitch: number }, then?: () => void }} g @param {boolean} [show] */
  function setGoal(g, show = false) {
    approach = null;
    goal = { ...g, best: Infinity, seen: now() };
    mark.visible = show;
    if (show) mark.position.set(g.x, me.lift + (me.level ? 0.02 : 0.22), g.z);
  }
  function dropGoal() {
    goal = null;
    mark.visible = false;
  }
  function arrive() {
    const g = /** @type {NonNullable<typeof goal>} */ (goal);
    dropGoal();
    me.vx = me.vz = 0;
    if (g.face) approach = { t0: now(), from: { ...me }, to: { x: me.x, z: me.z, ...g.face } };
    placeWalker();
    g.then?.();
  }
  /**
   * Walks to where a tap points: the floor, or the stair, which is then climbed (or gone down).
   * @param {THREE.Ray} r
   */
  function walkToward(r) {
    if (climb) return;
    if (stair) {
      // The ray's nearest pass by the stair's axis, within its height on this floor.
      const h = Math.hypot(r.direction.x, r.direction.z) || 1e-6,
        t =
          ((stair.x - r.origin.x) * r.direction.x + (stair.z - r.origin.z) * r.direction.z) /
          (h * h),
        p = r.at(t, new THREE.Vector3());
      if (
        t > 0 &&
        Math.hypot(p.x - stair.x, p.z - stair.z) < UPSTAIRS.stairR &&
        Math.abs(p.y - me.lift - 1) < 2.6
      ) {
        const out = UPSTAIRS.stairR + WALKER_R + 0.25;
        return setGoal({
          x: stair.x + Math.cos(stair.a) * out,
          z: stair.z + Math.sin(stair.a) * out,
          then: () => startClimb(!me.level),
        });
      }
    }
    const p = r.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -(me.lift + (me.level ? 0 : 0.2))),
      new THREE.Vector3(),
    );
    if (!p || Math.hypot(p.x - me.x, p.z - me.z) > 30) return;
    const at = walkTo(layout, p.x, p.z, me.level ? upperObs : obstacles, me.level ? 1 : 0);
    setGoal(at, true);
  }
  /** Walks up to a table and looks at it, leaving room for the panel. @param {SceneItem} it */
  function walkUpTo(it) {
    // The tables are downstairs.
    if (climb) return;
    if (me.level) return startClimb(false, () => walkUpTo(it));
    const r = (TYPES[it.type]?.r || 1.5) + (isMobile() ? 1.6 : 1.2);
    let dx = me.x - it.x,
      dz = me.z - it.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    let spot = walkTo(layout, it.x + dx * r, it.z + dz * r, obstacles);
    // Hemmed in on that side: try around the table for a free spot.
    for (let k = 1; k < 12 && Math.hypot(spot.x - it.x, spot.z - it.z) > r + 0.6; k++) {
      const a = Math.atan2(dz, dx) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
      spot = walkTo(layout, it.x + Math.cos(a) * r, it.z + Math.sin(a) * r, obstacles);
    }
    const yaw = Math.atan2(-(it.x - spot.x), -(it.z - spot.z)),
      dist = Math.hypot(it.x - spot.x, it.z - spot.z),
      look = -Math.atan2(EYE - 0.85, dist);
    // Walked there, round the other tables; turned to it on arrival.
    setGoal({
      x: spot.x,
      z: spot.z,
      face: { yaw: yaw + (isMobile() ? 0 : -0.26), pitch: look + (isMobile() ? -0.16 : 0.05) },
    });
  }

  /** When the walls began to rise around a walker who just stepped in, in seconds. */
  let rise = 0;
  /** Shows the pin in the dollhouse only; walking, the table's ring says it. */
  const pinVisible = () => (pin.visible = pinOn && view === "iso");

  function tick() {
    if (stopped) return;
    frame = requestAnimationFrame(tick);
    const t = now(),
      // A slow frame is walked in short steps, so a weak device walks as fast, not slower.
      gap = Math.min(0.25, t - lastFrame);
    lastFrame = t;
    if (tween) {
      runTween();
      invalid = true;
    } else if (view === "walk") {
      if (menuView) menuStep(gap);
      else {
        for (let left = gap; left > 1e-4 && view === "walk" && !menuView; left -= 0.05)
          walkStep(Math.min(0.05, left));
        if (!menuView) nearState();
      }
      if (rise) {
        const k = smooth(0, 1, (t - rise) / 1.1);
        showScenery({ outdoor: true, sink: 1 - k, overhead: true });
        if (k >= 1) rise = 0;
      }
      invalid = true;
    }
    greetStep(gap);
    // While a film plays the browser has little time between frames: lend the surfaces some.
    if (view !== "iso") surfaces.work(3);
    if (view !== "iso") {
      scenery.update(t);
      if (view === "walk")
        for (const lo of labelObjs) {
          // Near and on screen: a label behind or beside the walker must not be tappable.
          const p = lo.getWorldPosition(new THREE.Vector3()),
            near = p.distanceTo(persp.position) < 15,
            front =
              p.clone().sub(persp.position).dot(persp.getWorldDirection(new THREE.Vector3())) > 0,
            ndc = p.project(persp);
          lo.visible = near && front && Math.abs(ndc.x) < 0.98 && Math.abs(ndc.y) < 0.98;
        }
    }
    if (fly) {
      controls.target.lerp(fly.target, 0.09);
      camera.position.lerp(fly.target.clone().add(fly.off), 0.09);
      camera.zoom += (fly.zoom - camera.zoom) * 0.09;
      camera.updateProjectionMatrix();
      if (
        controls.target.distanceTo(fly.target) < 0.02 &&
        camera.position.distanceTo(fly.target.clone().add(fly.off)) < 0.05 &&
        Math.abs(camera.zoom - fly.zoom) < 0.01
      )
        fly = null;
      invalid = true;
    }
    const pulsing = /** @type {SceneItem[]} */ (layout.items).some((it) => it.pulse);
    if ((pulsing || pin.visible) && !lessMotion.matches && t - lastAmbient > 0.1) {
      lastAmbient = t;
      const glow = (0.1 + (0.12 * (1 + Math.sin(t * 3.2))) / 2) * statusK();
      /** @type {SceneItem[]} */ (layout.items).forEach((it) => {
        if (it.pulse && it.glowMat) it.glowMat.opacity = glow;
      });
      if (pin.visible) pin.rotation.y = t * 1.2;
      invalid = true;
    }
    if (view === "iso" && controls.update()) invalid = true;
    if (drag) invalid = true;
    if (!invalid) return;
    invalid = false;
    renderer.render(scene, active);
    labels.render(scene, active);
  }

  /** Readies the scenery and the perspective camera for leaving the dollhouse. */
  function leaveIso() {
    if (sceneryStale) {
      scenery.build(layout);
      sceneryStale = false;
      markParts();
    }
    fly = null;
    controls.autoRotate = false;
    active = persp;
    fogOn(true);
    useRatio("moving");
    pin.visible = false;
  }

  const api = {
    /** Draws a new layout; the view keeps the objects and reads back positions after drags. */
    setLayout(/** @type {import("./model.js").FloorLayout} */ next) {
      layout = next;
      buildRoom();
      buildItems();
      fitCam();
    },
    rebuildItems: buildItems,
    rebuildRoom() {
      buildRoom();
      fitCam();
    },
    /** @param {"book" | "edit"} next */
    setMode(next) {
      mode = next;
      if (grid) grid.visible = next === "edit";
      container.dataset.mode = next;
      // The editor works in the dollhouse only.
      // A film still running ends as if skipped, so whoever waits for it hears that it ended.
      if (next === "edit" && view === "intro") api.skipIntro();
      if (next === "edit" && view !== "iso") landIso();
    },
    /** The café's name, for the neon sign over the door. @param {string} name */
    setBrand(name) {
      scenery.setBrand(name);
      brandName = (name || "").trim();
      bubble.redraw();
    },
    /**
     * The visitor: their figure (a man or a woman) and the name the host at the door greets.
     * @param {{ name?: string, gender?: "male" | "female" }} g
     */
    setGuest(g) {
      const name = (g.name || "").trim(),
        gender = g.gender === "male" || g.gender === "female" ? g.gender : undefined;
      if (name === guest.name && gender === guest.gender) return;
      if (gender !== guest.gender) {
        const next = figure(seeded(hashOf(`${gender}:${name}`) || 11), peopleMaterial(), {
          gender,
        });
        next.visible = self.visible;
        next.position.copy(self.position);
        next.rotation.copy(self.rotation);
        scene.remove(self);
        disposeGroup(self);
        self = next;
        scene.add(self);
      }
      guest = { name, gender };
      container.dataset.guest = gender || "";
      bubble.redraw();
    },
    /** The current view: "iso", "intro", "move" (between views) or "walk". */
    view: () => view,
    /** Turns to the menu board and reads it up close, or turns back to walking. */
    menu: (/** @type {boolean} */ on) => openMenu(on, "menu"),
    /** Turns to the location board and reads it up close; menu(false) turns back from either. */
    map: (/** @type {boolean} */ on) => openMenu(on, "map"),
    /** Where the café is, drawn on the location board. */
    setLocation(/** @type {import("./place.js").CafeLocation | null} */ loc) {
      scenery.setLocation(loc);
    },
    /** Moves between the menu board's columns on a narrow screen: -1 right, 1 left. */
    menuColumn,
    /**
     * Plays the entrance: from the street at dusk, through the opening doors, up into the
     * dollhouse as the front walls sink and the lights come up. Calls `done` once it lands.
     * @param {{ done?: () => void, fast?: boolean }} [o]
     */
    intro(o = {}) {
      if (view !== "iso") return;
      leaveIso();
      const { d, terrace } = layout.room,
        zf = d / 2 + 0.2,
        street = zf + terrace + (terrace ? 1 : 0.4),
        // The whole café from across the street, then down to its door, in, and up.
        shots = [
          shotAt(new THREE.Vector3(0, 3.7, zf), new THREE.Vector3(8, 5.4, street + 19), 44),
          shotAt(new THREE.Vector3(0.4, 3.1, zf), new THREE.Vector3(-4.5, 2.9, street + 10), 48),
          shotAt(new THREE.Vector3(0, 1.75, zf - 5), new THREE.Vector3(0, 1.8, zf + 2.2), 58),
          shotAt(new THREE.Vector3(0, 1.0, -d / 2 + 1.5), new THREE.Vector3(0, 1.95, zf - 2.6), 64),
          isoShot(),
        ];
      setAmbience(1);
      scenery.setDoor(0);
      showScenery({ outdoor: true, sink: 0, overhead: true });
      labels.domElement.classList.add("hide");
      applyShot(shots[0]);
      setView("intro");
      const dur = o.fast ? 0.01 : 10.5;
      tween = {
        t0: now(),
        dur,
        shots,
        marks: [0, 0.2, 0.44, 0.6, 1],
        step(g, cam) {
          scenery.setDoor(smooth(0.3, 0.46, g));
          const e = clamp01((g - 0.6) / 0.4);
          setAmbience(1 - smooth(0.15, 0.9, e));
          showScenery({
            outdoor: e < 0.97,
            sink: smooth(0.02, 0.45, e),
            overhead: underRoof(cam),
          });
          if (e > 0.62) labels.domElement.classList.remove("hide");
          // Through the open doors, the host greets the visitor.
          greetFilm = g > 0.3 && g < 0.62;
        },
        done() {
          greetFilm = false;
          landIso();
          o.done?.();
        },
      };
      invalid = true;
    },
    /** Ends the entrance at once, in the dollhouse. */
    skipIntro() {
      if (view !== "intro" || !tween) return;
      const done = tween.done;
      tween = null;
      done();
    },
    /**
     * Steps into the café in first person, or back out to the dollhouse.
     * @param {boolean} on @param {{ fast?: boolean }} [o]
     */
    walk(on, o = {}) {
      // Asked again while walking in from the street: straight in.
      if (on && view === "move" && tween?.skippable) {
        tween.t0 = -Infinity;
        return;
      }
      if (on && view === "iso") {
        const from = orthoShot();
        leaveIso();
        const spot = startSpot(),
          out = outsideSpot(),
          near = { ...out, z: out.z - 1.2, pitch: 0.1 };
        Object.assign(me, spot, { vx: 0, vz: 0, bob: 0, level: 0, lift: 0 });
        climb = null;
        dropGoal();
        rise = 0;
        scenery.setDoor(0);
        applyShot(from);
        labels.domElement.classList.add("hide");
        setView("move");
        // Out to the street first, the café's front rising into place, a moment to see it, then
        // in through the doors.
        tween = {
          t0: now(),
          dur: o.fast ? 0.01 : 7,
          shots: [from, walkShot(out), walkShot(near), walkShot(spot)],
          marks: [0, 0.36, 0.62, 1],
          paced: true,
          skippable: true,
          step(g, cam) {
            setAmbience(WALK_AMBIENCE * smooth(0.03, 0.3, g));
            showScenery({
              outdoor: g > 0.04,
              sink: 1 - smooth(0.04, 0.28, g),
              overhead: underRoof(cam),
            });
            scenery.setDoor(smooth(0.5, 0.64, g));
            // Through the doors, the camera catches up with the walker, who waits inside, and the
            // host by the door greets them.
            greetFilm = g > 0.5;
            self.visible = g > 0.62;
            self.position.set(me.x, 0, me.z);
            self.rotation.y = me.yaw + Math.PI;
            self.userData.stride(0);
          },
          done() {
            scenery.setDoor(1);
            showScenery({ outdoor: true, sink: 0, overhead: true });
            setAmbience(WALK_AMBIENCE);
            camBack = roomBehind(me);
            greetFilm = false;
            greetUntil = now() + 7;
            placeWalker();
            labels.domElement.classList.remove("hide");
            setView("walk");
          },
        };
      } else if (!on && view === "walk") {
        approach = null;
        dropGoal();
        rise = 0;
        const from = perspShot(),
          a0 = ambience,
          high = me.lift > 1;
        climb = null;
        me.level = me.lift = 0;
        setView("move");
        labels.domElement.classList.add("hide");
        tween = {
          t0: now(),
          dur: o.fast ? 0.01 : 2.2,
          shots: [from, isoShot()],
          marks: [0, 1],
          step(g, cam) {
            setAmbience(a0 * (1 - smooth(0.2, 0.9, g)));
            showScenery({
              outdoor: g < 0.95,
              sink: smooth(0, 0.4, g),
              overhead: underRoof(cam, high),
            });
          },
          done: landIso,
        };
      }
      invalid = true;
    },
    /**
     * Colours each item: the view decides, the scene only draws.
     * @param {(item: SceneItem) => { color: string, off?: boolean, pulse?: boolean, busy?: boolean, warn?: boolean, selected?: boolean }} styleOf
     */
    paint(styleOf) {
      lastStyle = styleOf;
      const k = statusK();
      /** @type {SceneItem[]} */ (layout.items).forEach((it) => {
        const s = styleOf(it);
        if (it.kind === "decor") {
          if (it.ringMat) it.ringMat.opacity = s.selected ? 0.95 : 0;
          return;
        }
        if (!it.ringMat || !it.glowMat || !it.label) return;
        it.pulse = Boolean(s.pulse);
        if (it.party) it.party.visible = Boolean(s.busy) && mode !== "edit";
        it.ringMat.color.set(s.color);
        it.glowMat.color.set(s.color);
        it.glowMat.opacity = s.off ? 0 : mode === "edit" ? (s.selected ? 0.2 : 0.06) : 0.16 * k;
        it.ringMat.opacity = (s.off ? 0.35 : 0.95) * (k < 1 ? 0.6 : 1);
        // A table that does not suit the party stays solid: a see-through one read as broken. Its
        // grey ring and label say it is not for this booking.
        it.label.classList.toggle("warn", Boolean(s.warn));
        it.label.classList.toggle("off", Boolean(s.off));
        it.label.dataset.state = s.off ? "off" : s.color === "#2fb87b" ? "free" : "busy";
        /** @type {HTMLElement} */ (it.label.querySelector("i")).style.background = s.color;
      });
    },
    /** @param {SceneItem | null} it */
    showPin(it) {
      pinOn = Boolean(it);
      pinVisible();
      if (it)
        pin.position.set(
          it.x,
          (it.y0 || 0.2) + 2.4 + (zoneOf(layout, it) === "terrace" && seatsOf(it) > 2 ? 1.4 : 0),
          it.z,
        );
    },
    /** Brings an item into view, beside the panel on wide screens. @param {SceneItem} it */
    flyTo(it) {
      if (view === "walk") return walkUpTo(it);
      if (view !== "iso") return;
      const pos = new THREE.Vector3(it.x, 0.8, it.z),
        off = camera.position.clone().sub(controls.target),
        { h } = size(),
        zoom = 2.1,
        wpp = (camera.top - camera.bottom) / zoom / h,
        right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0),
        up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1),
        dx = isMobile() ? 0 : -190,
        dy = isMobile() ? h * 0.2 : -10;
      fly = {
        target: pos.addScaledVector(right, -dx * wpp).addScaledVector(up, -dy * wpp),
        off,
        zoom,
      };
    },
    /** @param {boolean} [top] */
    home(top = false) {
      if (view === "walk") return api.walk(false);
      if (view === "intro") return api.skipIntro();
      if (view !== "iso") return;
      fly = { target: homeTarget(), off: (top ? TOP : ISO).clone(), zoom: 1 };
    },
    /** @param {number} factor */
    zoom(factor) {
      if (view !== "iso") return;
      fly = null;
      camera.zoom = Math.max(0.6, Math.min(4, camera.zoom * factor));
      camera.updateProjectionMatrix();
    },
    toggleRotate() {
      if (view !== "iso") return false;
      controls.autoRotate = !controls.autoRotate;
      controls.autoRotateSpeed = 1.2;
      return controls.autoRotate;
    },
    /** Where the camera looks, for placing new items. */
    centre: () => ({ x: controls.target.x, z: controls.target.z }),
    /** Turns one item in place after a rotation change. @param {SceneItem} it */
    turn(it) {
      if (it.group) it.group.rotation.y = (-it.rot * Math.PI) / 180;
    },
    dispose() {
      stopped = true;
      cancelAnimationFrame(frame);
      removeEventListener("resize", onResize);
      walker.dispose();
      scenery.dispose();
      surfaces.dispose();
      envMap?.dispose();
      Object.values(shadeTex).forEach((t) => t.dispose());
      disposeGroup(roomG);
      disposeGroup(itemsG);
      disposeGroup(self);
      controls.dispose();
      renderer.dispose();
      container.replaceChildren();
    },
  };
  for (const name of [
    "setLayout",
    "rebuildItems",
    "rebuildRoom",
    "setMode",
    "paint",
    "showPin",
    "zoom",
    "turn",
    "setBrand",
    "setGuest",
    "setLocation",
  ]) {
    const method = /** @type {any} */ (api)[name];
    /** @type {any} */ (api)[name] = (...args) => {
      const result = method(...args);
      invalid = true;
      return result;
    };
  }
  setAmbience(0);
  showScenery({ outdoor: false, sink: 1, overhead: false });
  fitCam();
  tick();
  return api;
}
/** @typedef {ReturnType<typeof createFloor>} FloorScene */
export { TYPES };
