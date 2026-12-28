// «نظر مشتری‌ها» in the panel: whether finished visits are followed by a survey, the ratings, and
// which comments the booking page shows.
import { cafeBaseUrl, readableError, safeResponseJson } from "./api.js";
import { saveSettings } from "./controls.js";
import { adminDialog, reviewsPanelDialog } from "./dialogs.js";
import { byId, html, setHtml } from "./dom.js";
import { faDigits, formatPersianDate } from "./format.js";
import { activeBranchProfile, fetchSettings } from "./profile.js";
import { faRating, fetchReviews, stars } from "./reviews.js";

/** @type {import("./types").ReviewsReport | null} */
let report = null;
/** @type {"all" | "low" | "shown"} */
let filter = "all";
/** At this rating or below, a visit went badly enough to call the guest. */
const LOW = 3;

/** @param {unknown} [error] @param {string} [fallback] */
function showError(error, fallback = "") {
  byId("reviewsError").textContent = error ? readableError(error, fallback) : "";
}

function render() {
  if (!report) return;
  const { stats, enabled } = report,
    most = Math.max(1, ...stats.distribution.map((row) => row.count));
  byId("reviewsEnabled").checked = enabled;
  byId("reviewsSwitchNote").textContent = !enabled
    ? "از مهمان‌ها نظر پرسیده نمی‌شود."
    : report.smsReady
      ? "نیم ساعت بعد از «انجام شد» پیامک می‌رود (شب‌ها، ۱۰ صبح فردا) و از سهمیه‌ی پیامک کم می‌شود؛ هر مهمان حداکثر ماهی یک بار."
      : "پیامک نظرسنجی هنوز روی سرور تنظیم نشده است؛ مهمان می‌تواند از «پیگیری رزرو» نظر بدهد.";
  setHtml(
    byId("reviewsStats"),
    stats.answered
      ? html`<div class="review-score">
            <b>${faRating(stats.average || 0)}</b>${stars(Math.round(stats.average || 0))}<small
              >${faDigits(stats.answered)} پاسخ از ${faDigits(stats.asked)} نظرسنجی</small
            >
          </div>
          <ul class="review-bars">
            ${stats.distribution.map(
              (row) =>
                html`<li>
                  <span>${faDigits(row.rating)} ★</span
                  ><i><b style="width:${Math.round((row.count / most) * 100)}%"></b></i
                  ><em>${faDigits(row.count)}</em>
                </li>`,
            )}
          </ul>`
      : "",
  );
  byId("reviewsStats").hidden = byId("reviewsFilter").hidden = !stats.answered;
  byId("reviewsFilter")
    .querySelectorAll("button")
    .forEach((button) => {
      const on = button.dataset.filter === filter;
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", String(on));
    });
  const rows = report.reviews.filter(
    (review) =>
      filter === "all" || (filter === "low" ? review.rating <= LOW : Boolean(review.published)),
  );
  setHtml(
    byId("reviewsList"),
    rows.length
      ? html`${rows.map(
          (review) =>
            html`<article class="${review.rating <= LOW ? "low" : ""}" data-review="${review.id}">
              <header>
                <b>${review.customerName}</b>${stars(review.rating)}<small
                  >${formatPersianDate(review.date)}، ساعت ${faDigits(review.time)}</small
                >
              </header>
              ${review.comment && html`<p>${review.comment}</p>`}
              <footer>
                ${review.mobile && html`<a href="tel:${review.mobile}">تماس با مهمان</a>`}
                ${
                  review.comment
                    ? html`<label
                        ><input type="checkbox" data-publish ${review.published && html`checked`} />
                        نمایش در صفحه‌ی رزرو</label
                      >`
                    : html`<small>بدون متن</small>`
                }
              </footer>
            </article>`,
        )}`
      : html`<div class="insight-empty">
          ${stats.answered ? "نظری در این دسته نیست." : enabled ? "هنوز کسی نظر نداده است. بعد از «انجام شد» کردن رزروها، پاسخ مهمان‌ها اینجا می‌آید." : "نظرسنجی را روشن کنید تا پاسخ مهمان‌ها اینجا بیاید."}
        </div>`,
  );
}

async function load() {
  const response = await fetch(`${cafeBaseUrl()}/reviews/all`),
    data = await safeResponseJson(response, "دریافت نظرها انجام نشد.");
  if (!response.ok) throw new Error(data.message || "دریافت نظرها انجام نشد.");
  report = data;
  render();
}
async function open() {
  adminDialog.close();
  report = null;
  filter = "all";
  showError();
  byId("reviewsBranch").textContent = `نظر مشتری‌های ${activeBranchProfile()?.name || "شعبه"}`;
  byId("reviewsSwitchNote").textContent = "";
  byId("reviewsEnabled").disabled = true;
  byId("reviewsStats").hidden = byId("reviewsFilter").hidden = true;
  setHtml(byId("reviewsList"), html`<div class="insight-empty">در حال دریافت…</div>`);
  reviewsPanelDialog.showModal();
  try {
    // The switch saves the branch's settings as a whole, so they are fetched first.
    const [settings] = await Promise.all([fetchSettings(), load()]);
    byId("reviewsEnabled").disabled = !settings;
  } catch (error) {
    setHtml(byId("reviewsList"), "");
    showError(error, "دریافت نظرها انجام نشد؛ دوباره باز کنید.");
  }
}

export function wireReviewsPanel() {
  byId("openReviews").onclick = open;
  byId("reviewsEnabled").onchange = async () => {
    const box = byId("reviewsEnabled");
    box.disabled = true;
    showError();
    try {
      await saveSettings({ reviewsEnabled: box.checked });
      if (report) report.enabled = box.checked;
    } catch {
      showError(new Error("تغییر ذخیره نشد؛ دوباره تلاش کنید."));
    } finally {
      box.disabled = false;
      render();
    }
  };
  byId("reviewsFilter").onclick = (event) => {
    const button = /** @type {HTMLElement | null} */ (
      /** @type {Element} */ (event.target).closest("[data-filter]")
    );
    if (!button) return;
    filter = /** @type {typeof filter} */ (button.dataset.filter);
    render();
  };
  byId("reviewsList").addEventListener("change", async (event) => {
    const box = /** @type {HTMLInputElement} */ (event.target),
      id = /** @type {HTMLElement | null} */ (box.closest("[data-review]"))?.dataset.review,
      review = report?.reviews.find((r) => r.id === id);
    if (!review || !box.matches("[data-publish]")) return;
    box.disabled = true;
    showError();
    try {
      const response = await fetch(
          `${cafeBaseUrl()}/reviews/${encodeURIComponent(String(review.id))}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ published: box.checked }),
          },
        ),
        data = await safeResponseJson(response, "تغییر نمایش نظر انجام نشد.");
      if (!response.ok) throw new Error(data.message || "تغییر نمایش نظر انجام نشد.");
      review.published = data.published;
      fetchReviews();
    } catch (error) {
      box.checked = review.published;
      showError(error, "تغییر نمایش نظر انجام نشد؛ دوباره تلاش کنید.");
    } finally {
      box.disabled = false;
    }
  });
}
