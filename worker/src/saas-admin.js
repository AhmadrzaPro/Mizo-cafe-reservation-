import { saasSession } from "./auth/saas.js";
import { reply } from "./http.js";
import {
  paidDays,
  pricedSubscription,
  subscriptionStanding,
  subscriptionTerms,
} from "./subscription.js";
import { randomId } from "./util/ids.js";
// Who may use the SaaS console. With SAAS_ADMIN_AUTH=oai-header the host signs users in and sets
// the oai-authenticated-user-* headers itself, and the first such user owns the console. Elsewhere,
// such as plain Cloudflare Workers, a client could send those headers, so they are not trusted:
// the platform owner signs in with a code sent to SAAS_OWNER_MOBILE instead (auth/saas.js).
/** @param {import("./types").Env} env @param {Request} request */
export async function requireSaasAdmin(env, request) {
  if (!env.DB) return null;
  if (env.SAAS_ADMIN_AUTH !== "oai-header") return saasSession(env, request);
  const db = env.DB,
    id = request.headers.get("oai-authenticated-user-id");
  if (!id) return null;
  const email = request.headers.get("oai-authenticated-user-email") || "",
    existing = await db.prepare("SELECT id FROM saas_admins WHERE id=? LIMIT 1").bind(id).first();
  if (existing) {
    await db
      .prepare("UPDATE saas_admins SET email=?,last_seen_at=? WHERE id=?")
      .bind(email, new Date().toISOString(), id)
      .run();
    return { id, email };
  }
  const count = await db.prepare("SELECT COUNT(*) AS count FROM saas_admins").first();
  if (Number(count?.count || 0) > 0) return null;
  const now = new Date().toISOString();
  await db
    .prepare("INSERT INTO saas_admins (id,email,created_at,last_seen_at) VALUES (?,?,?,?)")
    .bind(id, email, now, now)
    .run();
  return { id, email };
}
/** @typedef {import("./subscription.js").SubscriptionTerms} SubscriptionTerms */
/** @param {any} db @param {SubscriptionTerms} [terms] */
export async function readSaasOverview(db, terms = subscriptionTerms()) {
  const now = Date.now(),
    since = new Date(now - 30 * 86400000).toISOString(),
    result = await db
      .prepare(
        "SELECT c.id,c.name,c.slug,(SELECT COUNT(*) FROM branches b WHERE b.cafe_id=c.id AND b.active=1) AS branch_count,COALESCE(s.enabled,0) AS enabled,COALESCE(s.status,'inactive') AS status,s.trial_ends_at,s.current_period_ends_at,s.updated_at,s.founding_until,COALESCE(s.sms_credit,0) AS sms_credit,(SELECT COUNT(*) FROM subscription_payments p WHERE p.cafe_id=c.id AND p.status='approved') AS approved_payments,(SELECT COUNT(*) FROM sms_messages m JOIN branches b ON b.id=m.branch_id WHERE b.cafe_id=c.id AND m.status IN ('sent','demo_sent') AND m.sent_at>=?) AS sms_used,c.created_at FROM cafes c LEFT JOIN saas_subscriptions s ON s.cafe_id=c.id ORDER BY c.created_at DESC",
      )
      .bind(since)
      .all(),
    rows = result.results || [],
    taken = rows.filter((row) => row.founding_until).length,
    placesLeft = Math.max(0, terms.foundingCafes - taken),
    cafes = rows.map((row) => {
      // The same rule as foundingStanding, from the rows already read.
      const founding = row.founding_until
          ? Date.parse(row.founding_until) > now
          : terms.foundingDiscountPercent > 0 && !Number(row.approved_payments) && placesLeft > 0,
        offer = pricedSubscription(row.branch_count, terms, founding),
        standing = subscriptionStanding(row);
      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        branchCount: offer.activeBranchCount,
        enabled: Boolean(row.enabled),
        plan: "standard",
        status: standing.status,
        bookingPaused: standing.bookingPaused,
        graceEndsAt: standing.graceEndsAt,
        unitPriceRials: offer.unitPriceRials,
        listPriceRials: offer.listPriceRials,
        monthlyPriceRials: offer.monthlyPriceRials,
        founding,
        foundingUntil: row.founding_until || null,
        sms: {
          quota: terms.smsPerBranch * Math.max(1, offer.activeBranchCount),
          used: Number(row.sms_used || 0),
          credit: Number(row.sms_credit || 0),
        },
        trialEndsAt: row.trial_ends_at,
        currentPeriodEndsAt: row.current_period_ends_at,
        createdAt: row.created_at,
      };
    });
  // A bank reference that appears on more than one transfer is flagged for a closer look.
  const pending = await db
    .prepare(
      "SELECT p.id,p.cafe_id,p.amount_rials,p.months,p.founding,p.reference,p.card_last4,p.created_at,c.name AS cafe_name,(SELECT COUNT(*) FROM subscription_payments d WHERE d.reference=p.reference AND d.id!=p.id) AS duplicates FROM subscription_payments p JOIN cafes c ON c.id=p.cafe_id WHERE p.status='submitted' ORDER BY p.created_at",
    )
    .all();
  return {
    unitPriceRials: terms.unitPriceRials,
    terms: {
      unitPriceRials: terms.unitPriceRials,
      extraBranchPriceRials: terms.extraBranchPriceRials,
      foundingCafes: terms.foundingCafes,
      foundingDiscountPercent: terms.foundingDiscountPercent,
      foundingMonths: terms.foundingMonths,
      foundingPlacesLeft: placesLeft,
      annualMonthsCharged: terms.annualMonthsCharged,
      smsPerBranch: terms.smsPerBranch,
    },
    pendingPayments: (pending.results || []).map((row) => ({
      id: row.id,
      cafeId: row.cafe_id,
      cafeName: row.cafe_name,
      amountRials: Number(row.amount_rials),
      months: Number(row.months),
      founding: Boolean(row.founding),
      reference: row.reference,
      cardLast4: row.card_last4 || "",
      createdAt: row.created_at,
      duplicateReference: Number(row.duplicates) > 0,
    })),
    stats: {
      cafes: cafes.length,
      enabled: cafes.filter((item) => item.enabled).length,
      trials: cafes.filter((item) => item.status === "trial").length,
      active: cafes.filter((item) => item.status === "active").length,
      pastDue: cafes.filter((item) => item.status === "past_due").length,
      paused: cafes.filter((item) => item.bookingPaused).length,
      founding: taken,
      mrrRials: cafes
        .filter((item) => item.status === "active" && item.enabled)
        .reduce((sum, item) => sum + item.monthlyPriceRials, 0),
    },
    cafes,
  };
}
/** @param {any} db @param {any} body @param {SubscriptionTerms} [terms] */
export async function updateSaasAccount(db, body, terms = subscriptionTerms()) {
  const cafeId = String(body.cafeId || ""),
    [cafeRow, currentRow, branchRow] = await db.batch([
      db.prepare("SELECT id FROM cafes WHERE id=? LIMIT 1").bind(cafeId),
      db
        .prepare("SELECT enabled,plan,status FROM saas_subscriptions WHERE cafe_id=? LIMIT 1")
        .bind(cafeId),
      db
        .prepare("SELECT COUNT(*) AS count FROM branches WHERE cafe_id=? AND active=1")
        .bind(cafeId),
    ]),
    cafe = cafeRow.results?.[0],
    current = currentRow.results?.[0];
  if (!cafe) return reply({ error: "cafe_not_found" }, 404);
  const plan = "standard",
    enabled = body.enabled !== false,
    status =
      enabled && ["trial", "active", "past_due"].includes(body.status) ? body.status : "inactive",
    price = pricedSubscription(branchRow.results?.[0]?.count, terms).monthlyPriceRials,
    now = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        "INSERT INTO saas_subscriptions (cafe_id,enabled,plan,status,monthly_price_rials,trial_ends_at,current_period_ends_at,created_at,updated_at) VALUES (?,?,?,?,?,NULL,NULL,?,?) ON CONFLICT(cafe_id) DO UPDATE SET enabled=excluded.enabled,plan=excluded.plan,status=excluded.status,monthly_price_rials=excluded.monthly_price_rials,updated_at=excluded.updated_at",
      )
      .bind(cafeId, enabled ? 1 : 0, plan, status, price, now, now),
    db
      .prepare(
        "INSERT INTO subscription_events (id,cafe_id,type,from_plan,to_plan,amount_rials,note,created_at) VALUES (?,?, 'saas_admin_update',?,?,?,?,?)",
      )
      .bind(
        randomId("subevent"),
        cafeId,
        current?.plan || null,
        plan,
        0,
        "ویرایش از پنل مرکزی SaaS",
        now,
      ),
  ]);
  return reply(await readSaasOverview(db, terms));
}

// Extra booking messages for a café beyond its monthly quota, sold by the platform owner (for
// example as a pack paid card to card) and added here. Spent one per message once the quota is used.
/** @param {any} db @param {string} cafeId @param {any} body @param {SubscriptionTerms} [terms] */
export async function addSmsCredit(db, cafeId, body, terms = subscriptionTerms()) {
  const amount = Number(body.add);
  if (!Number.isInteger(amount) || amount < -100000 || amount > 100000 || amount === 0)
    return reply(
      { error: "invalid_amount", message: "تعداد پیامک را به صورت عدد صحیح وارد کنید." },
      400,
    );
  const cafe = await db.prepare("SELECT id FROM cafes WHERE id=? LIMIT 1").bind(cafeId).first();
  if (!cafe) return reply({ error: "cafe_not_found" }, 404);
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        "INSERT INTO saas_subscriptions (cafe_id,enabled,plan,status,monthly_price_rials,sms_credit,created_at,updated_at) VALUES (?,0,'standard','inactive',0,MAX(0,?),?,?) ON CONFLICT(cafe_id) DO UPDATE SET sms_credit=MAX(0,sms_credit+?),updated_at=excluded.updated_at",
      )
      .bind(cafeId, amount, now, now, amount),
    db
      .prepare(
        "INSERT INTO subscription_events (id,cafe_id,type,from_plan,to_plan,amount_rials,note,created_at) VALUES (?,?,'sms_credit','standard','standard',0,?,?)",
      )
      .bind(
        randomId("subevent"),
        cafeId,
        `${amount > 0 ? "افزودن" : "کسر"} ${Math.abs(amount)} پیامک توسط میزو`,
        now,
      ),
  ]);
  return reply(await readSaasOverview(db, terms));
}

// The platform owner's decision on a café's card-to-card subscription payment. Approving extends
// the paid period (30 days a month, 365 for a year) from today, or from the current period's end if
// later. A café's first approved payment at the founding price starts its founding period.
/** @param {any} db @param {{ id: string }} admin @param {string} paymentId @param {boolean} approve */
export async function reviewSubscriptionPayment(
  db,
  admin,
  paymentId,
  approve,
  terms = subscriptionTerms(),
) {
  const payment = await db
    .prepare(
      "SELECT p.*,s.current_period_ends_at FROM subscription_payments p LEFT JOIN saas_subscriptions s ON s.cafe_id=p.cafe_id WHERE p.id=? LIMIT 1",
    )
    .bind(paymentId)
    .first();
  if (!payment) return reply({ error: "payment_not_found" }, 404);
  const alreadyReviewed = () =>
    reply({ error: "already_reviewed", message: "این پرداخت قبلاً بررسی شده است." }, 409);
  if (payment.status !== "submitted") return alreadyReviewed();
  const now = new Date(),
    nowIso = now.toISOString(),
    review = db
      .prepare(
        "UPDATE subscription_payments SET status=?,reviewed_at=?,reviewed_by=? WHERE id=? AND status='submitted'",
      )
      .bind(approve ? "approved" : "rejected", nowIso, admin.id, payment.id);
  if (!approve) {
    const [result] = await db.batch([
      review,
      db
        .prepare(
          "INSERT INTO subscription_events (id,cafe_id,type,from_plan,to_plan,amount_rials,note,created_at) SELECT ?,?,'payment_rejected','standard','standard',?,?,? WHERE changes()=1",
        )
        .bind(
          randomId("subevent"),
          payment.cafe_id,
          Number(payment.amount_rials),
          `واریز با پیگیری ${payment.reference} تأیید نشد`,
          nowIso,
        ),
    ]);
    if (!result.meta?.changes) return alreadyReviewed();
    return reply(await readSaasOverview(db, terms));
  }
  const currentEnd = Date.parse(payment.current_period_ends_at || ""),
    start = Number.isFinite(currentEnd) && currentEnd > now.getTime() ? currentEnd : now.getTime(),
    periodEnd = new Date(start + paidDays(Number(payment.months || 1)) * 86400000).toISOString(),
    foundingEnd = new Date(now);
  foundingEnd.setUTCMonth(foundingEnd.getUTCMonth() + terms.foundingMonths);
  const [result] = await db.batch([
    review,
    db
      .prepare(
        // An upsert, so a café without a subscription record still gets the period it paid for.
        "INSERT INTO saas_subscriptions (cafe_id,enabled,plan,status,monthly_price_rials,trial_ends_at,current_period_ends_at,created_at,updated_at) SELECT ?,1,'standard','active',?,NULL,?,?,? WHERE changes()=1 ON CONFLICT(cafe_id) DO UPDATE SET enabled=1,status='active',current_period_ends_at=excluded.current_period_ends_at,updated_at=excluded.updated_at",
      )
      .bind(payment.cafe_id, Number(payment.amount_rials), periodEnd, nowIso, nowIso),
    db
      .prepare(
        "UPDATE saas_subscriptions SET founding_until=? WHERE cafe_id=? AND founding_until IS NULL AND ?=1 AND changes()=1",
      )
      .bind(foundingEnd.toISOString(), payment.cafe_id, Number(payment.founding || 0)),
    db
      .prepare(
        "INSERT INTO subscription_events (id,cafe_id,type,from_plan,to_plan,amount_rials,note,created_at) SELECT ?,?,'payment_card','standard','standard',?,?,? WHERE (SELECT status FROM subscription_payments WHERE id=?)='approved' AND (SELECT reviewed_at FROM subscription_payments WHERE id=?)=?",
      )
      .bind(
        randomId("subevent"),
        payment.cafe_id,
        Number(payment.amount_rials),
        `کارت به کارت ${Number(payment.months) === 12 ? "سالانه" : "ماهانه"} · پیگیری ${payment.reference}`,
        nowIso,
        payment.id,
        payment.id,
        nowIso,
      ),
  ]);
  if (!result.meta?.changes) return alreadyReviewed();
  return reply(await readSaasOverview(db, terms));
}
