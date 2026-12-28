import { readableError, safeResponseJson } from "./api.js";
import {
  adminDialog,
  controlDialog,
  loyaltyAdjustDialog,
  loyaltyDialog,
  scheduleDialog,
} from "./dialogs.js";
import { byId, html, setHtml } from "./dom.js";
import { faDigits } from "./format.js";
import { fetchSettings } from "./profile.js";
import { fetchSchedule } from "./schedule.js";
import { store } from "./state.js";

export function renderLoyalty() {
  const data = store.loyaltyData;
  if (!data) return;
  byId("loyaltyTotal").textContent = faDigits(data.stats.total);
  byId("loyaltyReturning").textContent = faDigits(data.stats.returning);
  byId("loyaltyPoints").textContent = faDigits(data.stats.points);
  const list = byId("loyaltyList");
  if (!data.customers.length) {
    setHtml(
      list,
      html`<div class="insight-empty">هنوز مشتری‌ای با این مشخصات پیدا نشده است.</div>`,
    );
    return;
  }
  list.replaceChildren();
  data.customers.forEach((customer) => {
    const progress = Math.min(100, Math.round((customer.points / data.rewardThreshold) * 100)),
      item = document.createElement("article");
    item.className = "loyalty-customer";
    setHtml(
      item,
      html`<span class="loyalty-avatar">${customer.name.trim().charAt(0) || "م"}</span>
        <div class="loyalty-info">
          <h3>${customer.name}</h3>
          <p>
            ${faDigits(customer.mobile)} · ${faDigits(customer.completedVisits)} مراجعه تکمیل‌شده
          </p>
          <div class="loyalty-progress">
            <i><b style="width:${progress}%"></b></i
            ><small>${faDigits(customer.points)} از ${faDigits(data.rewardThreshold)} امتیاز</small>
          </div>
        </div>
        <strong>${faDigits(customer.points)}<small> امتیاز</small></strong
        >${data.canWrite && html`<button type="button" data-adjust>تغییر امتیاز</button>`}${data.canErase && html`<button type="button" class="erase-customer" data-erase>حذف اطلاعات</button>`}`,
    );
    item
      .querySelector("[data-adjust]")
      ?.addEventListener("click", () => openLoyaltyAdjust(customer));
    const erase = /** @type {HTMLButtonElement | null} */ (item.querySelector("[data-erase]"));
    erase?.addEventListener("click", () => eraseCustomer(customer, erase));
    list.appendChild(item);
  });
}
/** Deletes what the café keeps about a guest who asked for it. */
async function eraseCustomer(customer, button) {
  if (
    !confirm(
      `اطلاعات «${customer.name}» برای همیشه حذف شود؟ نام، موبایل، امتیاز، یادداشت‌ها، پیامک‌ها و نظرش پاک می‌شود. رزروهای قبلی بدون نام در گزارش‌ها می‌ماند. این کار برگشت ندارد.`,
    )
  )
    return;
  button.disabled = true;
  byId("loyaltyError").textContent = "";
  try {
    const response = await fetch(`/api/loyalty/${encodeURIComponent(customer.id)}`, {
        method: "DELETE",
      }),
      data = await safeResponseJson(response, "حذف اطلاعات انجام نشد.");
    if (!response.ok) throw new Error(data.message || "حذف اطلاعات انجام نشد.");
    await fetchLoyalty();
  } catch (err) {
    byId("loyaltyError").textContent = readableError(
      err,
      "حذف اطلاعات انجام نشد. دوباره تلاش کنید.",
    );
    button.disabled = false;
  }
}
export async function fetchLoyalty() {
  const error = byId("loyaltyError"),
    query = byId("loyaltySearch").value.trim(),
    list = byId("loyaltyList"),
    refresh = byId("refreshLoyalty"),
    search = byId("searchLoyalty");
  error.textContent = "";
  setHtml(list, html`<div class="insight-empty">در حال دریافت اطلاعات مشتریان…</div>`);
  refresh.disabled = true;
  search.disabled = true;
  try {
    const response = await fetch(`/api/loyalty?q=${encodeURIComponent(query)}`),
      data = await safeResponseJson(response, "دریافت باشگاه مشتریان انجام نشد.");
    if (!response.ok) throw new Error(data.message || "دریافت باشگاه مشتریان انجام نشد.");
    if (!data?.stats || !Array.isArray(data.customers))
      throw new Error("پاسخ باشگاه مشتریان معتبر نیست.");
    store.loyaltyData = data;
    renderLoyalty();
  } catch (err) {
    setHtml(
      list,
      html`<div class="insight-empty">اطلاعات مشتریان دریافت نشد. دوباره تلاش کنید.</div>`,
    );
    error.textContent = readableError(
      err,
      "ارتباط با باشگاه مشتریان برقرار نشد. دوباره تلاش کنید.",
    );
  } finally {
    refresh.disabled = false;
    search.disabled = false;
  }
}
export function openLoyaltyAdjust(customer) {
  byId("loyaltyCustomerId").value = customer.id;
  byId("loyaltyAdjustTitle").textContent = `امتیاز ${customer.name}`;
  byId("loyaltyAdjustment").value = "";
  byId("loyaltyNote").value = "";
  byId("loyaltyAdjustError").textContent = "";
  loyaltyDialog.close();
  loyaltyAdjustDialog.showModal();
}

export function wireLoyalty() {
  byId("openLoyalty").onclick = async () => {
    adminDialog.close();
    loyaltyDialog.showModal();
    await fetchLoyalty();
  };
  byId("refreshLoyalty").onclick = fetchLoyalty;
  byId("searchLoyalty").onclick = fetchLoyalty;
  byId("loyaltySearch").onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      fetchLoyalty();
    }
  };
  byId("loyaltyAdjustForm").onsubmit = async (event) => {
    event.preventDefault();
    const id = byId("loyaltyCustomerId").value,
      error = byId("loyaltyAdjustError"),
      button = /** @type {HTMLButtonElement} */ (
        /** @type {HTMLFormElement} */ (event.currentTarget).querySelector('button[type="submit"]')
      ),
      originalText = button.textContent;
    button.disabled = true;
    button.textContent = "در حال ثبت…";
    error.textContent = "";
    try {
      const response = await fetch(`/api/loyalty/${encodeURIComponent(id)}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            points: Number(byId("loyaltyAdjustment").value),
            note: byId("loyaltyNote").value,
          }),
        }),
        data = await safeResponseJson(response, "تغییر امتیاز انجام نشد.");
      if (!response.ok) throw new Error(data.message || "تغییر امتیاز انجام نشد.");
      if (!data?.stats || !Array.isArray(data.customers))
        throw new Error("پاسخ باشگاه مشتریان معتبر نیست.");
      store.loyaltyData = data;
      renderLoyalty();
      loyaltyAdjustDialog.close();
      loyaltyDialog.showModal();
    } catch (err) {
      error.textContent = readableError(err, "تغییر امتیاز انجام نشد. دوباره تلاش کنید.");
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  };
  // Editable dialogs load first and open after: data arriving once a dialog is open would
  // overwrite whatever was already changed in it.
  byId("openControlCenter").onclick = async () => {
    adminDialog.close();
    await fetchSettings();
    controlDialog.showModal();
  };
  byId("openSchedule").onclick = async () => {
    adminDialog.close();
    await fetchSchedule();
    scheduleDialog.showModal();
  };
}
