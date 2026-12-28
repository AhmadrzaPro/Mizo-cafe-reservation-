// The branch's menu on the customer's side: fetching it, what a pre-order looks like, and the
// coffees and drinks for the 3D menu board. Editing it is menu-editor.js.
import { cafeBaseUrl } from "./api.js";
import { html } from "./dom.js";
import { faDigits, formatToman } from "./format.js";
import { store } from "./state.js";

/** As on the server: at most this many different items, and this many of each. */
export const ORDER_LIMITS = { lines: 20, quantity: 20 };

let request = 0;
/** Fetches the current branch's menu into the store; null when it cannot be had. */
export async function fetchMenu() {
  const id = ++request;
  /** @type {import("./types").Menu | null} */
  let menu = null;
  try {
    const response = await fetch(`${cafeBaseUrl()}/menu`),
      data = await response.json();
    if (response.ok && Array.isArray(data.items)) menu = data;
  } catch {}
  // A later request, for another branch, answers for itself.
  if (id === request) store.menu = menu;
}

/** What was pre-ordered and its total, for a confirmation or a reservation's details. */
export const orderList = (/** @type {import("./types").Preorder | null | undefined} */ order) =>
  order &&
  html`<div class="order-list">
    <strong>پیش‌سفارش</strong>
    <ul>
      ${order.items.map((i) => html`<li><span>${faDigits(i.quantity)} × ${i.name}</span><span>${formatToman(i.priceRials * i.quantity)}</span></li>`)}
    </ul>
    <p><span>جمع، پرداخت در کافه</span><span>${formatToman(order.totalRials)}</span></p>
  </div>`;

/** Rials as thousands of toman, as the board prices them: 1,450,000 rials is «۱۴۵». */
const boardPrice = (/** @type {number} */ rials) =>
  (rials / 10000).toLocaleString("fa-IR", { maximumFractionDigits: 1 });

/**
 * The café's coffees, hot drinks and cold drinks with their prices, as the 3D board's three
 * columns; null when its menu has none, and the board shows its own list.
 * @returns {import("./floor3d/scenery.js").MenuColumn[] | null}
 */
export function boardMenu() {
  const items = store.menu?.items || [],
    columns = /** @type {const} */ ([
      ["coffee", "قهوه", "cup"],
      ["hot", "نوشیدنی‌های گرم", "mug"],
      ["cold", "نوشیدنی‌های سرد", "glass"],
    ]).map(([id, title, icon]) => ({
      title,
      icon,
      items: items
        .filter((i) => i.category === id)
        .slice(0, 12)
        .map((i) => [i.name, i.nameEn, boardPrice(i.priceRials)]),
    }));
  return columns.some((c) => c.items.length) ? columns : null;
}
