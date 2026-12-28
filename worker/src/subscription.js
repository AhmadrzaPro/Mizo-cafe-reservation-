import { paymentGateway } from "./gateway.js";
import { reply, replyWithHeaders } from "./http.js";
import { validCardNumber } from "./util/card.js";
import { isDemo } from "./util/env.js";
import { randomId } from "./util/ids.js";
import { normalizeDigits } from "./util/mobile.js";
// The platform's default subscription terms; each can be changed with an environment variable
// (see subscriptionTerms). Prices are in rials: 70,000,000 rials = 7,000,000 toman.
export const SUBSCRIPTION_DEFAULTS = Object.freeze({
  // The first active branch, per month.
  unitPriceRials: 70000000,
  // The share of the first branch's price charged for each further branch (80% = 20% off).
  extraBranchPercent: 80,
  // The first cafés to pay can get a discount for a time, locked in at their first approved
  // payment. Off by default (no places); SUBSCRIPTION_FOUNDING_CAFES opens it. Cafés that already
  // have the founding price keep it until it ends.
  foundingCafes: 0,
  foundingDiscountPercent: 30,
  foundingMonths: 12,
  // A year paid at once costs this many months.
  annualMonthsCharged: 10,
  // Booking messages (confirmations and reminders) included per active branch in 30 days.
  smsPerBranch: 300,
  // Extra messages sold online in packs; packs are off until their price is set.
  smsPackSize: 500,
  smsPackPriceRials: 0,
  trialDays: 14,
});
export const subscriptionUnitPriceRials = SUBSCRIPTION_DEFAULTS.unitPriceRials;
export const SUBSCRIPTION_TRIAL_DAYS = SUBSCRIPTION_DEFAULTS.trialDays;
/** An integer setting within [min, max], or the fallback when it is unset or out of range. */
function setting(value, fallback, min, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}
/** Rounds rials to whole thousands of toman (10,000 rials), as prices are quoted. */
const roundPrice = (rials) => Math.round(rials / 10000) * 10000;
/**
 * The platform's subscription terms, from the environment with the defaults above.
 * @param {Partial<import("./types").Env>} env
 */
export function subscriptionTerms(env = {}) {
  const d = SUBSCRIPTION_DEFAULTS,
    unitPriceRials = setting(env.SUBSCRIPTION_BRANCH_PRICE_RIALS, d.unitPriceRials, 0);
  return {
    unitPriceRials,
    extraBranchPriceRials: setting(
      env.SUBSCRIPTION_EXTRA_BRANCH_PRICE_RIALS,
      roundPrice((unitPriceRials * d.extraBranchPercent) / 100),
      0,
    ),
    foundingCafes: setting(env.SUBSCRIPTION_FOUNDING_CAFES, d.foundingCafes, 0, 100000),
    foundingDiscountPercent: setting(
      env.SUBSCRIPTION_FOUNDING_DISCOUNT_PERCENT,
      d.foundingDiscountPercent,
      0,
      90,
    ),
    foundingMonths: setting(env.SUBSCRIPTION_FOUNDING_MONTHS, d.foundingMonths, 1, 60),
    annualMonthsCharged: setting(
      env.SUBSCRIPTION_ANNUAL_MONTHS_CHARGED,
      d.annualMonthsCharged,
      1,
      12,
    ),
    // 0 switches the quota off.
    smsPerBranch: setting(env.SMS_MONTHLY_QUOTA_PER_BRANCH, d.smsPerBranch, 0, 1000000),
    smsPackSize: setting(env.SMS_PACK_SIZE, d.smsPackSize, 1, 100000),
    smsPackPriceRials: setting(env.SMS_PACK_PRICE_RIALS, d.smsPackPriceRials, 0),
    trialDays: setting(env.SUBSCRIPTION_TRIAL_DAYS, d.trialDays, 1, 365),
  };
}
/** @typedef {ReturnType<typeof subscriptionTerms>} SubscriptionTerms */
export const subscriptionOffer = {
  id: "standard",
  name: "اشتراک کامل کافیو",
  features: [
    "همه امکانات کافیو",
    "تخفیف برای شعبه‌های دوم به بعد",
    "سهمیه ماهانه پیامک رزرو برای هر شعبه",
  ],
};
const DAY = 86400000;
// Days a café keeps online booking after its trial or paid period ends without payment.
export const SUBSCRIPTION_GRACE_DAYS = 3;
// Where a subscription stands at `now`. A trial or paid period that has ended counts as past_due
// even before the scheduled job records it, and online booking pauses once the grace period is
// over. A subscription that is off, or has no end date (set by the SaaS admin), never pauses.
export function subscriptionStanding(row, now = Date.now()) {
  const status = row?.status || "inactive",
    idle = { status, endsAt: null, graceEndsAt: null, bookingPaused: false };
  if (!row?.enabled || !["trial", "active", "past_due"].includes(status)) return idle;
  const endsAt =
      status === "trial"
        ? row.trial_ends_at
        : status === "active"
          ? row.current_period_ends_at
          : row.current_period_ends_at || row.trial_ends_at || row.updated_at,
    end = Date.parse(endsAt || "");
  if (!Number.isFinite(end)) return status === "past_due" ? { ...idle, bookingPaused: true } : idle;
  if (status !== "past_due" && end > now) return { ...idle, endsAt };
  const graceEnd = end + SUBSCRIPTION_GRACE_DAYS * DAY;
  return {
    status: "past_due",
    endsAt,
    graceEndsAt: new Date(graceEnd).toISOString(),
    bookingPaused: now >= graceEnd,
  };
}
/** @param {any} db @param {string} cafeId */
export async function onlineBookingPaused(db, cafeId) {
  const row = await db
    .prepare(
      "SELECT enabled,status,trial_ends_at,current_period_ends_at,updated_at FROM saas_subscriptions WHERE cafe_id=? LIMIT 1",
    )
    .bind(cafeId)
    .first();
  return subscriptionStanding(row).bookingPaused;
}
/** The same, by café slug, in one query. @param {any} db @param {string} slug */
export async function onlineBookingPausedBySlug(db, slug) {
  const row = await db
    .prepare(
      "SELECT s.enabled,s.status,s.trial_ends_at,s.current_period_ends_at,s.updated_at FROM saas_subscriptions s JOIN cafes c ON c.id=s.cafe_id WHERE c.slug=? LIMIT 1",
    )
    .bind(slug)
    .first();
  return subscriptionStanding(row).bookingPaused;
}
// Scheduled: records ended trials and paid periods as past_due, with an entry in each café's history.
/** @param {any} db */
export async function expireSubscriptions(db, now = new Date().toISOString()) {
  const ended =
    "enabled=1 AND ((status='trial' AND trial_ends_at IS NOT NULL AND trial_ends_at<=?) OR (status='active' AND current_period_ends_at IS NOT NULL AND current_period_ends_at<=?))";
  await db.batch([
    db
      .prepare(
        `INSERT INTO subscription_events (id,cafe_id,type,from_plan,to_plan,amount_rials,note,created_at) SELECT 'subevent:'||lower(hex(randomblob(16))),cafe_id,'expired',plan,plan,0,CASE status WHEN 'trial' THEN 'پایان دوره آزمایشی' ELSE 'پایان دوره پرداخت‌شده' END,? FROM saas_subscriptions WHERE ${ended}`,
      )
      .bind(now, now, now),
    db
      .prepare(`UPDATE saas_subscriptions SET status='past_due',updated_at=? WHERE ${ended}`)
      .bind(now, now, now),
  ]);
}
/**
 * The monthly fee of a café with `activeBranchCount` active branches: the first at the full price,
 * each further one at the extra-branch price, less the founding discount while the café has it.
 * @param {number} activeBranchCount @param {SubscriptionTerms} [terms] @param {boolean} [founding]
 */
export function pricedSubscription(
  activeBranchCount,
  terms = subscriptionTerms(),
  founding = false,
) {
  const count = Math.max(0, Number(activeBranchCount) || 0),
    listPriceRials = count ? terms.unitPriceRials + (count - 1) * terms.extraBranchPriceRials : 0,
    foundingDiscountRials = founding
      ? roundPrice((listPriceRials * terms.foundingDiscountPercent) / 100)
      : 0,
    monthlyPriceRials = listPriceRials - foundingDiscountRials;
  return {
    ...subscriptionOffer,
    activeBranchCount: count,
    unitPriceRials: terms.unitPriceRials,
    extraBranchPriceRials: terms.extraBranchPriceRials,
    listPriceRials,
    foundingDiscountRials,
    monthlyPriceRials,
    annualMonthsCharged: terms.annualMonthsCharged,
    annualPriceRials: monthlyPriceRials * terms.annualMonthsCharged,
  };
}
/** What a payment of `months` (1 or 12) costs. @param {ReturnType<typeof pricedSubscription>} offer */
export const paymentAmount = (offer, months) =>
  months === 12 ? offer.annualPriceRials : offer.monthlyPriceRials * months;
/** Days a paid period of `months` adds: a year is 365 days, a month 30. */
export const paidDays = (months) => (months === 12 ? 365 : 30 * Math.max(1, months));

/**
 * What an approved payment does, as statements to run in one batch right after the one that marked
 * it approved at `nowIso`. Each runs only if the payment is approved with that review time, so a
 * repeated approval or callback cannot apply it twice. A subscription payment extends the paid
 * period (from today, or from the current period's end if later) and starts the founding period
 * of a café's first payment at the founding price; an SMS pack adds its messages as credit.
 * @param {any} db @param {Record<string, any>} payment a subscription_payments row, with the
 * café's current_period_ends_at @param {string} nowIso @param {SubscriptionTerms} terms
 * @param {string} note the history entry's text
 */
export function settledPaymentStatements(db, payment, nowIso, terms, note) {
  const approved =
      "(SELECT status FROM subscription_payments WHERE id=?)='approved' AND (SELECT reviewed_at FROM subscription_payments WHERE id=?)=?",
    guard = [payment.id, payment.id, nowIso],
    amount = Number(payment.amount_rials),
    event = (type) =>
      db
        .prepare(
          `INSERT INTO subscription_events (id,cafe_id,type,from_plan,to_plan,amount_rials,note,created_at) SELECT ?,?,?,'standard','standard',?,?,? WHERE ${approved}`,
        )
        .bind(randomId("subevent"), payment.cafe_id, type, amount, note, nowIso, ...guard);
  if (payment.kind === "sms")
    return [
      db
        .prepare(
          `INSERT INTO saas_subscriptions (cafe_id,enabled,plan,status,monthly_price_rials,sms_credit,created_at,updated_at) SELECT ?,0,'standard','inactive',0,?,?,? WHERE ${approved} ON CONFLICT(cafe_id) DO UPDATE SET sms_credit=sms_credit+excluded.sms_credit,updated_at=excluded.updated_at`,
        )
        .bind(payment.cafe_id, Number(payment.sms_count), nowIso, nowIso, ...guard),
      event("sms_pack"),
    ];
  const months = Number(payment.months || 1),
    now = Date.parse(nowIso),
    currentEnd = Date.parse(payment.current_period_ends_at || ""),
    start = Number.isFinite(currentEnd) && currentEnd > now ? currentEnd : now,
    periodEnd = new Date(start + paidDays(months) * DAY).toISOString(),
    monthly = Math.round(amount / (months === 12 ? terms.annualMonthsCharged : months)),
    foundingEnd = new Date(now);
  foundingEnd.setUTCMonth(foundingEnd.getUTCMonth() + terms.foundingMonths);
  return [
    db
      .prepare(
        // An upsert, so a café without a subscription record still gets the period it paid for.
        `INSERT INTO saas_subscriptions (cafe_id,enabled,plan,status,monthly_price_rials,trial_ends_at,current_period_ends_at,created_at,updated_at) SELECT ?,1,'standard','active',?,NULL,?,?,? WHERE ${approved} ON CONFLICT(cafe_id) DO UPDATE SET enabled=1,status='active',monthly_price_rials=excluded.monthly_price_rials,current_period_ends_at=excluded.current_period_ends_at,updated_at=excluded.updated_at`,
      )
      .bind(payment.cafe_id, monthly, periodEnd, nowIso, nowIso, ...guard),
    db
      .prepare(
        `UPDATE saas_subscriptions SET founding_until=? WHERE cafe_id=? AND founding_until IS NULL AND ?=1 AND ${approved}`,
      )
      .bind(foundingEnd.toISOString(), payment.cafe_id, Number(payment.founding || 0), ...guard),
    event(payment.method === "card" ? "payment_card" : "payment_online"),
  ];
}

/**
 * Whether a café pays the founding price: while its founding period runs, or, before its first
 * approved payment, while founding places remain. Places count the cafés that have the price and
 * other cafés whose founding-price transfer waits for review.
 * @param {any} db @param {string | null} cafeId @param {SubscriptionTerms} terms
 * @returns {Promise<{ founding: boolean, foundingUntil: string | null, placesLeft: number }>}
 */
export async function foundingStanding(db, cafeId, terms, now = Date.now()) {
  const row = await db
      .prepare(
        "SELECT (SELECT founding_until FROM saas_subscriptions WHERE cafe_id=?) AS until,(SELECT COUNT(*) FROM subscription_payments WHERE cafe_id=? AND status='approved' AND kind='subscription') AS approved,(SELECT COUNT(*) FROM saas_subscriptions WHERE founding_until IS NOT NULL) + (SELECT COUNT(DISTINCT cafe_id) FROM subscription_payments WHERE status='submitted' AND founding=1 AND cafe_id!=? AND cafe_id NOT IN (SELECT cafe_id FROM saas_subscriptions WHERE founding_until IS NOT NULL)) AS taken",
      )
      .bind(cafeId, cafeId, cafeId)
      .first(),
    placesLeft = Math.max(0, terms.foundingCafes - Number(row?.taken || 0)),
    until = row?.until || null;
  if (until) return { founding: Date.parse(until) > now, foundingUntil: until, placesLeft };
  const eligible =
    terms.foundingDiscountPercent > 0 && !Number(row?.approved || 0) && placesLeft > 0;
  return { founding: eligible, foundingUntil: null, placesLeft };
}
/**
 * Booking messages a café may send in 30 days, and how many it has sent. Past the quota, messages
 * draw on the credit the platform owner adds in the SaaS console. A quota of 0 means no limit.
 * @param {any} db @param {string} cafeId @param {SubscriptionTerms} terms
 */
export async function smsAllowance(db, cafeId, terms, now = Date.now()) {
  const since = new Date(now - 30 * DAY).toISOString(),
    row = await db
      .prepare(
        "SELECT (SELECT COUNT(*) FROM branches WHERE cafe_id=? AND active=1) AS branches,(SELECT COUNT(*) FROM sms_messages m JOIN branches b ON b.id=m.branch_id WHERE b.cafe_id=? AND m.status IN ('sent','demo_sent') AND m.sent_at>=?) AS used,(SELECT sms_credit FROM saas_subscriptions WHERE cafe_id=?) AS credit",
      )
      .bind(cafeId, cafeId, since, cafeId)
      .first(),
    quota = terms.smsPerBranch * Math.max(1, Number(row?.branches || 0));
  return {
    limited: terms.smsPerBranch > 0,
    quota: terms.smsPerBranch > 0 ? quota : 0,
    used: Number(row?.used || 0),
    credit: Number(row?.credit || 0),
    windowDays: 30,
  };
}
/**
 * Whether one more booking message may go out: within the quota, or by spending one credit.
 * @param {any} db @param {string} cafeId @param {SubscriptionTerms} terms
 */
export async function claimSms(db, cafeId, terms) {
  if (!terms.smsPerBranch) return true;
  const allowance = await smsAllowance(db, cafeId, terms);
  if (allowance.used < allowance.quota) return true;
  const spent = await db
    .prepare(
      "UPDATE saas_subscriptions SET sms_credit=sms_credit-1 WHERE cafe_id=? AND sms_credit>0",
    )
    .bind(cafeId)
    .run();
  return Boolean(spent.meta?.changes);
}
// How cafés may pay the platform: the platform's card for card-to-card transfers (configured with
// SUBSCRIPTION_CARD_NUMBER and SUBSCRIPTION_CARD_HOLDER) and, in demo mode, a simulated renewal.
/** @param {import("./types").Env} env */
export function subscriptionPaymentOptions(env) {
  const cardNumber = validCardNumber(env.SUBSCRIPTION_CARD_NUMBER);
  return {
    card: cardNumber ? { cardNumber, cardHolder: env.SUBSCRIPTION_CARD_HOLDER || "" } : null,
    demo: isDemo(env),
    // How the owner pays online: through the gateway, simulated in demo mode, or not at all.
    online: paymentGateway(env)?.name || (isDemo(env) ? "demo" : "none"),
    terms: subscriptionTerms(env),
  };
}
/** @typedef {{ card?: { cardNumber: string, cardHolder: string } | null, demo?: boolean, online?: string, terms?: SubscriptionTerms }} SubscriptionOptions */
/** @param {any} db @param {string} cafeId @param {SubscriptionOptions} [options] */
export async function readSubscription(db, cafeId, options = {}) {
  const terms = options.terms || subscriptionTerms(),
    [standingFounding, sms] = await Promise.all([
      foundingStanding(db, cafeId, terms),
      smsAllowance(db, cafeId, terms),
    ]);
  const [row, branches, events, pending] = await db.batch([
      db
        .prepare(
          "SELECT cafe_id,enabled,plan,status,monthly_price_rials,trial_ends_at,current_period_ends_at,created_at,updated_at FROM saas_subscriptions WHERE cafe_id=? LIMIT 1",
        )
        .bind(cafeId),
      db
        .prepare("SELECT COUNT(*) AS count FROM branches WHERE cafe_id=? AND active=1")
        .bind(cafeId),
      db
        .prepare(
          "SELECT id,type,from_plan,to_plan,amount_rials,note,created_at FROM subscription_events WHERE cafe_id=? ORDER BY created_at DESC LIMIT 12",
        )
        .bind(cafeId),
      db
        .prepare(
          "SELECT id,amount_rials,months,reference,created_at FROM subscription_payments WHERE cafe_id=? AND status='submitted' ORDER BY created_at DESC LIMIT 1",
        )
        .bind(cafeId),
    ]),
    pendingRow = pending.results?.[0],
    subscription = row.results?.[0],
    standing = subscriptionStanding(subscription),
    offer = pricedSubscription(branches.results?.[0]?.count, terms, standingFounding.founding);
  return {
    optional: false,
    enabled: Boolean(subscription?.enabled),
    plan: "standard",
    status: standing.status,
    endsAt: standing.endsAt,
    graceEndsAt: standing.graceEndsAt,
    bookingPaused: standing.bookingPaused,
    monthlyPriceRials: offer.monthlyPriceRials,
    activeBranchCount: offer.activeBranchCount,
    unitPriceRials: offer.unitPriceRials,
    extraBranchPriceRials: offer.extraBranchPriceRials,
    listPriceRials: offer.listPriceRials,
    annualPriceRials: offer.annualPriceRials,
    annualMonthsCharged: offer.annualMonthsCharged,
    founding: {
      active: standingFounding.founding,
      // Set once the first payment at the founding price is approved.
      until: standingFounding.foundingUntil,
      discountPercent: terms.foundingDiscountPercent,
      discountRials: offer.foundingDiscountRials,
      months: terms.foundingMonths,
      placesLeft: standingFounding.placesLeft,
    },
    sms,
    offer,
    trialEndsAt: subscription?.trial_ends_at || null,
    currentPeriodEndsAt: subscription?.current_period_ends_at || null,
    payment: {
      card: options.card || null,
      demo: Boolean(options.demo),
      online: options.online || "none",
      smsPack: terms.smsPackPriceRials
        ? { size: terms.smsPackSize, priceRials: terms.smsPackPriceRials }
        : null,
      pending: pendingRow
        ? {
            id: pendingRow.id,
            amountRials: Number(pendingRow.amount_rials),
            months: Number(pendingRow.months || 1),
            reference: pendingRow.reference,
            createdAt: pendingRow.created_at,
          }
        : null,
    },
    events: (events.results || []).map((item) => ({
      id: item.id,
      type: item.type,
      fromPlan: item.from_plan,
      toPlan: item.to_plan,
      amountRials: item.amount_rials,
      note: item.note,
      createdAt: item.created_at,
    })),
  };
}
export async function updateSubscription(db, session, body, options = {}) {
  if (session.role !== "owner")
    return reply(
      { error: "forbidden", message: "فقط مالک کافه می‌تواند اشتراک را مدیریت کند." },
      403,
    );
  const [currentRow, branchRow] = await db.batch([
      db
        .prepare(
          "SELECT enabled,plan,status,trial_ends_at,current_period_ends_at,updated_at FROM saas_subscriptions WHERE cafe_id=? LIMIT 1",
        )
        .bind(session.cafe_id),
      db
        .prepare("SELECT COUNT(*) AS count FROM branches WHERE cafe_id=? AND active=1")
        .bind(session.cafe_id),
    ]),
    current = currentRow.results?.[0],
    enabled = body.enabled === true;
  // The subscription is required: only the platform owner (SaaS console) can switch it off.
  if (!enabled)
    return reply(
      {
        error: "subscription_required",
        message: "اشتراک برای همه کافه‌ها لازم است و از این‌جا غیرفعال نمی‌شود.",
      },
      409,
    );
  const plan = "standard",
    now = new Date().toISOString(),
    firstActivation = enabled && !current,
    status = enabled
      ? firstActivation
        ? "trial"
        : ["trial", "active", "past_due"].includes(current?.status) && current.status !== "inactive"
          ? current.status
          : "past_due"
      : "inactive",
    trialEndsAt = firstActivation
      ? new Date(
          Date.now() + (options.terms?.trialDays || SUBSCRIPTION_TRIAL_DAYS) * DAY,
        ).toISOString()
      : current?.trial_ends_at || null,
    terms = options.terms || subscriptionTerms(),
    price = pricedSubscription(
      branchRow.results?.[0]?.count,
      terms,
      (await foundingStanding(db, session.cafe_id, terms)).founding,
    ).monthlyPriceRials,
    type = !enabled ? "disabled" : firstActivation ? "activated" : "updated",
    eventId = randomId("subevent");
  await db.batch([
    db
      .prepare(
        "INSERT INTO saas_subscriptions (cafe_id,enabled,plan,status,monthly_price_rials,trial_ends_at,current_period_ends_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(cafe_id) DO UPDATE SET enabled=excluded.enabled,plan=excluded.plan,status=excluded.status,monthly_price_rials=excluded.monthly_price_rials,trial_ends_at=excluded.trial_ends_at,updated_at=excluded.updated_at",
      )
      .bind(
        session.cafe_id,
        enabled ? 1 : 0,
        plan,
        status,
        price,
        trialEndsAt,
        current?.current_period_ends_at || null,
        now,
        now,
      ),
    db
      .prepare(
        "INSERT INTO subscription_events (id,cafe_id,type,from_plan,to_plan,amount_rials,note,created_at) VALUES (?,?,?,?,?,?,?,?)",
      )
      .bind(
        eventId,
        session.cafe_id,
        type,
        current?.plan || null,
        plan,
        0,
        enabled
          ? "تنظیمات اشتراک توسط مالک کافه تغییر کرد"
          : "ماژول اشتراک توسط مالک کافه غیرفعال شد",
        now,
      ),
  ]);
  return reply(await readSubscription(db, session.cafe_id, options));
}
export async function renewSubscriptionDemo(db, session, options = {}, body = {}) {
  if (session.role !== "owner") return reply({ error: "forbidden" }, 403);
  const [currentRow, branchRow] = await db.batch([
      db
        .prepare("SELECT enabled,plan FROM saas_subscriptions WHERE cafe_id=? LIMIT 1")
        .bind(session.cafe_id),
      db
        .prepare("SELECT COUNT(*) AS count FROM branches WHERE cafe_id=? AND active=1")
        .bind(session.cafe_id),
    ]),
    current = currentRow.results?.[0];
  if (!current?.enabled)
    return reply(
      { error: "subscription_disabled", message: "ابتدا ماژول اشتراک را فعال کنید." },
      409,
    );
  const plan = "standard",
    months = Number(body.months) === 12 ? 12 : 1,
    terms = options.terms || subscriptionTerms(),
    offer = pricedSubscription(
      branchRow.results?.[0]?.count,
      terms,
      (await foundingStanding(db, session.cafe_id, terms)).founding,
    ),
    price = offer.monthlyPriceRials,
    now = new Date().toISOString(),
    periodEnd = new Date(Date.now() + paidDays(months) * DAY).toISOString();
  await db.batch([
    db
      .prepare(
        "UPDATE saas_subscriptions SET status='active',plan=?,monthly_price_rials=?,current_period_ends_at=?,updated_at=? WHERE cafe_id=?",
      )
      .bind(plan, price, periodEnd, now, session.cafe_id),
    db
      .prepare(
        "INSERT INTO subscription_events (id,cafe_id,type,from_plan,to_plan,amount_rials,note,created_at) VALUES (?,?, 'payment_demo',?,?,?,'پرداخت آزمایشی ثبت شد',?)",
      )
      .bind(
        randomId("subevent"),
        session.cafe_id,
        current.plan || null,
        plan,
        paymentAmount(offer, months),
        now,
      ),
  ]);
  return reply(await readSubscription(db, session.cafe_id, options));
}

// A café owner reports a card-to-card transfer of one month's fee, or a year's at the annual price,
// to the platform's card. It waits for the platform owner to find it in the bank account and approve
// it in the SaaS console.
export async function submitSubscriptionTransfer(db, session, body, options) {
  if (session.role !== "owner")
    return reply(
      { error: "forbidden", message: "فقط مالک کافه می‌تواند اشتراک را پرداخت کند." },
      403,
    );
  if (!options.card)
    return reply(
      { error: "card_transfer_not_configured", message: "پرداخت کارت به کارت اشتراک فعال نیست." },
      503,
    );
  const reference = normalizeDigits(body.reference).replace(/[\s-]/g, ""),
    cardLast4 = normalizeDigits(body.cardLast4).replace(/\s/g, "");
  if (!/^[A-Za-z0-9]{4,40}$/.test(reference))
    return reply(
      { error: "invalid_reference", message: "شماره پیگیری انتقال را درست وارد کنید." },
      400,
    );
  if (cardLast4 && !/^\d{4}$/.test(cardLast4))
    return reply(
      { error: "invalid_card_last4", message: "چهار رقم آخر کارت خود را وارد کنید." },
      400,
    );
  const months = Number(body.months) === 12 ? 12 : 1,
    subscription = await readSubscription(db, session.cafe_id, options),
    amount = paymentAmount(subscription.offer, months),
    founding = subscription.founding.active ? 1 : 0;
  if (!subscription.enabled)
    return reply(
      { error: "subscription_disabled", message: "ابتدا ماژول اشتراک را فعال کنید." },
      409,
    );
  if (!subscription.monthlyPriceRials)
    return reply({ error: "nothing_to_pay", message: "شعبه فعالی برای پرداخت وجود ندارد." }, 409);
  const now = new Date().toISOString(),
    id = randomId("subpay");
  // At most one transfer per café waits for review at a time.
  const [inserted] = await db.batch([
    db
      .prepare(
        "INSERT INTO subscription_payments (id,cafe_id,amount_rials,months,founding,method,reference,card_last4,status,created_at) SELECT ?,?,?,?,?,'card',?,?,'submitted',? WHERE NOT EXISTS (SELECT 1 FROM subscription_payments WHERE cafe_id=? AND status='submitted')",
      )
      .bind(
        id,
        session.cafe_id,
        amount,
        months,
        founding,
        reference,
        cardLast4 || null,
        now,
        session.cafe_id,
      ),
    db
      .prepare(
        "INSERT INTO subscription_events (id,cafe_id,type,from_plan,to_plan,amount_rials,note,created_at) SELECT ?,?,'payment_submitted','standard','standard',?,?,? WHERE changes()=1",
      )
      .bind(
        randomId("subevent"),
        session.cafe_id,
        amount,
        `کارت به کارت ${months === 12 ? "سالانه" : "ماهانه"} · پیگیری ${reference}`,
        now,
      ),
  ]);
  if (!inserted.meta?.changes)
    return reply(
      {
        error: "payment_pending",
        message: "پرداخت قبلی شما هنوز در انتظار تأیید است.",
      },
      409,
    );
  return reply(await readSubscription(db, session.cafe_id, options));
}

/**
 * The public price list for the sales page: what a café pays and gets, with the founding places
 * still open. Prices are in rials. `showcase` is the booking link of a café shown as an example
 * (SHOWCASE_CAFE), when that café exists; `supportPhone` is SUPPORT_PHONE.
 * @param {import("./types").Env} env
 */
export async function readPricing(env) {
  const terms = subscriptionTerms(env),
    founding = await foundingStanding(env.DB, "", terms),
    showcaseKey = String(env.SHOWCASE_CAFE || "")
      .trim()
      .toLowerCase(),
    showcase = showcaseKey
      ? await env.DB.prepare(
          "SELECT COALESCE(NULLIF(link_slug,''),slug) AS link,name FROM cafes WHERE slug=? OR link_slug=? LIMIT 1",
        )
          .bind(showcaseKey, showcaseKey)
          .first()
      : null,
    foundingOpen = terms.foundingDiscountPercent > 0 && founding.placesLeft > 0;
  return replyWithHeaders(
    {
      unitPriceRials: terms.unitPriceRials,
      extraBranchPriceRials: terms.extraBranchPriceRials,
      annualMonthsCharged: terms.annualMonthsCharged,
      annualPriceRials: terms.unitPriceRials * terms.annualMonthsCharged,
      trialDays: terms.trialDays,
      smsPerBranch: terms.smsPerBranch,
      smsPack: terms.smsPackPriceRials
        ? { size: terms.smsPackSize, priceRials: terms.smsPackPriceRials }
        : null,
      founding: foundingOpen
        ? {
            discountPercent: terms.foundingDiscountPercent,
            months: terms.foundingMonths,
            cafes: terms.foundingCafes,
            placesLeft: founding.placesLeft,
            // Rounded as a café's own fee is (pricedSubscription).
            priceRials:
              terms.unitPriceRials -
              roundPrice((terms.unitPriceRials * terms.foundingDiscountPercent) / 100),
          }
        : null,
      showcase: showcase ? { url: `/${showcase.link}`, name: showcase.name } : null,
      supportPhone: String(env.SUPPORT_PHONE || "").trim() || null,
    },
    200,
    { "cache-control": "public, max-age=60" },
  );
}
