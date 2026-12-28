import { adminDialog, subscriptionDialog } from "./dialogs.js";
import { byId, html, setHtml, required } from "./dom.js";
import { faCount, faDigits, formatPersianDate, formatToman, latinDigits } from "./format.js";
import { loadManagerSession, showManagerLogin } from "./manager.js";
import { pageParams, store } from "./state.js";

export { formatToman };
export const subscriptionStatusLabel = (status) =>
  ({ inactive: "غیرفعال", trial: "دوره آزمایشی", active: "فعال", past_due: "نیازمند پرداخت" })[
    status
  ] || status;
export function renderSubscription() {
  if (!store.subscriptionData) return;
  byId("subscriptionDisabled").hidden = store.subscriptionData.enabled;
  byId("subscriptionEnabled").hidden = !store.subscriptionData.enabled;
  if (!store.subscriptionData.enabled) return renderSubscriptionNotice();
  byId("subscriptionStatus").textContent = subscriptionStatusLabel(store.subscriptionData.status);
  const period =
    store.subscriptionData.endsAt ||
    (store.subscriptionData.status === "trial"
      ? store.subscriptionData.trialEndsAt
      : store.subscriptionData.currentPeriodEndsAt);
  byId("subscriptionPeriod").textContent = period ? formatPersianDate(period) : "تعیین نشده";
  renderPrice(store.subscriptionData);
  const events = byId("subscriptionEvents");
  setHtml(
    events,
    store.subscriptionData.events.length
      ? html`${store.subscriptionData.events.map(
          (event) =>
            html`<article>
              <b
                >${{ sms_credit: "پیامک اضافه از کافیو", activated: "شروع دوره آزمایشی", plan_changed: "به‌روزرسانی اشتراک", disabled: "غیرفعال‌سازی", payment_demo: "پرداخت آزمایشی", payment_submitted: "ثبت کارت به کارت", payment_card: "تأیید پرداخت کارت به کارت", payment_online: "پرداخت آنلاین اشتراک", sms_pack: "خرید بسته پیامک", payment_rejected: "رد پرداخت کارت به کارت", expired: "پایان دوره؛ نیازمند پرداخت", updated: "به‌روزرسانی", saas_admin_update: "ویرایش مدیر SaaS" }[event.type] || event.type}</b
              ><span
                >${formatPersianDate(event.createdAt)}${event.amountRials ? ` · ${formatToman(event.amountRials)}` : ""}</span
              >
            </article>`,
        )}`
      : html`<div class="subscription-empty">هنوز رویدادی ثبت نشده است.</div>`,
  );
  renderSubscriptionPayment();
  renderSubscriptionNotice();
}
/**
 * The monthly fee line by line: the first branch, the further ones at their price, the founding
 * discount; then the SMS quota and what is left of it.
 * @param {import("./types").SubscriptionData} data
 */
function renderPrice(data) {
  byId("subscriptionMonthlyTotal").textContent = `${formatToman(data.monthlyPriceRials)} / ماه`;
  const extra = Math.max(0, data.activeBranchCount - 1),
    founding = data.founding;
  setHtml(
    byId("subscriptionBreakdown"),
    html`<div>
        <dt>شعبه اول</dt>
        <dd>${formatToman(data.activeBranchCount ? data.unitPriceRials : 0)}</dd>
      </div>
      ${
        extra > 0 &&
        html`<div>
          <dt>${faDigits(extra)} شعبه دیگر × ${formatToman(data.extraBranchPriceRials)}</dt>
          <dd>${formatToman(extra * data.extraBranchPriceRials)}</dd>
        </div>`
      }
      ${
        founding.active &&
        founding.discountRials > 0 &&
        html`<div class="discount">
          <dt>تخفیف کافه‌های اول کافیو (${faDigits(founding.discountPercent)}٪)</dt>
          <dd>− ${formatToman(founding.discountRials)}</dd>
        </div>`
      }
      <div class="total">
        <dt>جمع ماهانه</dt>
        <dd>${formatToman(data.monthlyPriceRials)}</dd>
      </div>`,
  );
  const note = byId("subscriptionFounding");
  note.hidden = !founding.active;
  note.textContent = founding.until
    ? `قیمت ویژه شما تا ${formatPersianDate(founding.until)} برقرار است.`
    : `اگر جزو ${faDigits(founding.placesLeft)} کافه باقی‌مانده باشید که اولین پرداختشان تأیید می‌شود، این تخفیف ${faDigits(founding.months)} ماه برایتان ثابت می‌ماند.`;
  const sms = data.sms,
    usage = byId("subscriptionSms");
  byId("subscriptionSmsFeature").textContent = sms.limited
    ? `${faDigits(sms.quota)} پیامک رزرو در ماه`
    : "پیامک رزرو بدون سقف ماهانه";
  usage.hidden = !sms.limited;
  usage.dataset.full = String(sms.limited && sms.used >= sms.quota && !sms.credit);
  usage.textContent = smsUsageText(sms);
}
/** @param {import("./types").SubscriptionData["sms"]} sms */
export function smsUsageText(sms) {
  const credit = sms.credit ? ` · ${faCount(sms.credit)} پیامک اضافه` : "";
  return sms.used >= sms.quota && !sms.credit
    ? `سهمیه پیامک ۳۰ روز اخیر تمام شده (${faCount(sms.used)} از ${faCount(sms.quota)})؛ پیامک‌های تأیید و یادآوری تا آزاد شدن سهمیه ارسال نمی‌شوند. برای پیامک اضافه بسته پیامک بخرید یا با پشتیبانی کافیو تماس بگیرید.`
    : `پیامک‌های ۳۰ روز اخیر: ${faCount(sms.used)} از ${faCount(sms.quota)}${credit}`;
}
/** "6219861930664833" → "6219 8619 3066 4833" */
const groupCard = (number) => String(number).replace(/(\d{4})(?=\d)/g, "$1 ");
const chosenMonths = (section) =>
  /** @type {HTMLInputElement | null} */ (section.querySelector("input[name=months]:checked"))
    ?.value === "12"
    ? 12
    : 1;
/**
 * Starts an online payment. With a gateway the page leaves for the bank; in demo mode the answer is
 * the subscription, already paid.
 * @param {Record<string, unknown>} body @param {HTMLButtonElement} button
 */
async function payOnline(body, button) {
  const error = byId("subscriptionError"),
    label = button.textContent;
  error.textContent = "";
  byId("subscriptionReturn").hidden = true;
  button.disabled = true;
  button.textContent =
    store.subscriptionData?.payment.online === "demo"
      ? "در حال پرداخت آزمایشی…"
      : "در حال انتقال به درگاه پرداخت…";
  try {
    const response = await fetch("/api/subscription/pay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      result = await response.json();
    if (!response.ok) throw new Error(result.message || "پرداخت آغاز نشد.");
    if (result.redirectUrl) {
      globalThis.location.assign(result.redirectUrl);
      return;
    }
    store.subscriptionData = result;
    renderSubscription();
    showReturnMessage("success");
  } catch (err) {
    error.textContent = err.message;
    button.disabled = false;
    button.textContent = label;
  }
}
// Buying extra booking messages online, when the platform sells SMS packs.
function renderSmsPack() {
  const data = store.subscriptionData,
    section = byId("subscriptionSmsPack");
  if (!data) return;
  const pack = data.payment.smsPack,
    show = Boolean(pack) && data.payment.online !== "none";
  section.hidden = !show;
  if (!show || !pack) return;
  const options = [1, 2, 3, 5, 10];
  setHtml(
    section,
    html`<div>
        <h3>بسته پیامک اضافه</h3>
        <p>
          هر بسته ${faCount(pack.size)} پیامک · ${formatToman(pack.priceRials)}. پیامک‌های بسته پس
          از تمام شدن سهمیه ماهانه مصرف می‌شوند و تاریخ انقضا ندارند.
        </p>
      </div>
      <label
        >تعداد بسته<select name="packs">
          ${options.map(
            (n) =>
              html`<option value="${n}">
                ${faDigits(n)} بسته · ${faCount(n * pack.size)} پیامک ·
                ${formatToman(n * pack.priceRials)}
              </option>`,
          )}
        </select></label
      ><button class="publish-btn" type="button" data-buy-sms>خرید بسته پیامک</button>`,
  );
  const button = /** @type {HTMLButtonElement} */ (section.querySelector("[data-buy-sms]"));
  button.onclick = () =>
    payOnline(
      {
        kind: "sms",
        packs: Number(/** @type {HTMLSelectElement} */ (section.querySelector("select")).value),
      },
      button,
    );
}
// Paying the platform: online through the gateway, or card to card with the Cafiew card; or the
// status of a card transfer waiting for review.
function renderSubscriptionPayment() {
  const data = store.subscriptionData,
    section = byId("subscriptionCardPayment");
  if (!data) return;
  renderSmsPack();
  const payment = data.payment,
    online = payment.online !== "none";
  section.hidden = !payment.card && !payment.pending && !online;
  if (payment.pending) {
    setHtml(
      section,
      html`<b class="payment-review"
        >پرداخت ${payment.pending.months === 12 ? "سالانه" : "ماهانه"}
        ${formatToman(payment.pending.amountRials)} با شماره پیگیری
        <span dir="ltr">${payment.pending.reference}</span> ثبت شد و پس از تأیید کافیو، اشتراک تمدید
        می‌شود.</b
      >`,
    );
    return;
  }
  const card = payment.card;
  if (!card && !online) return;
  const cardTransfer =
    card &&
    html`<div class="card-number">
        <strong dir="ltr">${groupCard(card.cardNumber)}</strong
        ><button type="button" data-copy-card>کپی</button>
      </div>
      ${card.cardHolder && html`<small>به نام ${card.cardHolder}</small>`}
      <form class="card-transfer-form">
        <label
          >شماره پیگیری انتقال<input
            name="reference"
            inputmode="numeric"
            maxlength="40"
            required
            dir="ltr" /></label
        ><label
          >۴ رقم آخر کارت شما<input
            name="cardLast4"
            inputmode="numeric"
            maxlength="4"
            dir="ltr" /></label
        ><button class="publish-btn" type="submit">ثبت پرداخت</button>
      </form>`;
  setHtml(
    section,
    html`<h3>پرداخت اشتراک</h3>
      <fieldset class="payment-period">
        <legend>دوره پرداخت</legend>
        <label
          ><input type="radio" name="months" value="1" checked /><span
            ><b>ماهانه</b>${formatToman(data.monthlyPriceRials)} · ۳۰ روز</span
          ></label
        ><label
          ><input type="radio" name="months" value="12" /><span
            ><b>سالانه</b>${formatToman(data.annualPriceRials)} · ۱۲ ماه با قیمت
            ${faDigits(data.annualMonthsCharged)} ماه</span
          ></label
        >
      </fieldset>
      ${
        online &&
        html`<div class="online-payment">
          <button class="publish-btn" type="button" data-pay-online>
            ${payment.online === "demo" ? "پرداخت آزمایشی آنلاین" : "پرداخت آنلاین"}
          </button>
          <small
            >${
              payment.online === "demo"
                ? "در نسخه آزمایشی پرداخت شبیه‌سازی می‌شود."
                : "با هر کارت عضو شتاب از درگاه امن زرین‌پال؛ اشتراک بلافاصله تمدید می‌شود."
            }</small
          >
        </div>`
      }
      ${
        cardTransfer &&
        (online
          ? html`<details class="card-transfer">
              <summary>یا پرداخت کارت به کارت</summary>
              <p>
                مبلغ دوره‌ای را که انتخاب کرده‌اید به این کارت واریز کنید و شماره پیگیری را ثبت
                کنید. پس از تأیید کافیو، اشتراک تمدید می‌شود.
              </p>
              ${cardTransfer}
            </details>`
          : html`<p>
                مبلغ دوره‌ای را که انتخاب می‌کنید به این کارت واریز کنید و شماره پیگیری را ثبت کنید.
                پس از تأیید واریز، اشتراک تمدید می‌شود.
              </p>
              ${cardTransfer}`)
      }`,
  );
  const payButton = /** @type {HTMLButtonElement | null} */ (
    section.querySelector("[data-pay-online]")
  );
  if (payButton)
    payButton.onclick = () =>
      payOnline({ kind: "subscription", months: chosenMonths(section) }, payButton);
  if (!card) return;
  const copy = /** @type {HTMLButtonElement} */ (section.querySelector("[data-copy-card]"));
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(card.cardNumber);
      copy.textContent = "کپی شد ✓";
    } catch {
      copy.textContent = "کپی نشد";
    }
  };
  const form = /** @type {HTMLFormElement} */ (section.querySelector("form"));
  form.onsubmit = async (event) => {
    event.preventDefault();
    const error = byId("subscriptionError"),
      button = /** @type {HTMLButtonElement} */ (required("button", form)),
      fields = new FormData(form);
    error.textContent = "";
    button.disabled = true;
    try {
      const response = await fetch("/api/subscription/card-transfer", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            reference: latinDigits(String(fields.get("reference") || "")),
            cardLast4: latinDigits(String(fields.get("cardLast4") || "")),
            months: chosenMonths(section),
          }),
        }),
        result = await response.json();
      if (!response.ok) throw new Error(result.message || "ثبت پرداخت انجام نشد.");
      store.subscriptionData = result;
      renderSubscription();
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
    }
  };
}
const returnMessages = {
  success: ["success", "پرداخت با موفقیت انجام شد و اشتراک یا بسته پیامک شما فعال شد."],
  pending: [
    "warning",
    "نتیجه پرداخت هنوز از بانک نرسیده است. چند دقیقه بعد دوباره این صفحه را باز کنید.",
  ],
  failed: ["error", "پرداخت انجام نشد. اگر مبلغی از حساب شما کم شده باشد، طی ۷۲ ساعت بازمی‌گردد."],
};
/** @param {string} result */
function showReturnMessage(result) {
  const [tone, text] = returnMessages[result] || returnMessages.failed,
    message = byId("subscriptionReturn");
  message.textContent = text;
  message.dataset.tone = tone;
  message.hidden = false;
}
/**
 * When the gateway sent the owner back (?subscription=…), opens the subscription with the result.
 * Without the owner's session, the sign-in opens; the payment itself is already applied.
 */
export async function showSubscriptionReturn() {
  const result = pageParams.get("subscription");
  if (!result) return;
  const url = new URL(globalThis.location.href);
  url.searchParams.delete("subscription");
  history.replaceState(null, "", url);
  const session = await loadManagerSession();
  if (session?.role !== "owner") return showManagerLogin();
  await fetchSubscription();
  showReturnMessage(result);
  subscriptionDialog.showModal();
}
const persianDate = (iso) =>
  new Date(iso).toLocaleDateString("fa-IR", {
    day: "numeric",
    month: "long",
    timeZone: "Asia/Tehran",
  });
// The owner's warning once a trial or paid period has ended without payment.
export function renderSubscriptionNotice() {
  const data = store.subscriptionData,
    notice = byId("subscriptionNotice"),
    show = store.managerSession?.role === "owner" && data?.enabled && data.status === "past_due";
  notice.hidden = !show;
  if (!show) return;
  notice.dataset.paused = String(Boolean(data.bookingPaused));
  required("p", notice).textContent = data.payment?.pending
    ? "دوره اشتراک تمام شده و پرداخت شما در انتظار تأیید کافیو است."
    : data.bookingPaused
      ? "دوره اشتراک تمام شده و رزرو آنلاین مشتریان بسته شده است. پس از پرداخت و تأیید، دوباره باز می‌شود. پنل و رزرو تلفنی کار می‌کنند."
      : `دوره اشتراک تمام شده است. اگر تا ${data.graceEndsAt ? persianDate(data.graceEndsAt) : "چند روز آینده"} پرداخت نشود، رزرو آنلاین مشتریان بسته می‌شود.`;
}
/** Loads the subscription for the owner's warning when the panel opens. */
export async function refreshSubscriptionNotice() {
  if (store.managerSession?.role !== "owner") return renderSubscriptionNotice();
  try {
    const response = await fetch("/api/subscription");
    if (response.ok) store.subscriptionData = await response.json();
  } catch {
    // The warning is optional; the panel works without it.
  }
  renderSubscriptionNotice();
}
export async function fetchSubscription() {
  const error = byId("subscriptionError");
  error.textContent = "";
  try {
    const response = await fetch("/api/subscription"),
      data = await response.json();
    if (!response.ok) throw new Error(data.message || "دریافت اشتراک انجام نشد.");
    store.subscriptionData = data;
    renderSubscription();
  } catch (err) {
    error.textContent = err.message;
  }
}
export function wireSubscription() {
  const openSubscription = async () => {
    adminDialog.close();
    await fetchSubscription();
    subscriptionDialog.showModal();
  };
  byId("openSubscription").onclick = openSubscription;
  byId("subscriptionNoticePay").onclick = openSubscription;
}
