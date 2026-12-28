// Draws what a café shares of its booking page, on a canvas: an A4 poster for the shop window, an
// Instagram story and a plain QR code. The picture is the café's own 3D front at dusk.
import { encode } from "uqr";

/** @typedef {"poster" | "story" | "qr"} Design */
/**
 * @typedef {object} Art
 * @property {Design} design @property {"light" | "dark"} theme
 * @property {string} cafe the café's name @property {string} place the branch and city
 * @property {string} headline
 * @property {string} link the readable address, without https @property {string} qrLink
 * @property {CanvasImageSource | null} photo
 */

/** Pixels of each design: A4 at 300 dots an inch, a story at Instagram's size, a square. */
export const SIZES = {
  poster: { w: 2480, h: 3508, photo: 1720 },
  story: { w: 1080, h: 1920, photo: 1130 },
  qr: { w: 1200, h: 1200, photo: 0 },
};
const THEMES = {
  light: { bg: "#f7f3ed", ink: "#2a211b", soft: "#75675c", accent: "#a65f2e" },
  dark: { bg: "#221812", ink: "#fbf5ec", soft: "#c9b8a7", accent: "#e0a066" },
};
const FONT = "Vazirmatn, Tahoma, sans-serif";

/**
 * The code's squares with its quiet zone, dark on white: cameras read that best in any theme.
 * @param {CanvasRenderingContext2D} g @param {string} text
 * @param {number} x @param {number} y @param {number} size
 */
export function drawQr(g, text, x, y, size) {
  const { data, size: n } = encode(text, { ecc: "M", border: 4 }),
    // Whole pixels, so no hairlines show between the squares.
    cell = Math.floor(size / n),
    pad = Math.floor((size - cell * n) / 2);
  g.fillStyle = "#fff";
  g.fillRect(x, y, size, size);
  g.fillStyle = "#191410";
  data.forEach((row, r) =>
    row.forEach((dark, c) => {
      if (dark) g.fillRect(x + pad + c * cell, y + pad + r * cell, cell, cell);
    }),
  );
}

/**
 * One centred line, set smaller when it would not fit its width.
 * @param {CanvasRenderingContext2D} g @param {string} text
 * @param {{ x: number, y: number, size: number, width: number, weight?: number, color: string, ltr?: boolean }} o
 */
function line(g, text, { x, y, size, width, weight = 400, color, ltr = false }) {
  g.direction = ltr ? "ltr" : "rtl";
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.fillStyle = color;
  let fitted = size;
  do g.font = `${weight} ${fitted}px ${FONT}`;
  while (g.measureText(text).width > width && (fitted -= 2) > 12);
  g.fillText(text, x, y);
}
/** @param {CanvasRenderingContext2D} g */
function rounded(g, x, y, w, h, r, color) {
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}
/** The café's picture across the top; without 3D, its place in a plain warm colour. */
function picture(g, photo, w, h) {
  if (photo) return g.drawImage(photo, 0, 0, w, h);
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#4a3326");
  sky.addColorStop(1, "#c98a68");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
}

/** @param {HTMLCanvasElement} canvas @param {Art} art */
export async function drawArt(canvas, art) {
  const { w, h, photo } = SIZES[art.design],
    t = THEMES[art.theme],
    g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  // Text drawn before its font has loaded would keep the fallback's shapes.
  await Promise.all(
    [400, 600, 800].map((weight) =>
      document.fonts.load(`${weight} 80px Vazirmatn`, art.cafe + art.headline).catch(() => null),
    ),
  );
  canvas.width = w;
  canvas.height = h;
  g.fillStyle = art.design === "qr" ? "#fff" : t.bg;
  g.fillRect(0, 0, w, h);
  const x = w / 2;
  if (art.design === "qr") return drawQr(g, art.qrLink, 0, 0, w);
  picture(g, art.photo, w, photo);
  if (art.design === "story") {
    // Instagram's own bars cover the top and the last 340 pixels: nothing to read is there.
    line(g, art.headline, { x, y: 1262, size: 66, width: 940, weight: 800, color: t.ink });
    line(g, `${art.cafe} · ${art.place}`, { x, y: 1342, size: 38, width: 940, color: t.soft });
    rounded(g, 110, 1404, 860, 136, 68, t.accent);
    line(g, "رزرو میز", {
      x,
      y: 1488,
      size: 50,
      width: 780,
      weight: 800,
      color: art.theme === "dark" ? "#221812" : "#fff",
    });
    return;
  }
  const code = 1000,
    top = photo - 210;
  // The code's white card laps over the picture's edge.
  g.shadowColor = "#0005";
  g.shadowBlur = 70;
  g.shadowOffsetY = 20;
  rounded(g, x - code / 2 - 40, top, code + 80, code + 80, 70, "#fff");
  g.shadowColor = "transparent";
  drawQr(g, art.qrLink, x - code / 2, top + 40, code);
  line(g, art.headline, { x, y: 2800, size: 150, width: 2160, weight: 800, color: t.ink });
  line(g, "دوربین گوشی را روی کد بگیرید و میزتان را روی نقشه‌ی کافه انتخاب کنید", {
    x,
    y: 2940,
    size: 66,
    width: 2160,
    color: t.soft,
  });
  line(g, art.link, { x, y: 3090, size: 72, width: 2160, weight: 600, color: t.accent, ltr: true });
  g.fillStyle = t.soft;
  g.globalAlpha = 0.35;
  g.fillRect(x - 160, 3182, 320, 4);
  g.globalAlpha = 1;
  line(g, art.cafe, { x, y: 3310, size: 92, width: 2160, weight: 800, color: t.ink });
  line(g, art.place, { x, y: 3400, size: 52, width: 2160, color: t.soft });
}
