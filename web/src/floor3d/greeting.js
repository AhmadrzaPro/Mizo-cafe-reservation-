// The host's greeting at the door: a speech bubble with the visitor's name, drawn on a canvas.
import { FONT } from "./paint.js";

/**
 * The greeting's two lines: "سلام سارا خانم!" or "سلام علی آقا!" (just the name if the visitor did
 * not say which, or a plain hello without a name), and a welcome to the café.
 * @param {string} name @param {string} cafe @param {"male" | "female"} [gender]
 */
export function greetingLines(name, cafe, gender) {
  const title = gender === "female" ? " خانم" : gender === "male" ? " آقا" : "";
  return [name ? `سلام ${name}${title}!` : "سلام!", `به ${cafe || "کافه"} خوش آمدید`];
}

/**
 * A speech bubble, its tail pointing down at the host, on 1024 by 300 units scaled to the canvas.
 * @param {CanvasRenderingContext2D} g @param {number} w @param {number} h
 * @param {string} name @param {string} cafe @param {"male" | "female"} [gender]
 */
export function drawGreeting(g, w, h, name, cafe, gender) {
  const W = 1024,
    H = 300,
    [hello, welcome] = greetingLines(name, cafe, gender);
  g.save();
  g.scale(w / W, h / H);
  g.clearRect(0, 0, W, H);
  const fit = (
    /** @type {string} */ text,
    /** @type {number} */ size,
    /** @type {number} */ weight,
  ) => {
    g.font = `${weight} ${size}px ${FONT}`;
    const width = g.measureText(text).width;
    return width > 860 ? Math.floor((size * 860) / width) : size;
  };
  const helloSize = fit(hello, 76, 800),
    welcomeSize = fit(welcome, 48, 600);
  g.font = `800 ${helloSize}px ${FONT}`;
  const helloW = g.measureText(hello).width;
  g.font = `600 ${welcomeSize}px ${FONT}`;
  const bw = Math.min(W - 20, Math.max(helloW, g.measureText(welcome).width) + 120),
    x = (W - bw) / 2,
    y = 10,
    bh = 230,
    r = 46;
  // The bubble and its tail, with a soft shadow.
  g.shadowColor = "rgba(40, 24, 12, 0.35)";
  g.shadowBlur = 18;
  g.shadowOffsetY = 6;
  g.fillStyle = "#fffaf3";
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + bw, y, x + bw, y + bh, r);
  g.arcTo(x + bw, y + bh, x, y + bh, r);
  g.lineTo(W / 2 + 34, y + bh);
  g.lineTo(W / 2, y + bh + 48);
  g.lineTo(W / 2 - 34, y + bh);
  g.arcTo(x, y + bh, x, y, r);
  g.arcTo(x, y, x + bw, y, r);
  g.closePath();
  g.fill();
  g.shadowColor = "transparent";
  g.strokeStyle = "#c98b52";
  g.lineWidth = 6;
  g.stroke();
  g.direction = "rtl";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#3b2414";
  g.font = `800 ${helloSize}px ${FONT}`;
  g.fillText(hello, W / 2, y + 82);
  g.fillStyle = "#8a5530";
  g.font = `600 ${welcomeSize}px ${FONT}`;
  g.fillText(welcome, W / 2, y + 165);
  g.restore();
}
