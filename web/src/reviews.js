// Ratings on the guest's side: the survey after a visit, opened from its SMS link (/r/<token>) or
// from tracking, and the comments the café shows on its booking page. The café's side is
// reviews-panel.js.
import { cafeBaseUrl, readableError, safeResponseJson } from "./api.js";
import { reviewsDialog, surveyDialog } from "./dialogs.js";
import { byId, html, setHtml } from "./dom.js";
import { faDigits, formatPersianDate } from "./format.js";
import { pagePath } from "./state.js";

/** @typedef {import("./types").Survey} Survey */

/** The token of the survey this page was opened at, else "". */
export const surveyToken = pagePath.cafe === "r" ? pagePath.branch : "";

/** A rating as stars, read out as a number. */
export const stars = (/** @type {number} */ rating) =>
  html`<span class="stars" role="img" aria-label="${faDigits(rating)} از ۵"
    >${"★".repeat(rating)}<i>${"★".repeat(5 - rating)}</i></span
  >`;
export const faRating = (/** @type {number} */ value) =>
  value.toLocaleString("fa-IR", { maximumFractionDigits: 1 });

const WORDS = ["", "خیلی بد", "بد", "معمولی", "خوب", "عالی"];

/** @param {Survey} survey */
function thanks(survey) {
  setHtml(
    byId("surveyBody"),
    html`<div class="survey-done">
      ${stars(survey.rating || 0)}
      <h2>ممنون از نظرتان</h2>
      <p>
        ${(survey.rating || 0) <= 3 ? `نظرتان به مدیر ${survey.cafeName} می‌رسد تا دفعه‌ی بعد بهتر باشد.` : `خوشحالیم که در ${survey.cafeName} به شما خوش گذشت.`}
      </p>
      <a class="primary-btn" href="${survey.bookingUrl}">رزرو دوباره</a>
    </div>`,
  );
}
/** @param {string} token @param {Survey} survey */
function form(token, survey) {
  const body = byId("surveyBody");
  setHtml(
    body,
    html`<span class="step-label">${survey.cafeName} · ${survey.branchName}</span>
      <h2>${survey.customerName}، چطور بود؟</h2>
      <p>مراجعه‌ی ${formatPersianDate(survey.date)}، ساعت ${faDigits(survey.time)}</p>
      <form id="surveyForm">
        <fieldset class="star-input">
          <legend class="sr-only">امتیاز شما</legend>
          ${[1, 2, 3, 4, 5].map((n) => html`<label title="${WORDS[n]}"><input type="radio" name="rating" value="${n}" aria-label="${faDigits(n)} از ۵، ${WORDS[n]}" /><span aria-hidden="true">★</span></label>`)}
        </fieldset>
        <p class="star-word" aria-hidden="true">یکی از ستاره‌ها را بزنید</p>
        <label
          >نظر شما (اختیاری)<textarea
            name="comment"
            maxlength="500"
            rows="4"
            placeholder="چه چیزی خوب بود؟ چه چیزی بهتر شود؟"
          ></textarea></label
        ><small class="survey-note"
          >ممکن است کافه نظرتان را فقط با اسم کوچکتان در صفحه‌ی رزرو نشان دهد.</small
        >
        <p class="form-error" role="alert" hidden></p>
        <button class="primary-btn" type="submit">ثبت نظر</button>
      </form>`,
  );
  const element = /** @type {HTMLFormElement} */ (body.querySelector("form")),
    error = /** @type {HTMLElement} */ (element.querySelector(".form-error")),
    word = /** @type {HTMLElement} */ (element.querySelector(".star-word")),
    submit = /** @type {HTMLButtonElement} */ (element.querySelector('[type="submit"]')),
    rating = () => Number(new FormData(element).get("rating") || 0);
  element.addEventListener("change", () => {
    const value = rating();
    element.querySelectorAll(".star-input label").forEach((label, i) => {
      label.classList.toggle("on", i < value);
    });
    word.textContent = WORDS[value] || "یکی از ستاره‌ها را بزنید";
  });
  element.onsubmit = async (event) => {
    event.preventDefault();
    error.hidden = true;
    try {
      if (!rating()) throw new Error("اول از ۱ تا ۵ ستاره انتخاب کنید.");
      submit.disabled = true;
      const response = await fetch(`/api/reviews/${token}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rating: rating(), comment: new FormData(element).get("comment") }),
        }),
        data = await safeResponseJson(response, "ثبت نظر انجام نشد.");
      if (!response.ok) throw new Error(data.message || "ثبت نظر انجام نشد.");
      thanks(data);
    } catch (problem) {
      error.textContent = readableError(problem, "ثبت نظر انجام نشد؛ دوباره تلاش کنید.");
      error.hidden = false;
      submit.disabled = false;
    }
  };
}

/** Opens the survey of a visit; answers the page it came from, if it exists. @param {string} token */
export async function openSurvey(token) {
  /** @type {Survey | null} */
  let survey = null;
  let message = "نظرسنجی باز نشد؛ اتصال اینترنت را بررسی و دوباره تلاش کنید.";
  try {
    const response = await fetch(`/api/reviews/${token}`),
      data = await response.json();
    if (response.ok) survey = data;
    else message = data.message || message;
  } catch {}
  if (!survey)
    setHtml(
      byId("surveyBody"),
      html`<div class="survey-done">
        <h2>نظرسنجی پیدا نشد</h2>
        <p>${message}</p>
      </div>`,
    );
  else if (survey.answered) thanks(survey);
  else form(token, survey);
  if (!surveyDialog.open) surveyDialog.showModal();
  return survey;
}

/** The page of an SMS link: only the survey, and leaving it goes on to the café. */
export async function showSurveyPage() {
  document.body.dataset.mode = "survey";
  const survey = await openSurvey(surveyToken);
  document.title = survey ? `${survey.cafeName} — نظر شما` : "نظرسنجی";
  surveyDialog.addEventListener("close", () => location.assign(survey?.bookingUrl || "/"));
}

let request = 0;
/** Fetches the comments the branch shows, and its rating beside the café's name. */
export async function fetchReviews() {
  const id = ++request,
    button = byId("floorReviews");
  /** @type {import("./types").PublicReviews | null} */
  let data = null;
  try {
    const response = await fetch(`${cafeBaseUrl()}/reviews`);
    if (response.ok) data = await response.json();
  } catch {}
  // A later request, for another branch, answers for itself.
  if (id !== request) return;
  button.hidden = !data?.reviews.length;
  if (!data || button.hidden) return;
  const { average, count, reviews } = data;
  setHtml(button, html`<b>★</b> ${average === null ? "نظر مهمان‌ها" : faRating(average)}`);
  button.setAttribute(
    "aria-label",
    average === null ? "نظر مهمان‌ها" : `امتیاز ${faRating(average)} از ۵، دیدن نظر مهمان‌ها`,
  );
  setHtml(
    byId("reviewsBody"),
    html`${
      average !== null &&
      html`<p class="reviews-average">
        <b>${faRating(average)}</b
        ><span
          >${stars(Math.round(average))}<small
            >میانگین ${faDigits(count)} امتیاز مهمان‌ها</small
          ></span
        >
      </p>`
    }
    ${reviews.map(
      (review) =>
        html`<article>
          <header>
            <b>${review.name}</b>${stars(review.rating)}<small
              >${formatPersianDate(review.date)}</small
            >
          </header>
          <p>${review.comment}</p>
        </article>`,
    )}`,
  );
}

export function wireReviews() {
  byId("floorReviews").onclick = () => reviewsDialog.showModal();
}
