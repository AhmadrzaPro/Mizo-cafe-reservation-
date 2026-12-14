// Input for walking through the café in first person (engine.js "walk" view): WASD or the arrow
// keys, dragging to look around (like a street view: the room follows the finger), the mouse wheel
// to step, and on touch screens a joystick. The engine reads it once a frame.

/**
 * @param {HTMLElement} surface where dragging looks around (the canvas)
 * @param {HTMLElement} container where the joystick is drawn
 */
export function createWalker(surface, container) {
  let on = false;
  /** @type {Set<string>} */
  const keys = new Set();
  const look = { dx: 0, dy: 0 };
  let wheel = 0;
  /** @type {{ id: number, x: number, y: number } | null} */
  let drag = null;
  const stick = { x: 0, y: 0, id: -1 };

  const typing = (e) =>
    /** @type {HTMLElement} */ (e.target)?.closest?.("input, textarea, select, [contenteditable]");
  const onKey = (e) => {
    // Not while typing, nor while a dialog (tracking, the staff panel) is over the café.
    if (!on || typing(e) || document.querySelector("dialog[open]")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.code;
    if (
      [
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "ShiftLeft",
        "ShiftRight",
        "KeyQ",
        "KeyE",
      ].includes(k)
    ) {
      keys.add(k);
      if (k.startsWith("Arrow")) e.preventDefault();
    }
  };
  const onKeyUp = (e) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKeyUp);
  addEventListener("blur", onBlur);

  const onDown = (e) => {
    if (!on || drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onMove = (e) => {
    if (!on || !drag || e.pointerId !== drag.id) return;
    look.dx += e.clientX - drag.x;
    look.dy += e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  const onUp = (e) => {
    if (drag && e.pointerId === drag.id) drag = null;
  };
  const onWheel = (e) => {
    if (!on) return;
    e.preventDefault();
    wheel += -Math.sign(e.deltaY) * 0.7;
  };
  surface.addEventListener("pointerdown", onDown);
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
  addEventListener("pointercancel", onUp);
  surface.addEventListener("wheel", onWheel, { passive: false });

  // The joystick: shown by CSS only on touch screens, and only while walking.
  const base = document.createElement("div"),
    knob = document.createElement("div");
  base.className = "walk-stick";
  base.setAttribute("aria-hidden", "true");
  knob.className = "walk-knob";
  base.append(knob);
  container.append(base);
  const R = 44;
  const setStick = (e) => {
    const r = base.getBoundingClientRect(),
      dx = e.clientX - (r.left + r.width / 2),
      dy = e.clientY - (r.top + r.height / 2),
      len = Math.hypot(dx, dy),
      k = len > R ? R / len : 1;
    stick.x = (dx * k) / R;
    stick.y = (dy * k) / R;
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  };
  base.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    stick.id = e.pointerId;
    base.setPointerCapture(e.pointerId);
    base.classList.add("on");
    setStick(e);
  });
  base.addEventListener("pointermove", (e) => {
    if (e.pointerId === stick.id) setStick(e);
  });
  const release = (e) => {
    if (e.pointerId !== stick.id) return;
    stick.id = -1;
    stick.x = stick.y = 0;
    knob.style.transform = "";
    base.classList.remove("on");
  };
  base.addEventListener("pointerup", release);
  base.addEventListener("pointercancel", release);

  return {
    enable(/** @type {boolean} */ next) {
      on = next;
      base.classList.toggle("shown", next);
      if (!next) {
        keys.clear();
        drag = null;
        look.dx = look.dy = wheel = 0;
      }
    },
    /** Whether a drag to look around is under way (so a released pointer is not a tap). */
    dragging: () => Boolean(drag),
    /**
     * This frame's intent: forward and sideways in -1..1, turning in -1..1, running, the look
     * drag in pixels and the wheel's steps; the drag and wheel are used up.
     */
    read() {
      const k = (c) => (keys.has(c) ? 1 : 0);
      const out = {
        forward: k("KeyW") + k("ArrowUp") - k("KeyS") - k("ArrowDown") - stick.y,
        strafe: k("KeyD") - k("KeyA") + stick.x,
        turn: k("ArrowLeft") + k("KeyQ") - k("ArrowRight") - k("KeyE"),
        run: keys.has("ShiftLeft") || keys.has("ShiftRight"),
        dx: look.dx,
        dy: look.dy,
        wheel,
      };
      look.dx = look.dy = wheel = 0;
      out.forward = Math.max(-1, Math.min(1, out.forward));
      out.strafe = Math.max(-1, Math.min(1, out.strafe));
      return out;
    },
    dispose() {
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKeyUp);
      removeEventListener("blur", onBlur);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onUp);
      base.remove();
    },
  };
}
