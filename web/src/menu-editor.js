// «منو و پیش‌سفارش» in the panel: the branch's items and prices by section, and whether customers
// can pre-order from them with a booking. The whole menu is saved at once.
import { cafeBaseUrl, readableError, safeResponseJson } from "./api.js";
import { saveSettings } from "./controls.js";
import { adminDialog, menuDialog } from "./dialogs.js";
import { byId, html, setHtml } from "./dom.js";
import { applyMenu } from "./floor3d/view.js";
import { faDigits, latinDigits } from "./format.js";
import { activeBranchProfile, fetchSettings } from "./profile.js";
import { store } from "./state.js";

/** @typedef {import("./types").MenuItem} MenuItem */
/** @type {import("./types").Menu["categories"]} */
let categories = [];
/** Whether there are changes not saved yet. */
let dirty = false;

/** A first menu to edit: name, English name and price in toman. */
const SAMPLE = /** @type {[MenuItem["category"], [string, string, number][]][]} */ ([
  [
    "coffee",
    [
      ["اسپرسو", "Espresso", 90000],
      ["آمریکانو", "Americano", 100000],
      ["کاپوچینو", "Cappuccino", 130000],
      ["لاته", "Latte", 140000],
      ["موکا", "Mocha", 155000],
    ],
  ],
  [
    "hot",
    [
      ["هات چاکلت", "Hot Chocolate", 150000],
      ["چای ماسالا", "Masala Chai", 130000],
      ["دمنوش به‌لیمو", "Lemon Verbena", 110000],
    ],
  ],
  [
    "cold",
    [
      ["آیس لاته", "Iced Latte", 150000],
      ["لیموناد", "Lemonade", 120000],
      ["موهیتو", "Mojito", 130000],
    ],
  ],
  [
    "food",
    [
      ["املت", "Omelette", 180000],
      ["کروک مادام", "Croque Madame", 290000],
    ],
  ],
  [
    "dessert",
    [
      ["چیزکیک", "Cheesecake", 180000],
      ["کیک شکلاتی", "Chocolate Cake", 160000],
    ],
  ],
]);

const priceText = (/** @type {number} */ rials) =>
  Number.isFinite(rials) ? Math.round(rials / 10).toLocaleString("fa-IR") : "";
/** The rials of a price typed in toman, in Persian or Latin digits; NaN when none is typed. */
const priceRials = (/** @type {string} */ text) => {
  const digits = latinDigits(text).replace(/\D/g, "");
  return digits ? Number(digits) * 10 : NaN;
};

/** @param {string} text @param {boolean} [bad] */
function status(text, bad = false) {
  const line = byId("menuStatus");
  line.textContent = text;
  line.classList.toggle("bad", bad);
}
function changed() {
  dirty = true;
  status("تغییرات هنوز ذخیره نشده است");
}
function renderSwitch() {
  const on = store.cafeSettings.preorderEnabled !== false;
  byId("menuPreorder").checked = on;
  byId("menuSwitchNote").textContent = on
    ? "مشتری در فرم رزرو می‌تواند از منو سفارش دهد."
    : "منو در فرم رزرو نمایش داده نمی‌شود.";
}

function render() {
  const draft = store.menuDraft;
  byId("menuSample").hidden = draft.length > 0;
  setHtml(
    byId("menuSections"),
    html`${categories.map(({ id, label }) => {
      const rows = draft.map((item, i) => ({ item, i })).filter(({ item }) => item.category === id);
      return html`<section class="menu-section" data-category="${id}">
        <header>
          <h3>${label}</h3>
          <small>${rows.length ? `${faDigits(rows.length)} قلم` : "خالی"}</small
          ><button type="button" data-menu-add="${id}">+ افزودن</button>
        </header>
        ${rows.map(
          ({ item, i }) =>
            html`<div class="menu-row${item.available ? "" : " off"}" data-row="${i}">
              <input
                data-field="name"
                value="${item.name}"
                maxlength="60"
                placeholder="نام، مثلاً لاته"
                aria-label="نام"
              /><input
                data-field="nameEn"
                value="${item.nameEn}"
                maxlength="60"
                dir="ltr"
                placeholder="Latte"
                aria-label="نام انگلیسی"
              /><label class="menu-price"
                ><input
                  data-field="price"
                  value="${priceText(item.priceRials)}"
                  inputmode="numeric"
                  maxlength="14"
                  placeholder="قیمت"
                  aria-label="قیمت به تومان"
                /><span>تومان</span></label
              ><label class="menu-available"
                ><input type="checkbox" data-field="available" ${item.available && html`checked`} />
                موجود</label
              ><button type="button" data-menu-remove aria-label="حذف ${item.name || "قلم"}">
                ✕
              </button>
            </div>`,
        )}
      </section>`;
    })}`,
  );
}

async function openMenuEditor() {
  adminDialog.close();
  status("");
  // Loaded before opening, so nothing already typed is overwritten.
  const [response] = await Promise.all([
    fetch(`${cafeBaseUrl()}/menu/all`).catch(() => null),
    fetchSettings(),
  ]);
  const data = response?.ok ? await response.json().catch(() => null) : null;
  byId("menuBranch").textContent = `منوی ${activeBranchProfile()?.name || "شعبه"}`;
  dirty = false;
  // Without the saved menu there is nothing to edit: saving then would replace it.
  byId("saveMenu").disabled = !data;
  categories = data?.categories || [];
  store.menuDraft = data?.items || [];
  renderSwitch();
  render();
  if (!data) {
    byId("menuSample").hidden = true;
    status("دریافت منو ممکن نشد؛ دوباره باز کنید.", true);
  }
  menuDialog.showModal();
}

async function saveMenu() {
  const button = byId("saveMenu");
  // A row left entirely empty is dropped; one with a name needs a price.
  const items = store.menuDraft.filter((i) => i.name.trim() || Number.isFinite(i.priceRials)),
    bad = items.find((i) => !i.name.trim() || !Number.isFinite(i.priceRials));
  if (bad) {
    status(
      bad.name.trim() ? `قیمت «${bad.name.trim()}» را بنویسید.` : "نام هر قلم را بنویسید.",
      true,
    );
    const row = document.querySelector(
      `#menuSections [data-row="${store.menuDraft.indexOf(bad)}"]`,
    );
    /** @type {HTMLInputElement | null | undefined} */ (
      row?.querySelector(`[data-field="${bad.name.trim() ? "price" : "name"}"]`)
    )?.focus();
    return;
  }
  button.disabled = true;
  status("در حال ذخیره…");
  try {
    const response = await fetch(`${cafeBaseUrl()}/menu`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items }),
      }),
      data = await safeResponseJson(response, "ذخیره منو انجام نشد.");
    if (!response.ok) throw new Error(data.message || "ذخیره منو انجام نشد.");
    dirty = false;
    store.menuDraft = data.items;
    store.menu = {
      ...data,
      items: data.items.filter((/** @type {MenuItem} */ i) => i.available),
    };
    applyMenu();
    render();
    status("منو ذخیره شد ✓");
  } catch (error) {
    status(readableError(error, "ذخیره منو انجام نشد؛ دوباره تلاش کنید."), true);
  } finally {
    button.disabled = false;
  }
}

export function wireMenuEditor() {
  byId("openMenuEditor").onclick = openMenuEditor;
  byId("saveMenu").onclick = saveMenu;
  byId("menuSampleFill").onclick = () => {
    store.menuDraft = SAMPLE.flatMap(([category, items]) =>
      items.map(([name, nameEn, toman]) => ({
        category,
        name,
        nameEn,
        priceRials: toman * 10,
        available: true,
      })),
    );
    render();
    changed();
  };
  byId("menuPreorder").onchange = async () => {
    const box = byId("menuPreorder"),
      on = box.checked;
    box.disabled = true;
    try {
      await saveSettings({ preorderEnabled: on });
      if (store.menu) store.menu.preorderEnabled = on;
      applyMenu();
    } catch {
      status("تغییر پیش‌سفارش ذخیره نشد؛ دوباره تلاش کنید.", true);
    } finally {
      box.disabled = false;
      renderSwitch();
    }
  };
  const list = byId("menuSections"),
    rowOf = (/** @type {EventTarget | null} */ target) => {
      const row = /** @type {HTMLElement | null} */ (
        /** @type {Element} */ (target).closest("[data-row]")
      );
      return row ? { row, item: store.menuDraft[Number(row.dataset.row)] } : null;
    };
  list.addEventListener("input", (event) => {
    const input = /** @type {HTMLInputElement} */ (event.target),
      hit = rowOf(input);
    if (!hit) return;
    const { row, item } = hit;
    if (input.dataset.field === "name") item.name = input.value;
    if (input.dataset.field === "nameEn") item.nameEn = input.value;
    if (input.dataset.field === "price") item.priceRials = priceRials(input.value);
    if (input.dataset.field === "available") {
      item.available = input.checked;
      row.classList.toggle("off", !input.checked);
    }
    changed();
  });
  // Grouped digits once a price is typed.
  list.addEventListener("focusout", (event) => {
    const input = /** @type {HTMLInputElement} */ (event.target),
      hit = input.dataset.field === "price" ? rowOf(input) : null;
    if (hit) input.value = priceText(hit.item.priceRials);
  });
  list.addEventListener("click", (event) => {
    const target = /** @type {Element} */ (event.target),
      add = /** @type {HTMLElement | null} */ (target.closest("[data-menu-add]"));
    if (add) {
      store.menuDraft.push({
        category: /** @type {MenuItem["category"]} */ (add.dataset.menuAdd),
        name: "",
        nameEn: "",
        priceRials: NaN,
        available: true,
      });
      render();
      /** @type {HTMLInputElement | null} */ (
        list.querySelector(`[data-row="${store.menuDraft.length - 1}"] input`)
      )?.focus();
      return;
    }
    const hit = target.closest("[data-menu-remove]") ? rowOf(target) : null;
    if (!hit) return;
    store.menuDraft.splice(Number(hit.row.dataset.row), 1);
    render();
    changed();
  });
  // Leaving with unsaved changes asks first, from the back button and from Esc.
  const leave = () => !dirty || confirm("تغییرات منو ذخیره نشده است. بدون ذخیره برمی‌گردید؟");
  menuDialog.addEventListener("cancel", (event) => {
    if (!leave()) event.preventDefault();
  });
  menuDialog.addEventListener(
    "click",
    (event) => {
      if (/** @type {Element} */ (event.target).closest(".dialog-close") && !leave())
        event.stopPropagation();
    },
    true,
  );
}
