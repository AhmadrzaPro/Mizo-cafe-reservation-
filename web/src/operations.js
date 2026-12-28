import { cafeBaseUrl } from "./api.js";
import { refreshFloor as fetchAvailability } from "./floor3d/view.js";
import { adminDialog } from "./dialogs.js";
import { byId, html, setHtml, required } from "./dom.js";
import { switchBranch } from "./branch-switch.js";
import { faDigits, formatToman, isoDate, isoValue, latinDigits, setJalaliInput } from "./format.js";
import { applyManagerAccess, hasManagerPermission } from "./manager.js";
import { orderList } from "./menu.js";
import { store } from "./state.js";

// Phase 2: live operations dashboard
export const opsDialog = byId("opsDialog"),
  opsReservationDialog = byId("opsReservationDialog"),
  waitlistDialog = byId("waitlistDialog");
export function operationsUrl(path = "") {
  return `${cafeBaseUrl()}/operations${path}`;
}
export function opsStatusLabel(status) {
  return (
    {
      pending: "در انتظار",
      confirmed: "تأیید شده",
      arrived: "مشتری رسیده",
      completed: "تکمیل شده",
      cancelled: "لغو شده",
      no_show: "عدم مراجعه",
    }[status] || status
  );
}
export function sourceLabel(source) {
  return source === "phone" ? "تلفنی" : source === "walk_in" ? "حضوری" : "آنلاین";
}
export async function fetchOperations() {
  const sync = byId("opsSync");
  sync.textContent = "در حال تازه‌سازی…";
  try {
    const date = isoValue(byId("opsDate")) || isoDate(new Date()),
      time = byId("opsFloorTime").value || roundedFloorTime(),
      response = await fetch(`${operationsUrl()}?date=${date}&time=${encodeURIComponent(time)}`),
      data = await response.json();
    if (!response.ok) throw new Error(data.message || "دریافت عملیات ممکن نیست");
    store.opsData = data;
    renderOperations();
    sync.textContent = `به‌روز شد · ${new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date())}`;
  } catch (err) {
    sync.textContent = err.message;
  }
}
export function renderOperations() {
  if (!store.opsData) return;
  const s = store.opsData.stats,
    cards = document.querySelectorAll("#opsKpis article");
  /** @type {[string | number, string][]} */ ([
    [s.reservations, "رزرو امروز"],
    [s.guests, "مهمان"],
    [`${s.occupiedTables}/${s.totalTables}`, "میز قفل‌شده"],
    [s.remainingCapacity, "صندلی آزاد"],
    [s.delayed + s.waiting + (store.opsData.alerts?.length || 0), "نیازمند توجه"],
  ]).forEach(([value, label], i) => {
    required("span", cards[i]).textContent = label;
    required("strong", cards[i]).textContent = faDigits(value);
  });
  byId("opsNextReservation").textContent = store.opsData.nextReservation
    ? `رزرو بعدی: ${store.opsData.nextReservation.customerName}، ساعت ${faDigits(store.opsData.nextReservation.time)}`
    : "رزرو فعال دیگری باقی نمانده";
  renderOverstays();
  renderPreorders();
  renderOperationalReservations();
  renderOpsMap();
  renderWaitlist();
  fillOpsTables();
}
/** Guests still seated after their time, with the next booking that is coming to their table. */
export function renderOverstays() {
  const box = byId("opsAlerts"),
    alerts = store.opsData?.alerts || [],
    canWrite = hasManagerPermission("reservations.write");
  box.replaceChildren();
  box.hidden = !alerts.length;
  alerts.forEach((a) => {
    const item = document.createElement("div"),
      urgent = a.next && a.next.minutesUntil <= 30,
      who = a.customerName ? `${a.customerName} ` : "مهمان ",
      next = !a.next
        ? "رزرو دیگری برای این میز نیست."
        : a.next.minutesUntil > 0
          ? `رزرو بعدی ساعت ${faDigits(a.next.time)}${a.next.customerName ? ` (${a.next.customerName})` : ""}، ${faDigits(a.next.minutesUntil)} دقیقه دیگر.`
          : `مهمان بعدی${a.next.customerName ? ` (${a.next.customerName})` : ""} از ساعت ${faDigits(a.next.time)} منتظر این میز است.`;
    item.className = `ops-alert${urgent ? " urgent" : ""}`;
    setHtml(
      item,
      html`<div>
          <b>${a.tables.join("، ")}: ${who}هنوز نشسته است</b>
          <small
            >وقتش ساعت ${faDigits(a.endedAt)} تمام شده (${faDigits(a.minutesOver)} دقیقه پیش).
            ${next}</small
          >
        </div>
        ${canWrite && a.trackingCode && html`<button type="button">میز آزاد شد</button>`}`,
    );
    item.querySelector("button")?.addEventListener("click", async (event) => {
      const button = /** @type {HTMLButtonElement} */ (event.currentTarget);
      button.disabled = true;
      const response = await fetch(
        `${operationsUrl("/reservations")}/${encodeURIComponent(a.trackingCode)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "completed" }),
        },
      );
      if (response.ok) await fetchOperations();
      else button.disabled = false;
    });
    box.appendChild(item);
  });
}
/** What the bar has to make: the day's pre-orders still to come or being served, by time. */
export function renderPreorders() {
  const box = byId("opsPreorders"),
    orders = store.opsData?.preorders || [];
  box.hidden = !orders.length;
  setHtml(
    box,
    orders.length
      ? html`<header>
            <h3>پیش‌سفارش‌های این روز</h3>
            <small>${faDigits(orders.length)} سفارش</small>
          </header>
          <div class="ops-order-cards">
            ${orders.map(
              (o) =>
                html`<article class="${o.status}">
                  <p>
                    <time>${faDigits(o.time)}</time><b>${o.tables.join("، ") || "بدون میز"}</b
                    ><span>${o.status === "arrived" ? "مهمان رسیده" : o.customerName}</span>
                  </p>
                  <ul>
                    ${o.items.map((i) => html`<li><b>${faDigits(i.quantity)}×</b> ${i.name}</li>`)}
                  </ul>
                </article>`,
            )}
          </div>`
      : "",
  );
}
export function renderOperationalReservations() {
  const data = store.opsData;
  if (!data) return;
  const list = byId("opsReservationList"),
    query = latinDigits(byId("opsSearch").value).trim().toLowerCase(),
    filter = byId("opsStatusFilter").value,
    rows = data.reservations.filter(
      (r) =>
        (filter === "all" || r.status === filter) &&
        (!query || `${r.customerName} ${r.mobile} ${r.trackingCode}`.toLowerCase().includes(query)),
    );
  list.replaceChildren();
  if (!rows.length) {
    setHtml(
      list,
      html`<div class="ops-empty">
        رزروی با این فیلتر پیدا نشد.<br />رزرو تلفنی یا حضوری را از دکمه بالا ثبت کنید.
      </div>`,
    );
    return;
  }
  rows.forEach((r) => {
    const row = document.createElement("div");
    row.className = "ops-reservation-row";
    setHtml(
      row,
      html`<time>${faDigits(r.time)}</time>
        <div>
          <h4>${r.customerName}</h4>
          <p>
            ${faDigits(r.partySize)} نفر · ${r.tables.join("، ") || "بدون میز"}
            <span class="source">${sourceLabel(r.source)}</span>
            ${Number(r.noShows) > 0 && ["pending", "confirmed"].includes(r.status) && html`<span class="source missed">${faDigits(r.noShows)} بار نیامده</span>`}
            ${r.preorder && html`<span class="source">پیش‌سفارش ${formatToman(r.preorder.totalRials)}</span>`}
          </p>
        </div>
        <em class="ops-status ${r.status}">${opsStatusLabel(r.status)}</em>`,
    );
    if (hasManagerPermission("reservations.write")) row.onclick = () => openOpsReservation(r);
    else row.classList.add("readonly");
    list.appendChild(row);
  });
}
/** The branch's tables as cards: live status, a tap to lock a free one for a walk-in. */
export function renderOpsMap() {
  const data = store.opsData;
  if (!data) return;
  document.querySelector("#opsMapViewport .table-popover")?.remove();
  const floor = byId("opsFloor");
  floor.replaceChildren();
  data.tables.forEach((t) => {
    const b = document.createElement("button"),
      reservationLabel = t.reservation
        ? `${t.reservation.customerName ? t.reservation.customerName + " · " : ""}${faDigits(t.reservation.time)}`
        : `${faDigits(t.capacity)} نفره`;
    b.type = "button";
    b.className = `ops-table ${t.liveStatus}`;
    b.dataset.table = t.id;
    setHtml(b, html`<b>${t.name}</b><small>${reservationLabel}</small>`);
    b.onclick = (e) => {
      if (t.canQuickLock && hasManagerPermission("reservations.write")) quickLockTable(t, b);
      else openTablePopover(e, t);
    };
    floor.appendChild(b);
  });
}
export async function quickLockTable(table, button) {
  button.disabled = true;
  button.classList.add("locking");
  byId("opsFloorHint").textContent = `در حال قفل‌کردن ${table.name}…`;
  const payload = {
    customerName: "مهمان حضوری",
    mobile: "",
    source: "walk_in",
    status: "confirmed",
    date: isoValue(byId("opsDate")) || tehranClientNow().date,
    time: byId("opsFloorTime").value || roundedFloorTime(),
    partySize: Math.min(table.capacity, store.cafeSettings.maxPartySize || 20),
    tableIds: [table.id],
    notes: "ثبت سریع از نقشه سالن",
    internalNotes: "قفل سریع میز برای مراجعه حضوری",
  };
  try {
    const response = await fetch(operationsUrl("/reservations"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      data = await response.json();
    if (!response.ok) throw new Error(data.message || "قفل میز انجام نشد");
    byId("opsFloorHint").textContent = `${table.name} برای ساعت ${faDigits(payload.time)} قفل شد`;
    await Promise.all([fetchOperations(), fetchAvailability()]);
  } catch (error) {
    button.disabled = false;
    button.classList.remove("locking");
    byId("opsFloorHint").textContent = error.message;
  }
}
export async function quickReleaseTable(table, button) {
  button.disabled = true;
  const response = await fetch(
      `${operationsUrl("/reservations")}/${encodeURIComponent(table.reservation.trackingCode)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "cancelled" }),
      },
    ),
    data = await response.json();
  if (!response.ok) {
    button.disabled = false;
    byId("opsFloorHint").textContent = data.message || "آزادکردن میز انجام نشد";
    return;
  }
  byId("opsFloorHint").textContent = `${table.name} آزاد شد`;
  document.querySelector(".table-popover")?.remove();
  await Promise.all([fetchOperations(), fetchAvailability()]);
}
export function openTablePopover(event, table) {
  document.querySelector(".table-popover")?.remove();
  const box = document.createElement("div"),
    canEdit = hasManagerPermission("tables.write"),
    canRelease =
      hasManagerPermission("reservations.write") &&
      table.reservation?.source === "walk_in" &&
      table.reservation?.customerName === "مهمان حضوری";
  box.className = "table-popover";
  setHtml(
    box,
    html`<b>${table.name}</b
      ><small
        >${table.reservation ? `${table.reservation.customerName ? table.reservation.customerName + " · " : ""}ساعت ${faDigits(table.reservation.time)}` : "بدون رزرو فعال"}</small
      >${canRelease && html`<button class="quick-release">آزادکردن میز</button>`}${
        canEdit
          ? html`<div>
                <button
                  data-status="available"
                  class="${table.manualStatus === "available" ? "active" : ""}"
                >
                  آماده</button
                ><button
                  data-status="dirty"
                  class="${table.manualStatus === "dirty" ? "active" : ""}"
                >
                  نظافت</button
                ><button
                  data-status="inactive"
                  class="${table.manualStatus === "inactive" ? "active" : ""}"
                >
                  غیرفعال
                </button>
              </div>
              <small class="status-note"
                >«نظافت» و «غیرفعال» فقط رزروهای امروز را می‌بندند؛ برای مدت بیشتر، رزرو آنلاین میز
                را در ویرایشگر نقشه خاموش کنید.</small
              >`
          : html`<p>دسترسی شما فقط برای مشاهده است.</p>`
      }`,
  );
  const floor = byId("opsMapViewport"),
    rect = floor.getBoundingClientRect();
  box.style.left = `${floor.scrollLeft + Math.max(8, Math.min(floor.clientWidth - 220, event.clientX - rect.left - 105))}px`;
  box.style.top = `${floor.scrollTop + Math.max(8, Math.min(floor.clientHeight - 170, event.clientY - rect.top + 20))}px`;
  box
    .querySelector(".quick-release")
    ?.addEventListener("click", (event) => quickReleaseTable(table, event.currentTarget));
  /** @type {NodeListOf<HTMLButtonElement>} */ (box.querySelectorAll("[data-status]")).forEach(
    (btn) =>
      (btn.onclick = async () => {
        await updateTableStatus(table.id, btn.dataset.status);
        box.remove();
      }),
  );
  floor.appendChild(box);
}
export async function updateTableStatus(id, status) {
  const response = await fetch(`${operationsUrl("/tables")}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status }),
  });
  if (response.ok) await fetchOperations();
}
export function renderWaitlist() {
  const data = store.opsData;
  if (!data) return;
  const list = byId("opsWaitlist"),
    waiting = data.waitlist.filter((w) => w.status === "waiting");
  byId("waitCount").textContent = waiting.length
    ? `${faDigits(waiting.length)} گروه منتظر`
    : "بدون مشتری منتظر";
  list.replaceChildren();
  if (!data.waitlist.length) {
    setHtml(list, html`<div class="ops-empty">لیست انتظار خالی است</div>`);
    return;
  }
  data.waitlist.forEach((w) => {
    const item = document.createElement("div");
    item.className = "wait-row";
    const elapsed = Math.max(0, Math.floor((Date.now() - new Date(w.createdAt).getTime()) / 60000));
    setHtml(
      item,
      html`<header><b>${w.customerName}</b><time>${faDigits(elapsed)} دقیقه</time></header>
        <p>${faDigits(w.partySize)} نفر · انتظار اعلامی ${faDigits(w.quotedMinutes)} دقیقه</p>
        <div class="wait-actions">
          <button data-status="seated">میز گرفت</button
          ><button data-status="${w.status === "called" ? "waiting" : "called"}">
            ${w.status === "called" ? "بازگشت به انتظار" : "اعلام به مشتری"}
          </button>
        </div>`,
    );
    item
      .querySelectorAll("button")
      .forEach((btn) => (btn.onclick = () => updateWaitlist(w.id, btn.dataset.status)));
    list.appendChild(item);
  });
}
export async function updateWaitlist(id, status) {
  const response = await fetch(`${operationsUrl("/waitlist")}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status }),
  });
  if (response.ok) await fetchOperations();
}
export function fillOpsTables(selected = "") {
  const select = byId("opsTableSelect");
  setHtml(select, html`<option value="">انتخاب میز</option>`);
  (store.opsData?.tables || [])
    .filter((t) => t.reservable && t.liveStatus !== "inactive")
    .forEach((t) => {
      const option = document.createElement("option");
      option.value = t.id;
      option.textContent = `${t.name} · ${faDigits(t.capacity)} نفره${t.liveStatus === "available" ? "" : " · " + { occupied: "مشغول", upcoming: "رزرو آینده", awaiting: "منتظر ورود", dirty: "نظافت" }[t.liveStatus]}`;
      option.selected = t.id === selected;
      select.appendChild(option);
    });
}
/** @param {import("./types").OpsReservation | null} [reservation] */
export function openOpsReservation(reservation = null) {
  byId("opsReservationForm").reset();
  byId("opsTrackingCode").value = reservation?.trackingCode || "";
  byId("opsFormTitle").textContent = reservation ? "ویرایش رزرو" : "ثبت رزرو تلفنی یا حضوری";
  byId("opsCustomerName").value = reservation?.customerName || "";
  byId("opsCustomerMobile").value = reservation?.mobile || "";
  byId("opsSource").value = reservation?.source === "walk_in" ? "walk_in" : "phone";
  byId("opsSource").disabled = !!reservation;
  byId("opsReservationStatus").value = reservation?.status || "confirmed";
  setJalaliInput(
    byId("opsReservationDate"),
    reservation?.date || isoValue(byId("opsDate")) || isoDate(new Date()),
  );
  byId("opsReservationTime").value =
    reservation?.time ||
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date());
  byId("opsPartySize").value = String(reservation?.partySize || 2);
  byId("opsOrder").hidden = !reservation?.preorder;
  setHtml(byId("opsOrder"), orderList(reservation?.preorder) || "");
  byId("opsCustomerNote").value = reservation?.notes || "";
  byId("opsInternalNote").value = reservation?.internalNotes || "";
  byId("opsFormError").textContent = "";
  fillOpsTables(reservation?.tableIds?.[0] || "");
  opsReservationDialog.showModal();
}
export function tehranClientNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}
export function roundedFloorTime() {
  const now = tehranClientNow(),
    minutes = now.minute;
  return `${String(now.hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
export async function openOperations() {
  adminDialog.close();
  applyManagerAccess();
  opsDialog.classList.toggle(
    "table-only",
    !hasManagerPermission("reservations.read") && !hasManagerPermission("waitlist.read"),
  );
  setJalaliInput(byId("opsDate"), tehranClientNow().date);
  byId("opsFloorTime").value = roundedFloorTime();
  byId("opsBranch").value = store.currentBranch;
  opsDialog.showModal();
  await fetchOperations();
  clearInterval(store.opsRefreshTimer ?? undefined);
  store.opsRefreshTimer = setInterval(() => {
    if (opsDialog.open) fetchOperations();
  }, 45000);
}
export function exitOperations() {
  clearInterval(store.opsRefreshTimer ?? undefined);
  opsDialog.close();
  adminDialog.showModal();
}

export function wireOperations() {
  byId("opsReservationForm").onsubmit = async (e) => {
    e.preventDefault();
    const code = byId("opsTrackingCode").value,
      button = byId("saveOperationalReservation"),
      error = byId("opsFormError"),
      payload = {
        customerName: byId("opsCustomerName").value,
        mobile: latinDigits(byId("opsCustomerMobile").value),
        source: byId("opsSource").value,
        status: byId("opsReservationStatus").value,
        date: isoValue(byId("opsReservationDate")),
        time: byId("opsReservationTime").value,
        partySize: Number(byId("opsPartySize").value),
        tableIds: [byId("opsTableSelect").value],
        notes: byId("opsCustomerNote").value,
        internalNotes: byId("opsInternalNote").value,
      };
    button.disabled = true;
    error.textContent = "";
    try {
      if (!payload.date) throw new Error("تاریخ رزرو را از تقویم شمسی انتخاب کنید.");
      const response = await fetch(
          code
            ? `${operationsUrl("/reservations")}/${encodeURIComponent(code)}`
            : operationsUrl("/reservations"),
          {
            method: code ? "PATCH" : "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          },
        ),
        data = await response.json();
      if (!response.ok) throw new Error(data.message || "ذخیره رزرو انجام نشد");
      opsReservationDialog.close();
      await Promise.all([fetchOperations(), fetchAvailability()]);
    } catch (err) {
      error.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
  byId("waitlistForm").onsubmit = async (e) => {
    e.preventDefault();
    const error = byId("waitFormError"),
      payload = {
        customerName: byId("waitCustomerName").value,
        mobile: latinDigits(byId("waitCustomerMobile").value),
        partySize: Number(byId("waitPartySize").value),
        quotedMinutes: Number(byId("waitQuoted").value),
        notes: byId("waitNotes").value,
      };
    error.textContent = "";
    try {
      const response = await fetch(operationsUrl("/waitlist"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
        data = await response.json();
      if (!response.ok) throw new Error(data.message || "ثبت لیست انتظار انجام نشد");
      waitlistDialog.close();
      byId("waitlistForm").reset();
      await fetchOperations();
    } catch (err) {
      error.textContent = err.message;
    }
  };
  byId("openOperations").onclick = openOperations;
  byId("opsExit").onclick = exitOperations;
  byId("opsMobileExit").onclick = exitOperations;
  byId("opsRefresh").onclick = fetchOperations;
  byId("opsDate").onchange = fetchOperations;
  byId("opsFloorTime").onchange = fetchOperations;
  byId("opsFloorNow").onclick = () => {
    byId("opsFloorTime").value = roundedFloorTime();
    fetchOperations();
  };
  byId("opsBranch").onchange = () => switchBranch(byId("opsBranch").value, true);
  byId("opsSearch").oninput = renderOperationalReservations;
  byId("opsStatusFilter").onchange = renderOperationalReservations;
  byId("addOperationalReservation").onclick = () => openOpsReservation();
  byId("opsAddQuick").onclick = () => openOpsReservation();
  byId("addWaitlist").onclick = () => {
    byId("waitFormError").textContent = "";
    waitlistDialog.showModal();
  };
}
