// The platform owner's console (/saas-admin): every café's subscription, the platform's figures,
// and card-to-card transfers awaiting review. Bundled on its own as /saas-admin.js. Unless the host
// signs the owner in, the page first asks for a code sent by SMS to the platform owner's mobile.
import { html, required, setHtml } from "./dom.js";
import {
  faCount,
  faDigits,
  formatPersianDate,
  formatTehranTime,
  formatToman,
  latinDigits,
} from "./format.js";

/** @typedef {import("./types").SaasOverview} SaasOverview */
/** @typedef {SaasOverview["cafes"][number]} SaasCafe */
/** @typedef {SaasOverview["pendingPayments"][number]} PendingTransfer */

const statusLabels = /** @type {const} */ ({
  inactive: "غیرفعال",
  trial: "آزمایشی",
  active: "فعال",
  past_due: "نیازمند پرداخت",
});
const errorBox = () => required("#saasError");

/**
 * Sends a request to the console API and returns its JSON, or throws with the server's message.
 * @param {string} path @param {RequestInit | undefined} init @param {string} failure
 * @returns {Promise<any>}
 */
async function api(path, init, failure) {
  const response = await fetch(path, init),
    data = await response.json().catch(() => ({}));
  // The sign-in ended (expired, or signed out elsewhere): ask for it again.
  if (response.status === 403) {
    showSignIn();
    throw new Error("دوباره وارد شوید.");
  }
  if (!response.ok) throw new Error(data.message || failure);
  return data;
}

/** @param {SaasOverview} data */
function render(data) {
  required("#saasCafeCount").textContent = faDigits(data.stats.cafes);
  required("#saasEnabledCount").textContent = faDigits(data.stats.enabled);
  required("#saasTrialCount").textContent = faDigits(data.stats.trials);
  required("#saasActiveCount").textContent = faDigits(data.stats.active);
  required("#saasMrr").textContent = formatToman(data.stats.mrrRials);
  const terms = data.terms;
  required("#saasUnitPrice").textContent =
    `${formatToman(terms.unitPriceRials)} شعبه اول · ${formatToman(terms.extraBranchPriceRials)} هر شعبه دیگر`;
  required("#saasTerms").textContent = [
    terms.foundingCafes && terms.foundingDiscountPercent
      ? `قیمت ویژه ${faDigits(terms.foundingDiscountPercent)}٪ برای ${faDigits(terms.foundingCafes)} کافه اول (${faDigits(terms.foundingMonths)} ماه): ${faDigits(terms.foundingPlacesLeft)} جای خالی`
      : "",
    `سالانه: ۱۲ ماه با قیمت ${faDigits(terms.annualMonthsCharged)} ماه`,
    terms.smsPerBranch
      ? `${faDigits(terms.smsPerBranch)} پیامک رزرو در ماه برای هر شعبه`
      : "پیامک رزرو بدون سقف",
    terms.smsPackPriceRials
      ? `بسته ${faDigits(terms.smsPackSize)} پیامکی: ${formatToman(terms.smsPackPriceRials)}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  renderTransfers(data.pendingPayments);
  renderOnline(data.onlinePayments || []);
  renderCafes(data.cafes);
}

/** @param {PendingTransfer[]} transfers */
/** @param {import("./types").SaasOverview["onlinePayments"]} payments */
function renderOnline(payments) {
  required("#saasOnline").hidden = !payments.length;
  setHtml(
    required("#saasOnlineList"),
    html`${payments.map(
      (payment) =>
        html`<article class="saas-online-row">
          <div>
            <h3>${payment.cafeName}</h3>
            <p>
              ${
                payment.kind === "sms"
                  ? `بسته ${faCount(payment.smsCount)} پیامکی`
                  : payment.months === 12
                    ? "اشتراک سالانه"
                    : "اشتراک ماهانه"
              }
              · ${formatPersianDate(payment.paidAt)} ساعت ${formatTehranTime(payment.paidAt)}
            </p>
            <p dir="ltr">پیگیری ${payment.reference}</p>
          </div>
          <b>${formatToman(payment.amountRials)}</b>
        </article>`,
    )}`,
  );
}
function renderTransfers(transfers) {
  required("#saasPayments").hidden = !transfers.length;
  const list = required("#saasPaymentList");
  list.replaceChildren();
  for (const transfer of transfers) {
    const row = document.createElement("article");
    row.className = "saas-payment-row";
    setHtml(
      row,
      html`<div>
          <h3>${transfer.cafeName}</h3>
          <p>
            ${formatPersianDate(transfer.createdAt)} ساعت ${formatTehranTime(transfer.createdAt)} ·
            ${transfer.months === 12 ? "سالانه (۱۲ ماه)" : `${faDigits(transfer.months)} ماه`}${transfer.founding && " · قیمت ویژه"}
          </p>
          <p dir="ltr">
            پیگیری ${transfer.reference}${transfer.cardLast4 && ` · کارت ****${transfer.cardLast4}`}
          </p>
          ${
            transfer.duplicateReference &&
            html`<p class="saas-warning">این شماره پیگیری برای پرداخت دیگری هم ثبت شده است</p>`
          }
        </div>
        <b>${formatToman(transfer.amountRials)}</b>
        <div class="saas-payment-actions">
          <button type="button" data-decision="approve">تأیید و تمدید</button>
          <button type="button" data-decision="reject" class="saas-reject">رد</button>
        </div>`,
    );
    for (const button of row.querySelectorAll("button"))
      button.addEventListener("click", () =>
        reviewTransfer(transfer, button.dataset.decision === "approve", row),
      );
    list.append(row);
  }
}

/** @param {SaasCafe} cafe */
function cafeStanding(cafe) {
  if (cafe.bookingPaused) return html` · <b class="saas-warning">رزرو آنلاین بسته</b>`;
  if (cafe.status === "past_due" && cafe.graceEndsAt)
    return html` · <b class="saas-warning">مهلت تا ${formatPersianDate(cafe.graceEndsAt)}</b>`;
  return "";
}

/** @param {SaasCafe[]} cafes */
function renderCafes(cafes) {
  const list = required("#saasCafeList");
  if (!cafes.length) {
    setHtml(list, html`<div class="saas-empty">هنوز کافه‌ای راه‌اندازی نشده است.</div>`);
    return;
  }
  list.replaceChildren();
  for (const cafe of cafes) {
    const row = document.createElement("article");
    row.className = "saas-cafe-row";
    setHtml(
      row,
      html`<div class="saas-cafe-name">
          <span>${cafe.name.trim().charAt(0) || "ک"}</span>
          <div>
            <h3>${cafe.name}</h3>
            <p>
              ${faDigits(cafe.branchCount)} شعبه فعال ·
              ${cafe.enabled ? "اشتراک روشن" : "بدون اشتراک"}${cafeStanding(cafe)}
            </p>
          </div>
        </div>
        <div class="saas-price">
          <span>هزینه ماهانه</span><b>${formatToman(cafe.monthlyPriceRials)}</b>
          ${
            cafe.founding &&
            html`<small class="saas-founding"
              >${
                cafe.foundingUntil
                  ? `قیمت ویژه تا ${formatPersianDate(cafe.foundingUntil)}`
                  : "واجد قیمت ویژه"
              }</small
            >`
          }
        </div>
        <div class="saas-sms">
          <span>پیامک ۳۰ روز</span
          ><b
            >${
              cafe.sms.quota
                ? `${faDigits(cafe.sms.used)} از ${faDigits(cafe.sms.quota)}`
                : faDigits(cafe.sms.used)
            }</b
          >${cafe.sms.credit > 0 && html`<small>${faDigits(cafe.sms.credit)} اضافه</small>`}
          <span class="saas-sms-add"
            ><input
              type="number"
              min="1"
              step="1"
              placeholder="تعداد"
              aria-label="تعداد پیامک اضافه"
            /><button type="button">افزودن پیامک</button></span
          >
        </div>
        <label
          >وضعیت<select class="saas-status">
            ${Object.entries(statusLabels).map(
              ([value, label]) =>
                html`<option value="${value}" ${cafe.status === value && "selected"}>
                  ${label}
                </option>`,
            )}
          </select></label
        ><label class="saas-enabled"
          >اشتراک روشن<input type="checkbox" ${cafe.enabled && "checked"}
        /></label>
        <button type="button" class="saas-save">ذخیره</button>`,
    );
    const save = /** @type {HTMLButtonElement} */ (required(".saas-save", row));
    save.addEventListener("click", () => saveCafe(cafe.id, row, save));
    const add = /** @type {HTMLButtonElement} */ (required(".saas-sms-add button", row));
    add.addEventListener("click", () => addSms(cafe, row, add));
    list.append(row);
  }
}

/** Runs one console action, showing its error and keeping the button busy meanwhile. */
async function run(
  /** @type {HTMLButtonElement[]} */ buttons,
  /** @type {() => Promise<void>} */ action,
) {
  errorBox().textContent = "";
  buttons.forEach((button) => (button.disabled = true));
  try {
    await action();
  } catch (error) {
    errorBox().textContent = error instanceof Error ? error.message : String(error);
  } finally {
    buttons.forEach((button) => (button.disabled = false));
  }
}

/** @param {PendingTransfer} transfer @param {boolean} approve @param {HTMLElement} row */
function reviewTransfer(transfer, approve, row) {
  const question = approve
    ? `واریز ${formatToman(transfer.amountRials)} از «${transfer.cafeName}» در حساب دیده شده است؟ اشتراک ${transfer.months === 12 ? "یک سال" : `${faDigits(transfer.months * 30)} روز`} تمدید می‌شود.`
    : `پرداخت «${transfer.cafeName}» رد شود؟`;
  if (!confirm(question)) return;
  return run([...row.querySelectorAll("button")], async () => {
    render(
      await api(
        `/api/saas/payments/${encodeURIComponent(transfer.id)}/${approve ? "approve" : "reject"}`,
        { method: "POST" },
        "بررسی پرداخت انجام نشد.",
      ),
    );
  });
}

/** @param {string} cafeId @param {HTMLElement} row @param {HTMLButtonElement} button */
function saveCafe(cafeId, row, button) {
  const status = /** @type {HTMLSelectElement} */ (required(".saas-status", row)).value,
    enabled = /** @type {HTMLInputElement} */ (required(".saas-enabled input", row)).checked;
  return run([button], async () => {
    render(
      await api(
        "/api/saas/overview",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cafeId, status, enabled }),
        },
        "ذخیره حساب انجام نشد.",
      ),
    );
  });
}

/** Adds booking-message credit to a café, e.g. after it paid for a pack. */
function addSms(
  /** @type {SaasCafe} */ cafe,
  /** @type {HTMLElement} */ row,
  /** @type {HTMLButtonElement} */ button,
) {
  const input = /** @type {HTMLInputElement} */ (required(".saas-sms-add input", row)),
    add = Number(latinDigits(input.value));
  if (!Number.isInteger(add) || add <= 0) {
    errorBox().textContent = "تعداد پیامک اضافه را به صورت عدد وارد کنید.";
    return;
  }
  if (!confirm(`${faDigits(add)} پیامک به «${cafe.name}» اضافه شود؟`)) return;
  return run([button], async () => {
    render(
      await api(
        `/api/saas/cafes/${encodeURIComponent(cafe.id)}/sms-credit`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ add }),
        },
        "افزودن پیامک انجام نشد.",
      ),
    );
  });
}

/** @typedef {import("./types").SaasBackups} SaasBackups */
/** @param {number} bytes */
const fileSize = (bytes) =>
  bytes < 1e6
    ? `${faCount(Math.max(1, Math.round(bytes / 1000)))} کیلوبایت`
    : `${(bytes / 1e6).toLocaleString("fa-IR", { maximumFractionDigits: 1 })} مگابایت`;
/** @param {string} instant */
const when = (instant) => `${formatPersianDate(instant)} ساعت ${formatTehranTime(instant)}`;

/** @param {SaasBackups} data */
function renderBackups(data) {
  const [latest] = data.backups,
    state = required("#saasBackupState");
  state.textContent = !data.configured
    ? "پشتیبان‌گیری خودکار خاموش است"
    : latest
      ? `آخرین پشتیبان: ${when(latest.createdAt)}`
      : "هنوز پشتیبانی گرفته نشده";
  state.classList.toggle("saas-alert", !data.configured || data.late);
  required("#saasBackupNote").textContent = !data.configured
    ? "تا فضای نگهداری (BACKUPS) روی سرور تنظیم نشود، هیچ پشتیبانی خودکار گرفته نمی‌شود. تا آن موقع مرتب «دانلود کل داده‌ها» را بزنید."
    : data.late
      ? "بیش از یک روز از آخرین پشتیبان گذشته است. یک بار دستی پشتیبان بگیرید و گزارش خطای سرور را ببینید."
      : `هر روز بعد از ساعت ۴ صبح گرفته می‌شود و ${faDigits(data.keepDays)} روز می‌ماند؛ اولین پشتیبان هر ماه شش ماه. ${faDigits(data.total)} نسخه موجود است.`;
  required("#saasBackupCreate").hidden = !data.configured;
  const list = required("#saasBackupList");
  setHtml(
    list,
    html`${data.backups.map(
      (backup) =>
        html`<article class="saas-online-row">
          <div>
            <h3>${when(backup.createdAt)}</h3>
            <p>
              ${backup.name.length > 10 ? "دستی" : "خودکار"} · ${fileSize(backup.size)} ·
              ${faCount(backup.rows)} ردیف
            </p>
          </div>
          <button type="button" data-backup="${backup.name}">دانلود</button>
        </article>`,
    )}`,
  );
  for (const button of list.querySelectorAll("button"))
    button.addEventListener("click", () => download(button.dataset.backup || "", button));
}
async function refreshBackups() {
  // Its own failure must not hide the cafés, which are already on screen.
  try {
    renderBackups(await api("/api/saas/backups", undefined, "فهرست پشتیبان‌ها دریافت نشد."));
  } catch (error) {
    required("#saasBackupNote").textContent = error instanceof Error ? error.message : "";
  }
}
/** Saves a backup on this device. @param {string} name @param {HTMLButtonElement} button */
const download = (name, button) =>
  run([button], async () => {
    const response = await fetch(`/api/saas/backups/${name}`);
    if (!response.ok) throw new Error("دانلود پشتیبان انجام نشد.");
    const url = URL.createObjectURL(await response.blob()),
      anchor = document.createElement("a");
    anchor.href = url;
    anchor.download =
      /filename="([^"]+)"/.exec(response.headers.get("content-disposition") || "")?.[1] ||
      "cafiew.sql.gz";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
{
  const create = /** @type {HTMLButtonElement} */ (required("#saasBackupCreate")),
    now = /** @type {HTMLButtonElement} */ (required("#saasBackupNow"));
  create.addEventListener("click", () =>
    run([create], async () =>
      renderBackups(
        await api(
          "/api/saas/backups",
          { method: "POST" },
          "پشتیبان‌گیری انجام نشد؛ دوباره تلاش کنید.",
        ),
      ),
    ),
  );
  now.addEventListener("click", () => download("now", now));
}

/** @typedef {import("./types").SaasSettlements} SaasSettlements */
/** "IR12 3456 …", easier to copy and compare. @param {string} iban */
const spacedIban = (iban) => iban.replace(/(.{4})(?=.)/g, "$1 ");

/** @param {SaasSettlements} data */
function renderSettlements(data) {
  required("#saasSettlementState").textContent = data.totals.dueRials
    ? `قابل تسویه: ${formatToman(data.totals.dueRials)}`
    : "چیزی برای تسویه نیست";
  required("#saasSettlementNote").textContent =
    `بیعانه‌ها به حساب درگاه شما می‌آید و مال کافه‌هاست. بیعانه‌ی هر رزرو بعد از پایان آن قابل تسویه می‌شود؛ رزروی که بسته نشده، ${faDigits(data.settleAfterDays)} روز بعد از زمانش. کارمزد درگاه از این مبلغ‌ها کم نشده است.`;
  required("#saasRefunds").hidden = !data.refunds.length;
  const refunds = required("#saasRefundList");
  refunds.replaceChildren();
  for (const refund of data.refunds) {
    const row = document.createElement("article");
    row.className = "saas-payment-row";
    setHtml(
      row,
      html`<div>
          <h3>${refund.customerName} · ${refund.cafeName}</h3>
          <p>رزرو ${refund.trackingCode} · ثبت ${when(refund.createdAt)}</p>
          <p>
            زرین‌پال
            ${refund.gatewayReference}${refund.cardPan && html` · کارت <bdi dir="ltr">${refund.cardPan}</bdi>`}
          </p>
        </div>
        <b>${formatToman(refund.amountRials)}</b>
        <div class="saas-payment-actions"><button type="button">واریز شد</button></div>`,
    );
    const button = /** @type {HTMLButtonElement} */ (required("button", row));
    button.addEventListener("click", () => {
      if (
        confirm(
          `${formatToman(refund.amountRials)} از پنل زرین‌پال به «${refund.customerName}» برگردانده شد؟`,
        )
      )
        settle(
          [button],
          `/api/saas/refunds/${encodeURIComponent(refund.id)}/sent`,
          { method: "POST" },
          "ثبت بازپرداخت انجام نشد.",
        );
    });
    refunds.append(row);
  }
  const list = required("#saasSettlementList");
  list.replaceChildren();
  if (!data.cafes.length)
    setHtml(list, html`<div class="saas-empty">هنوز بیعانه‌ی آنلاینی پرداخت نشده است.</div>`);
  for (const cafe of data.cafes) list.append(settlementRow(cafe));
  required("#saasPayouts").hidden = !data.payouts.length;
  const payouts = required("#saasPayoutList");
  setHtml(
    payouts,
    html`${data.payouts.map(
      (payout) =>
        html`<article class="saas-online-row">
          <div>
            <h3>${payout.cafeName} · ${formatToman(payout.amountRials)}</h3>
            <p>
              ${when(payout.createdAt)} · پیگیری ${payout.reference}${payout.voided && " · لغو شده"}
            </p>
            ${payout.iban && html`<p><bdi dir="ltr">${spacedIban(payout.iban)}</bdi></p>`}
          </div>
          ${!payout.voided && html`<button type="button" data-payout="${payout.id}">اشتباه بود</button>`}
        </article>`,
    )}`,
  );
  for (const button of payouts.querySelectorAll("button"))
    button.addEventListener("click", () => {
      if (confirm("این واریز از حساب کافه برداشته شود؟ فقط وقتی بزنید که اشتباه ثبت شده است."))
        settle(
          [button],
          `/api/saas/payouts/${encodeURIComponent(button.dataset.payout || "")}`,
          { method: "DELETE" },
          "لغو واریز انجام نشد.",
        );
    });
}
/** One café's balance with the form that records a transfer to it. */
function settlementRow(/** @type {SaasSettlements["cafes"][number]} */ cafe) {
  const row = document.createElement("article");
  row.className = "saas-settlement-row";
  /** @type {[string, number][]} */
  const figures = [
    ["دریافت‌شده", cafe.receivedRials],
    ["بازپرداخت", cafe.refundedRials],
    ["رزروهای پیش رو", cafe.upcomingRials],
    ["تسویه‌شده", cafe.settledRials],
  ];
  setHtml(
    row,
    html`<header>
        <div>
          <h3>${cafe.name}</h3>
          ${
            cafe.iban
              ? html`<p><bdi dir="ltr">${spacedIban(cafe.iban)}</bdi> · ${cafe.holder}</p>`
              : html`<p class="saas-warning">هنوز شماره شبا ثبت نکرده است</p>`
          }
        </div>
        <div class="saas-due">
          <span>${cafe.dueRials < 0 ? "طلب کافیو از کافه" : "قابل تسویه"}</span
          ><b>${formatToman(Math.abs(cafe.dueRials))}</b>
        </div>
      </header>
      <dl>
        ${figures.map(
          ([label, rials]) =>
            html`<div>
              <dt>${label}</dt>
              <dd>${formatToman(rials)}</dd>
            </div>`,
        )}
      </dl>
      ${
        cafe.lateRials > 0 &&
        html`<p class="saas-warning">
          ${formatToman(cafe.lateRials)} بعد از لغو رزرو یا دو بار پرداخت شده و باید به مشتری
          برگردد؛ کافه هنوز بازپرداختش را ثبت نکرده است.
        </p>`
      }
      ${
        cafe.dueRials > 0 &&
        html`<form>
          <label
            >مبلغ واریز (تومان)<input
              name="amount"
              inputmode="numeric"
              maxlength="16"
              value="${faCount(Math.floor(cafe.dueRials / 10))}"
              required /></label
          ><label
            >شماره پیگیری بانک<input
              name="reference"
              dir="ltr"
              maxlength="40"
              autocomplete="off"
              required /></label
          ><button type="submit">ثبت واریز</button>
        </form>`
      }`,
  );
  row.querySelector("form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = /** @type {HTMLFormElement} */ (event.currentTarget),
      value = (/** @type {string} */ name) =>
        latinDigits(/** @type {HTMLInputElement} */ (form.elements.namedItem(name)).value).trim(),
      amountRials = Number(value("amount").replace(/[^0-9]/g, "")) * 10;
    if (
      !confirm(
        `${formatToman(amountRials)} به حساب «${cafe.name}» واریز کرده‌اید؟ این‌جا فقط ثبت می‌شود و پولی جابه‌جا نمی‌شود.`,
      )
    )
      return;
    settle(
      [/** @type {HTMLButtonElement} */ (required("button", form))],
      `/api/saas/cafes/${encodeURIComponent(cafe.id)}/payouts`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountRials, reference: value("reference") }),
      },
      "ثبت واریز انجام نشد.",
    );
  });
  return row;
}
/** Sends one change to the settlements and shows the new report. */
const settle = (
  /** @type {HTMLButtonElement[]} */ buttons,
  /** @type {string} */ path,
  /** @type {RequestInit} */ init,
  /** @type {string} */ failure,
) => run(buttons, async () => renderSettlements(await api(path, init, failure)));
async function refreshSettlements() {
  try {
    renderSettlements(await api("/api/saas/settlements", undefined, "گزارش تسویه دریافت نشد."));
  } catch (error) {
    required("#saasSettlementNote").textContent = error instanceof Error ? error.message : "";
  }
}

// Deleting a guest's data: the number is looked up first, so a mistyped one deletes nobody.
{
  const form = required("#saasGuestForm"),
    input = /** @type {HTMLInputElement} */ (required("#saasGuestMobile")),
    find = /** @type {HTMLButtonElement} */ (required("#saasGuestFind")),
    result = required("#saasGuestResult"),
    ask = (
      /** @type {string} */ path,
      /** @type {string} */ mobile,
      /** @type {string} */ failure,
    ) =>
      api(
        path,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mobile }),
        },
        failure,
      );
  input.addEventListener("input", () => result.replaceChildren());
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    result.replaceChildren();
    run([find], async () => {
      const guest = await ask("/api/saas/guests/find", input.value, "جست‌وجو انجام نشد.");
      setHtml(
        result,
        html`<article class="saas-payment-row">
          <div>
            <h3><bdi dir="ltr">${faDigits(guest.mobile)}</bdi></h3>
            <p>${faDigits(guest.bookings)} رزرو · ${guest.cafes.join("، ")}</p>
            ${guest.blocked && html`<p class="saas-warning">${guest.blocked}</p>`}
          </div>
          <div class="saas-payment-actions">
            ${
              !guest.blocked &&
              html`<button type="button" class="saas-reject">حذف همه‌ی اطلاعات</button>`
            }
          </div>
        </article>`,
      );
      const erase = result.querySelector("button");
      erase?.addEventListener("click", () => {
        if (
          !confirm(
            `اطلاعات ${faDigits(guest.mobile)} از همه‌ی کافه‌ها برای همیشه حذف شود؟ این کار برگشت ندارد.`,
          )
        )
          return;
        run([erase], async () => {
          await ask("/api/saas/guests/erase", guest.mobile, "حذف اطلاعات انجام نشد.");
          input.value = "";
          setHtml(result, html`<p class="saas-done">اطلاعات این مشتری حذف شد.</p>`);
        });
      });
    });
  });
}

async function refresh() {
  refreshBackups();
  refreshSettlements();
  const button = /** @type {HTMLButtonElement} */ (required("#refreshSaas"));
  await run([button], async () => {
    try {
      render(await api("/api/saas/overview", undefined, "دریافت اطلاعات انجام نشد."));
    } catch (error) {
      setHtml(
        required("#saasCafeList"),
        html`<div class="saas-empty">دسترسی به اطلاعات ممکن نیست.</div>`,
      );
      throw error;
    }
  });
}

/** @param {boolean} signedIn */
function showConsole(signedIn) {
  required("#saasConsole").hidden = !signedIn;
  required("#saasActions").hidden = !signedIn;
  required("#saasSignIn").hidden = signedIn;
}
/** @type {{ challengeId: string, mobile: string } | null} */
let challenge = null;
function showSignIn(message = "") {
  showConsole(false);
  challenge = null;
  required("#saasCodeRow").hidden = true;
  required("#saasDemoCode").hidden = true;
  /** @type {HTMLInputElement} */ (required("#saasMobile")).disabled = false;
  required("#saasSignInButton").textContent = "دریافت کد ورود";
  required("#saasSignInError").textContent = message;
}
/** Posts to the sign-in API and returns its JSON, or throws with the server's message. */
async function post(/** @type {string} */ path, /** @type {object} */ body) {
  const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "ورود انجام نشد.");
  return data;
}
required("#saasSignInForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = /** @type {HTMLButtonElement} */ (required("#saasSignInButton")),
    mobileInput = /** @type {HTMLInputElement} */ (required("#saasMobile")),
    codeInput = /** @type {HTMLInputElement} */ (required("#saasCode")),
    error = required("#saasSignInError");
  error.textContent = "";
  button.disabled = true;
  try {
    if (!challenge) {
      const mobile = latinDigits(mobileInput.value).trim(),
        sent = await post("/api/saas/auth/request", { mobile });
      challenge = { challengeId: sent.challengeId, mobile };
      mobileInput.disabled = true;
      required("#saasCodeRow").hidden = false;
      const demo = required("#saasDemoCode");
      demo.hidden = !sent.demoCode;
      demo.textContent = sent.demoCode ? `نسخه‌ی آزمایشی: کد ورود ${faDigits(sent.demoCode)}` : "";
      button.textContent = "ورود";
      codeInput.focus();
    } else {
      await post("/api/saas/auth/verify", {
        ...challenge,
        code: latinDigits(codeInput.value).trim(),
      });
      codeInput.value = "";
      showConsole(true);
      await refresh();
    }
  } catch (err) {
    error.textContent = err instanceof Error ? err.message : String(err);
    if (challenge && /منقضی|تازه/.test(error.textContent)) showSignIn(error.textContent);
  } finally {
    button.disabled = false;
  }
});
required("#saasLogout").addEventListener("click", async () => {
  await fetch("/api/saas/auth/logout", { method: "POST" }).catch(() => {});
  showSignIn();
});
required("#refreshSaas").addEventListener("click", refresh);

(async () => {
  const session = await fetch("/api/saas/auth/session")
    .then((r) => r.json())
    .catch(() => ({ authenticated: false, signIn: "none" }));
  if (session.authenticated) {
    showConsole(true);
    await refresh();
  } else if (session.signIn === "sms") showSignIn();
  else {
    showSignIn();
    required("#saasSignInForm").hidden = true;
    required("#saasSignInHint").textContent = "این حساب به کنسول مدیریت کافیو دسترسی ندارد.";
  }
})();
