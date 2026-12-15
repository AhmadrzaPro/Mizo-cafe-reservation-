// The visitor arriving at a café's 3D floor: asked their first name and whether they walk as a man
// or a woman, once per device. The host at the door greets them by name, and each arrival is
// recorded for the branch (worker/src/visitors.js), with a token kept on the device so a return
// visit counts on the same record.
import { cafeBaseUrl } from "./api.js";
import { byId } from "./dom.js";
import { store } from "./state.js";

/** @typedef {{ name: string, gender: "male" | "female" | "" }} Guest */

const GUEST_KEY = "mizo.guest";
const tokenKey = () => `mizo.guest-token:${store.currentCafeSlug}/${store.currentBranch}`;

/** The visitor this device remembers, or null if they were never asked. @returns {Guest | null} */
export function rememberedGuest() {
  try {
    const g = JSON.parse(localStorage.getItem(GUEST_KEY) || "null");
    if (g && typeof g.name === "string" && ["male", "female", ""].includes(g.gender)) return g;
  } catch {}
  return null;
}
/** @param {Guest} g */
function remember(g) {
  try {
    localStorage.setItem(GUEST_KEY, JSON.stringify(g));
  } catch {}
}

/**
 * Asks the visitor who they are. Resolves with their answer, or with a nameless guest if they
 * prefer not to say.
 * @param {Guest | null} [current] filled in when changing an earlier answer
 * @returns {Promise<Guest>}
 */
export function askGuest(current = null) {
  const dialog = /** @type {HTMLDialogElement} */ (byId("guestDialog")),
    form = /** @type {HTMLFormElement} */ (byId("guestForm")),
    name = /** @type {HTMLInputElement} */ (byId("guestName")),
    error = byId("guestError");
  byId("guestCafe").textContent = `خوش آمدید به ${store.cafeProfile?.cafe?.name || "کافه"}`;
  name.value = current?.name || "";
  form.querySelectorAll("input[name=guestGender]").forEach((input) => {
    const radio = /** @type {HTMLInputElement} */ (input);
    radio.checked = radio.value === current?.gender;
  });
  error.hidden = true;
  return new Promise((resolve) => {
    const finish = (/** @type {Guest} */ g) => {
      form.onsubmit = null;
      byId("guestSkip").onclick = null;
      dialog.oncancel = null;
      if (dialog.open) dialog.close();
      remember(g);
      resolve(g);
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      const picked = /** @type {HTMLInputElement | null} */ (
          form.querySelector("input[name=guestGender]:checked")
        ),
        value = name.value.replace(/\s+/g, " ").trim();
      if (!value || !picked) {
        error.textContent = !value
          ? "لطفاً اسمتان را بنویسید."
          : "لطفاً «خانم» یا «آقا» را انتخاب کنید.";
        error.hidden = false;
        return;
      }
      finish({ name: value.slice(0, 40), gender: /** @type {"male" | "female"} */ (picked.value) });
    };
    const skip = () => finish({ name: "", gender: "" });
    byId("guestSkip").onclick = skip;
    // Escape closes the dialog: the same as not saying.
    dialog.oncancel = (e) => {
      e.preventDefault();
      skip();
    };
    dialog.showModal();
    setTimeout(() => name.focus(), 50);
  });
}

/**
 * Records the visitor's arrival at this branch. A guest who gave no name is not recorded. Never
 * throws: the visit is not worth an error on the page.
 * @param {Guest} g
 */
export async function recordGuest(g, { once = false } = {}) {
  if (!g.name || !g.gender) return;
  let token = "";
  try {
    // Coming in counts once a browser session: a reload is not a new visit.
    if (once && sessionStorage.getItem(`${tokenKey()}:seen`)) return;
    token = localStorage.getItem(tokenKey()) || "";
  } catch {}
  try {
    const response = await fetch(`${cafeBaseUrl()}/visitors`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: g.name, gender: g.gender, ...(token ? { token } : {}) }),
    });
    if (!response.ok) return;
    const data = await response.json();
    if (typeof data.token === "string") localStorage.setItem(tokenKey(), data.token);
    sessionStorage.setItem(`${tokenKey()}:seen`, "1");
  } catch {}
}
