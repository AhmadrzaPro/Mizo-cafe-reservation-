// The terms (/terms) and privacy (/privacy) pages. Their text is in web/legal; who runs the platform
// and how to reach them comes from the environment.
import { legalPages } from "./site-content.js";
import { normalizeDigits } from "./util/mobile.js";

const escapeHtml = (/** @type {string} */ text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** The platform's name, address and contacts, as far as they are set. @param {import("./types").Env} env */
function operatorHtml(env) {
  const value = (/** @type {string | undefined} */ text) => escapeHtml(String(text || "").trim()),
    name = value(env.OPERATOR_NAME),
    address = value(env.OPERATOR_ADDRESS),
    phone = value(env.SUPPORT_PHONE),
    email = value(env.SUPPORT_EMAIL),
    lines = [
      name && `گرداننده‌ی کافیو: ${name}`,
      address && `نشانی: ${address}`,
      phone &&
        `تلفن: <a href="tel:${normalizeDigits(phone).replace(/[^\d+]/g, "")}" dir="ltr">${phone}</a>`,
      email && `ایمیل: <a href="mailto:${email}" dir="ltr">${email}</a>`,
    ].filter(Boolean);
  return lines.length
    ? `<ul>${lines.map((line) => `<li>${line}</li>`).join("")}</ul>`
    : "<p>برای هر سؤال یا درخواستی، با کافه‌ای که در آن رزرو کرده‌اید تماس بگیرید.</p>";
}

/** The page at this path, or null. @param {string} pathname @param {import("./types").Env} env */
export function legalPage(pathname, env) {
  const path = pathname.replace(/\/$/, "");
  return Object.hasOwn(legalPages, path)
    ? legalPages[path].replace("<!--operator-->", () => operatorHtml(env))
    : null;
}
