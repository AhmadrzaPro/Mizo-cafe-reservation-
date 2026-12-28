// A branch's menu, and what customers pre-order from it with a booking. Staff with menu rights
// replace the whole menu at once; customers see the available items. A pre-ordered line keeps the
// name and price it was ordered at; it is paid at the café.
import { reply } from "./http.js";
import { randomId } from "./util/ids.js";

/** The menu's sections, in the order they are shown. */
export const MENU_CATEGORIES = Object.freeze([
  { id: "coffee", label: "قهوه" },
  { id: "hot", label: "نوشیدنی‌های گرم" },
  { id: "cold", label: "نوشیدنی‌های سرد" },
  { id: "food", label: "صبحانه و غذا" },
  { id: "dessert", label: "کیک و دسر" },
]);
const CATEGORY_IDS = MENU_CATEGORIES.map((c) => c.id);
export const MENU_LIMITS = Object.freeze({
  items: 150,
  lines: 20,
  quantity: 20,
  maxPriceRials: 100000000,
});

/** @typedef {{ id: string, category: string, name: string, nameEn: string, priceRials: number, available: boolean }} MenuItem */

/** @param {Record<string, any>} row @returns {MenuItem} */
const menuItem = (row) => ({
  id: row.id,
  category: row.category,
  name: row.name,
  nameEn: row.name_en || "",
  priceRials: Number(row.price_rials),
  available: Boolean(row.available),
});

/**
 * The branch's menu in its order: every item for staff, the available ones otherwise.
 * @param {D1Database} db @param {{ id: string }} branch
 */
export async function menuItems(db, branch, all = false) {
  const result = await db
    .prepare(
      `SELECT id,category,name,name_en,price_rials,available FROM menu_items WHERE branch_id=?${all ? "" : " AND available=1"} ORDER BY sort_order,rowid`,
    )
    .bind(branch.id)
    .all();
  return (result.results || []).map(menuItem);
}

/**
 * The menu as a café's page shows it: its sections and whether items can be pre-ordered.
 * @param {D1Database} db @param {{ id: string }} branch @param {{ preorderEnabled?: boolean }} settings
 */
export async function readMenu(db, branch, settings, all = false) {
  const items = await menuItems(db, branch, all);
  return {
    categories: MENU_CATEGORIES,
    preorderEnabled: settings.preorderEnabled !== false,
    items,
  };
}

/**
 * Replaces the branch's menu. Items keep their id when it is already one of this branch's; any
 * other is a new item. Items left out are removed: lines already pre-ordered keep their name and
 * price.
 * @param {D1Database} db @param {{ id: string }} branch @param {any} body @param {{ preorderEnabled?: boolean }} settings
 */
export async function writeMenu(db, branch, body, settings) {
  const input = Array.isArray(body?.items) ? body.items : null;
  if (!input) return reply({ error: "invalid_menu", message: "فهرست منو معتبر نیست." }, 400);
  if (input.length > MENU_LIMITS.items)
    return reply(
      {
        error: "menu_too_long",
        message: `منو حداکثر ${MENU_LIMITS.items.toLocaleString("fa-IR")} قلم دارد.`,
      },
      400,
    );
  const items = [];
  for (const raw of input) {
    const name = String(raw?.name || "")
        .trim()
        .slice(0, 60),
      price = Number(raw?.priceRials);
    if (!name)
      return reply({ error: "menu_name_required", message: "نام هر قلم را بنویسید." }, 400);
    if (!CATEGORY_IDS.includes(raw?.category))
      return reply({ error: "invalid_category", message: `دسته‌ی «${name}» معتبر نیست.` }, 400);
    if (!Number.isInteger(price) || price < 0 || price > MENU_LIMITS.maxPriceRials)
      return reply({ error: "invalid_price", message: `قیمت «${name}» معتبر نیست.` }, 400);
    items.push({
      id: typeof raw.id === "string" ? raw.id.slice(0, 80) : "",
      category: raw.category,
      name,
      nameEn: String(raw?.nameEn || "")
        .trim()
        .slice(0, 60),
      priceRials: price,
      available: raw?.available !== false,
    });
  }
  const own = new Set(
      (
        (await db.prepare("SELECT id FROM menu_items WHERE branch_id=?").bind(branch.id).all())
          .results || []
      ).map((r) => String(r.id)),
    ),
    seen = new Set(),
    now = new Date().toISOString();
  for (const item of items) {
    if (!own.has(item.id) || seen.has(item.id)) item.id = randomId("menu");
    seen.add(item.id);
  }
  // The kept ids travel as one JSON value: a long menu has more items than D1 allows parameters.
  const statements = [
    db
      .prepare(
        "DELETE FROM menu_items WHERE branch_id=? AND id NOT IN (SELECT value FROM json_each(?))",
      )
      .bind(branch.id, JSON.stringify(items.map((i) => i.id))),
  ];
  // Sections first, in their fixed order; within a section, the order the staff gave.
  const ordered = CATEGORY_IDS.flatMap((category) => items.filter((i) => i.category === category));
  ordered.forEach((item, index) =>
    statements.push(
      db
        .prepare(
          "INSERT INTO menu_items (id,branch_id,category,name,name_en,price_rials,available,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET category=excluded.category,name=excluded.name,name_en=excluded.name_en,price_rials=excluded.price_rials,available=excluded.available,sort_order=excluded.sort_order,updated_at=excluded.updated_at WHERE menu_items.branch_id=excluded.branch_id",
        )
        .bind(
          item.id,
          branch.id,
          item.category,
          item.name,
          item.nameEn,
          item.priceRials,
          item.available ? 1 : 0,
          index,
          now,
          now,
        ),
    ),
  );
  await db.batch(statements);
  return reply(await readMenu(db, branch, settings, true));
}

/**
 * The lines of a pre-order, priced from the branch's menu as it is now. Answers an error reply
 * for a pre-order the branch does not take, or an item that is not on its menu or not available.
 * @param {D1Database} db @param {{ id: string }} branch @param {unknown} input @param {{ preorderEnabled?: boolean }} settings
 * @returns {Promise<{ lines: { menuItemId: string, name: string, priceRials: number, quantity: number }[] } | { error: Response }>}
 */
export async function preorderLines(db, branch, input, settings) {
  if (input === undefined || input === null) return { lines: [] };
  if (!Array.isArray(input))
    return { error: reply({ error: "invalid_preorder", message: "پیش‌سفارش معتبر نیست." }, 400) };
  const quantities = new Map(),
    badQuantity = () => ({
      error: reply(
        {
          error: "invalid_preorder",
          message: `تعداد هر قلم باید بین ۱ تا ${MENU_LIMITS.quantity.toLocaleString("fa-IR")} باشد.`,
        },
        400,
      ),
    });
  for (const raw of input) {
    const id = typeof raw?.id === "string" ? raw.id : "",
      quantity = Number(raw?.quantity);
    if (!id || !Number.isInteger(quantity) || quantity < 1) return badQuantity();
    // The same item twice is added up.
    const sum = (quantities.get(id) || 0) + quantity;
    if (sum > MENU_LIMITS.quantity) return badQuantity();
    quantities.set(id, sum);
  }
  if (!quantities.size) return { lines: [] };
  if (settings.preorderEnabled === false)
    return {
      error: reply({ error: "preorder_disabled", message: "این شعبه پیش‌سفارش نمی‌پذیرد." }, 409),
    };
  if (quantities.size > MENU_LIMITS.lines)
    return {
      error: reply(
        {
          error: "invalid_preorder",
          message: `پیش‌سفارش حداکثر ${MENU_LIMITS.lines.toLocaleString("fa-IR")} قلم مختلف دارد.`,
        },
        400,
      ),
    };
  const ids = [...quantities.keys()],
    result = await db
      .prepare(
        `SELECT id,name,price_rials FROM menu_items WHERE branch_id=? AND available=1 AND id IN (${ids.map(() => "?").join(",")})`,
      )
      .bind(branch.id, ...ids)
      .all(),
    rows = new Map((result.results || []).map((r) => [String(r.id), r]));
  if (rows.size !== ids.length)
    return {
      error: reply(
        {
          error: "menu_item_unavailable",
          message: "یکی از اقلام پیش‌سفارش دیگر در منو نیست؛ منو را دوباره ببینید.",
        },
        409,
      ),
    };
  return {
    lines: ids.map((id) => {
      const row = /** @type {Record<string, any>} */ (rows.get(id));
      return {
        menuItemId: id,
        name: row.name,
        priceRials: Number(row.price_rials),
        quantity: quantities.get(id),
      };
    }),
  };
}

/** @param {{ priceRials: number, quantity: number }[]} lines */
export const preorderTotal = (lines) => lines.reduce((s, l) => s + l.priceRials * l.quantity, 0);

/**
 * A booking's pre-order as the API answers it, or null without one.
 * @param {{ name: string, priceRials: number, quantity: number }[]} lines
 */
export const preorderSummary = (lines) =>
  lines.length
    ? {
        items: lines.map((l) => ({ name: l.name, priceRials: l.priceRials, quantity: l.quantity })),
        totalRials: preorderTotal(lines),
      }
    : null;

/**
 * The pre-ordered lines of these reservations, by reservation id.
 * @param {D1Database} db @param {string[]} reservationIds
 */
export async function preorderLinesOf(db, reservationIds) {
  /** @type {Map<string, { name: string, priceRials: number, quantity: number }[]>} */
  const byReservation = new Map();
  for (let i = 0; i < reservationIds.length; i += 80) {
    const chunk = reservationIds.slice(i, i + 80);
    if (!chunk.length) break;
    const result = await db
      .prepare(
        `SELECT reservation_id,name,price_rials,quantity FROM reservation_items WHERE reservation_id IN (${chunk.map(() => "?").join(",")}) ORDER BY rowid`,
      )
      .bind(...chunk)
      .all();
    for (const row of result.results || []) {
      const list = byReservation.get(String(row.reservation_id)) || [];
      list.push({
        name: String(row.name),
        priceRials: Number(row.price_rials),
        quantity: Number(row.quantity),
      });
      byReservation.set(String(row.reservation_id), list);
    }
  }
  return byReservation;
}
