// The café's location board: a map of Iran with a pin on the café's town, and its address, drawn
// on a canvas for the board on the hall's right wall.
import { FONT } from "./paint.js";
import { coordsText } from "./place.js";

/** @typedef {import("./place.js").CafeLocation} CafeLocation */

/**
 * Iran's border, as longitude, latitude pairs: simplified from Natural Earth (public domain) by
 * the world.geo.json project.
 */
// prettier-ignore
const IRAN = [53.92, 37.2, 54.8, 37.39, 55.51, 37.96, 56.18, 37.94, 56.62, 38.12, 57.33, 38.03, 58.44, 37.52, 59.23, 37.41, 60.38, 36.53, 61.12, 36.49, 61.21, 35.65, 60.8, 34.4, 60.53, 33.68, 60.96, 33.53, 60.54, 32.98, 60.86, 32.18, 60.94, 31.55, 61.7, 31.38, 61.78, 30.74, 60.87, 29.83, 61.37, 29.3, 61.77, 28.7, 62.73, 28.26, 62.76, 27.38, 63.23, 27.22, 63.32, 26.76, 61.87, 26.24, 61.5, 25.08, 59.62, 25.38, 58.53, 25.61, 57.4, 25.74, 56.97, 26.97, 56.49, 27.14, 55.72, 26.96, 54.72, 26.48, 53.49, 26.81, 52.48, 27.58, 51.52, 27.87, 50.85, 28.81, 50.12, 30.15, 49.58, 29.99, 48.94, 30.32, 48.57, 29.93, 48.01, 30.45, 48.0, 30.99, 47.69, 30.98, 47.85, 31.71, 47.33, 32.47, 46.11, 33.02, 45.42, 33.97, 45.65, 34.75, 46.15, 35.09, 46.08, 35.68, 45.42, 35.98, 44.77, 37.17, 44.23, 37.97, 44.42, 38.28, 44.11, 39.43, 44.79, 39.71, 44.95, 39.34, 45.46, 38.87, 46.14, 38.74, 46.51, 38.77, 47.69, 39.51, 48.06, 39.58, 48.36, 39.29, 48.01, 38.79, 48.63, 38.27, 48.88, 38.32, 49.2, 37.58, 50.15, 37.37, 50.84, 36.87, 52.26, 36.7, 53.83, 36.97, 53.92, 37.2];
// Rough outlines of the seas, drawn under the land: Iran's own coast is exact, the far shores only
// sketched.
// prettier-ignore
const CASPIAN = [53.9, 36.9, 51.5, 36.6, 50.3, 37.0, 49.0, 37.4, 48.7, 38.4, 49.4, 39.6, 50.3, 40.3, 49.5, 41.0, 48.6, 41.8, 47.5, 43.0, 47.6, 44.6, 46.8, 44.8, 48.5, 46.5, 53.0, 46.8, 53.2, 45.3, 51.3, 44.5, 51.3, 43.2, 52.7, 42.0, 52.9, 41.1, 52.8, 40.0, 53.4, 39.2, 54.1, 38.9, 54.1, 37.2];
// prettier-ignore
const GULF = [47.9, 30.2, 49.5, 30.3, 50.5, 29.6, 51.3, 28.2, 52.5, 27.3, 54.5, 26.4, 56.2, 26.9, 57.2, 25.5, 58.8, 25.2, 61.6, 24.9, 65, 24.9, 65, 20, 59.8, 21.5, 58.8, 23.5, 57.5, 23.8, 56.4, 24.7, 56.3, 26.3, 55.5, 25.4, 54.0, 24.2, 52.0, 24.0, 51.6, 25.3, 51.0, 26.0, 50.1, 25.9, 49.6, 26.8, 48.9, 27.6, 48.4, 28.5, 47.9, 29.6];
/** Big cities, for bearings. */
const CITIES = [
  ["تهران", 51.39, 35.69],
  ["مشهد", 59.6, 36.3],
  ["اصفهان", 51.67, 32.65],
  ["شیراز", 52.53, 29.6],
  ["تبریز", 46.29, 38.08],
];

/**
 * The board, on 2048 by 1280 units scaled to the canvas: the map on the left, the address on the
 * right. With no location, only the board's frame and title.
 * @param {CanvasRenderingContext2D} g @param {number} w @param {number} h
 * @param {CafeLocation | null} loc
 */
export function drawLocation(g, w, h, loc) {
  const W = 2048,
    H = 1280;
  g.save();
  g.scale(w / W, h / H);
  g.fillStyle = "#f3ead9";
  g.fillRect(0, 0, W, H);
  // The map, framed, in its box.
  const mx = 60,
    my = 60,
    mw = 1240,
    mh = H - 120,
    lon0 = 43.4,
    lon1 = 64.2,
    lat0 = 24.2,
    lat1 = 40.2,
    k = Math.cos((32 * Math.PI) / 180),
    sc = Math.min(mw / ((lon1 - lon0) * k), mh / (lat1 - lat0)),
    ox = mx + (mw - (lon1 - lon0) * k * sc) / 2,
    oy = my + (mh - (lat1 - lat0) * sc) / 2,
    px = (/** @type {number} */ lon) => ox + (lon - lon0) * k * sc,
    py = (/** @type {number} */ lat) => oy + (lat1 - lat) * sc;
  g.fillStyle = "#e4dccb";
  g.fillRect(mx, my, mw, mh);
  g.save();
  g.beginPath();
  g.rect(mx, my, mw, mh);
  g.clip();
  const shape = (/** @type {number[]} */ pts) => {
    g.beginPath();
    for (let i = 0; i < pts.length; i += 2) g[i ? "lineTo" : "moveTo"](px(pts[i]), py(pts[i + 1]));
    g.closePath();
  };
  g.fillStyle = "#a9cbd6";
  shape(CASPIAN);
  g.fill();
  shape(GULF);
  g.fill();
  g.fillStyle = "#f7f1e4";
  g.strokeStyle = "#8a5a36";
  g.lineWidth = 5;
  g.lineJoin = "round";
  shape(IRAN);
  g.fill();
  g.stroke();
  g.direction = "rtl";
  g.textAlign = "center";
  g.fillStyle = "#4d7f95";
  g.font = `600 34px ${FONT}`;
  g.fillText("دریای خزر", px(51.2), py(39.6));
  g.fillText("خلیج فارس", px(51.6), py(26.6));
  g.fillText("دریای عمان", px(60.2), py(24.55));
  for (const [name, lon, lat] of CITIES) {
    g.fillStyle = "#6b5444";
    g.beginPath();
    g.arc(px(+lon), py(+lat), 9, 0, Math.PI * 2);
    g.fill();
    g.font = `500 30px ${FONT}`;
    g.fillText(String(name), px(+lon), py(+lat) + 42);
  }
  g.restore();
  g.strokeStyle = "#5a3a24";
  g.lineWidth = 6;
  g.strokeRect(mx, my, mw, mh);
  // North.
  g.fillStyle = "#5a3a24";
  g.beginPath();
  g.moveTo(mx + 70, my + 40);
  g.lineTo(mx + 92, my + 100);
  g.lineTo(mx + 70, my + 88);
  g.lineTo(mx + 48, my + 100);
  g.closePath();
  g.fill();
  g.font = `700 30px ${FONT}`;
  g.textAlign = "center";
  g.fillText("N", mx + 70, my + 140);
  // The info, on the right.
  const right = W - 70,
    colMid = (mx + mw + W) / 2 + 10;
  g.direction = "rtl";
  g.textAlign = "right";
  g.fillStyle = "#8a5a36";
  g.font = `700 40px ${FONT}`;
  g.fillText("موقعیت کافه", right, 150);
  g.fillStyle = "#2b1a10";
  g.font = `800 76px ${FONT}`;
  g.fillText(loc?.name || "کافیو", right, 250, W - mx - mw - 130);
  if (loc) {
    const x = px(loc.lng),
      y = py(loc.lat);
    // A pin with a soft ring round it.
    g.fillStyle = "rgba(214, 69, 44, 0.18)";
    g.beginPath();
    g.arc(x, y, 60, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#d6452c";
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(x - 30, y - 44, x - 34, y - 70, x, y - 92);
    g.bezierCurveTo(x + 34, y - 70, x + 30, y - 44, x, y);
    g.fill();
    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(x, y - 62, 12, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2b1a10";
    g.font = `800 40px ${FONT}`;
    g.textAlign = "center";
    g.fillText(loc.place.split("،").pop()?.trim() || loc.place, x, y + 58);
    g.textAlign = "right";
    g.fillStyle = "#5a3a24";
    g.font = `600 46px ${FONT}`;
    g.fillText(loc.place, right, 380, W - mx - mw - 130);
    g.font = `600 40px ${FONT}`;
    g.fillStyle = "#4a3020";
    let y2 = 460;
    for (const line of wrap(g, loc.address || "", W - mx - mw - 130).slice(0, 3)) {
      g.fillText(line, right, y2);
      y2 += 52;
    }
    g.font = `500 32px ${FONT}`;
    g.fillStyle = "#8a5a36";
    if (!loc.approx) g.fillText(coordsText(loc), right, Math.max(y2 + 40, 640));
  }
  // A note under the info.
  g.strokeStyle = "rgba(90, 58, 36, 0.35)";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(mx + mw + 70, H - 260);
  g.lineTo(right, H - 260);
  g.stroke();
  g.fillStyle = "#6b5444";
  g.font = `500 34px ${FONT}`;
  g.textAlign = "center";
  g.fillText("برای مسیریابی، جلوی تابلو بایستید", colMid, H - 180);
  g.fillText("و «دیدن موقعیت» را بزنید", colMid, H - 128);
  g.restore();
}

/** Splits text into lines no wider than `max`. @param {CanvasRenderingContext2D} g */
function wrap(g, text, max) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
