// Cafiew's sales page for cafés (the page without a café): the prices, founding places, trial
// length and SMS allowance come from the server, so the page follows the platform's settings.
import { byId } from "./dom.js";
import { faCount, faDigits, formatToman } from "./format.js";

/** @typedef {import("./types").Pricing} Pricing */

/** Every element showing the value `key`. @param {string} key */
const slots = (key) =>
  /** @type {HTMLElement[]} */ ([...document.querySelectorAll(`[data-p="${key}"]`)]);
/** @param {string} key @param {string} text */
const fill = (key, text) => {
  for (const element of slots(key)) {
    element.textContent = text;
    element.hidden = !text;
  }
};
/** Toman without the unit, for prices set beside their own "تومان در ماه". @param {number} rials */
const toman = (rials) => formatToman(rials).replace(/\s*تومان$/, "");

/** @param {Pricing} pricing */
export function renderPricing(pricing) {
  const founding = pricing.founding,
    monthly = founding ? founding.priceRials : pricing.unitPriceRials,
    annualMonths = pricing.annualMonthsCharged;
  fill("trialDays", faDigits(pricing.trialDays));
  fill("fromPrice", formatToman(monthly));
  fill("monthly", toman(monthly));
  fill("monthlyList", founding ? formatToman(pricing.unitPriceRials) : "");
  fill("annual", toman(monthly * annualMonths));
  fill("annualList", founding ? formatToman(pricing.unitPriceRials * annualMonths) : "");
  fill("annualSaving", annualMonths < 12 ? `${faDigits(12 - annualMonths)} ماه رایگان` : "");
  fill("annualLine", `۱۲ ماه با قیمت ${faDigits(annualMonths)} ماه، ۳۶۵ روز اشتراک`);
  fill("extraBranchLine", `هر شعبه‌ی دیگر ${formatToman(pricing.extraBranchPriceRials)} در ماه`);
  fill("extraBranch", `${formatToman(pricing.extraBranchPriceRials)} در ماه`);
  const sms = pricing.smsPerBranch
    ? `${faCount(pricing.smsPerBranch)} پیامک تأیید و یادآوری در ماه برای هر شعبه`
    : "پیامک تأیید و یادآوری بدون سقف";
  fill("smsLine", sms);
  fill(
    "smsPackLine",
    pricing.smsPack
      ? `بسته‌ی ${faCount(pricing.smsPack.size)} پیامکی: ${formatToman(pricing.smsPack.priceRials)}`
      : "",
  );
  fill(
    "smsFaq",
    (pricing.smsPerBranch
      ? `هر شعبه در هر ۳۰ روز ${faCount(pricing.smsPerBranch)} پیامک تأیید و یادآوری دارد که جزو اشتراک است.`
      : "پیامک‌های تأیید و یادآوری جزو اشتراک است و سقف ندارد.") +
      (pricing.smsPack
        ? ` اگر بیشتر لازم داشتید، از داخل پنل بسته‌ی ${faCount(pricing.smsPack.size)} پیامکی را ${formatToman(pricing.smsPack.priceRials)} بخرید.`
        : ""),
  );
  const foundingText = founding
    ? `قیمت ویژه‌ی ${faDigits(founding.cafes)} کافه‌ی اول: ${faDigits(founding.discountPercent)}٪ تخفیف به مدت ${faDigits(founding.months)} ماه · ${faDigits(founding.placesLeft)} جا باقی مانده`
    : "";
  fill(
    "foundingPlaces",
    founding ? `${faDigits(founding.placesLeft)} جای خالی برای قیمت ویژه‌ی کافه‌های اول` : "",
  );
  for (const element of /** @type {HTMLElement[]} */ ([
    ...document.querySelectorAll("[data-founding]"),
  ])) {
    if (!element.querySelector("[data-p]")) element.textContent = foundingText;
    element.hidden = !founding;
  }
  const showcase = /** @type {HTMLAnchorElement} */ (byId("landingShowcase"));
  showcase.hidden = !pricing.showcase;
  if (pricing.showcase) {
    showcase.href = pricing.showcase.url;
    showcase.textContent = `دیدن ${pricing.showcase.name}، کافه‌ی نمونه`;
  }
  const support = byId("landingSupport");
  support.hidden = !pricing.supportPhone;
  if (pricing.supportPhone)
    support.textContent = `پشتیبانی و فروش: ${faDigits(pricing.supportPhone)}`;
}

/** Loads the price list onto the sales page. The page reads well without it. */
export async function showLanding() {
  try {
    const response = await fetch("/api/pricing");
    if (response.ok) renderPricing(await response.json());
  } catch {
    // Prices stay as "—"; every other part of the page works.
  }
}
