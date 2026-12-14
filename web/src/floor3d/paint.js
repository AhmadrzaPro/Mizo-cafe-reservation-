// Small canvas helpers shared by the scenery and the café's furnishings: a soft glow, textures
// drawn on a canvas, and the page's Persian font for them.
import * as THREE from "three";

/** A soft round spot, for halos, dust and steam. */
export function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d")),
    grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Draws on a canvas and returns it as a texture; `draw` may run again later (once the font loads).
 * @param {number} w @param {number} h @param {(g: CanvasRenderingContext2D, w: number, h: number) => void} draw
 */
export function canvasTexture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d")),
    t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const redraw = () => {
    g.clearRect(0, 0, w, h);
    draw(g, w, h);
    t.needsUpdate = true;
  };
  redraw();
  return { texture: t, redraw };
}
export const FONT = '"Vazirmatn", Tahoma, sans-serif';
/** Runs `then` once the page's Persian font can draw on a canvas. */
export function whenFont(then) {
  const fonts = /** @type {any} */ (document).fonts;
  if (fonts?.load) fonts.load(`800 64px ${FONT}`).then(then, () => {});
}
