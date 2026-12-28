// Paying the subscription, or buying an SMS pack, online through the payment gateway (ZarinPal).
// The café owner starts a payment and is sent to the bank; the gateway sends them back to the
// callback, which verifies the payment once and applies it at once, with no review by the platform
// owner. Without a gateway, demo mode settles the payment on the spot.
import { paymentGateway } from "./gateway.js";
import { reply } from "./http.js";
import {
  paymentAmount,
  readSubscription,
  settledPaymentStatements,
  subscriptionTerms,
} from "./subscription.js";
import { isDemo } from "./util/env.js";
import { randomId } from "./util/ids.js";

// Recorded on an attempt whose verification never got an answer, so returning verifies again.
const VERIFY_UNKNOWN = "verify_unreachable";
// SMS packs bought in one payment, at most.
const MAX_PACKS = 10;

/**
 * Starts an online payment: `{ kind: "subscription", months: 1 | 12 }` or `{ kind: "sms", packs }`.
 * Answers `{ redirectUrl }` for the gateway, or, in demo mode, the subscription already paid.
 * @param {import("./types").Env} env @param {any} session @param {any} body @param {string} origin
 * @param {import("./subscription.js").SubscriptionOptions} options
 */
export async function startSubscriptionPayment(env, session, body, origin, options) {
  if (session.role !== "owner")
    return reply(
      { error: "forbidden", message: "فقط مالک کافه می‌تواند اشتراک را پرداخت کند." },
      403,
    );
  const db = env.DB,
    gateway = paymentGateway(env),
    terms = options.terms || subscriptionTerms(env);
  if (!gateway && !isDemo(env))
    return reply(
      { error: "online_payment_not_configured", message: "پرداخت آنلاین فعال نیست." },
      503,
    );
  const kind = body.kind === "sms" ? "sms" : "subscription",
    months = Number(body.months) === 12 ? 12 : 1,
    packs = Number(body.packs) || 1,
    subscription = await readSubscription(db, session.cafe_id, options);
  let amount, smsCount, description;
  if (kind === "sms") {
    if (!terms.smsPackPriceRials)
      return reply({ error: "sms_packs_unavailable", message: "خرید بسته پیامک فعال نیست." }, 409);
    if (!Number.isInteger(packs) || packs < 1 || packs > MAX_PACKS)
      return reply({ error: "invalid_packs", message: "تعداد بسته را درست انتخاب کنید." }, 400);
    amount = packs * terms.smsPackPriceRials;
    smsCount = packs * terms.smsPackSize;
    description = `بسته ${smsCount} پیامکی کافیو`;
  } else {
    if (!subscription.enabled)
      return reply(
        { error: "subscription_disabled", message: "اشتراک این کافه توسط کافیو رایگان شده است." },
        409,
      );
    // A card-to-card transfer waiting for review would pay the same period twice.
    if (subscription.payment.pending)
      return reply(
        { error: "payment_pending", message: "پرداخت قبلی شما هنوز در انتظار تأیید است." },
        409,
      );
    amount = paymentAmount(subscription.offer, months);
    smsCount = 0;
    description = `اشتراک ${months === 12 ? "سالانه" : "ماهانه"} کافیو`;
    if (!amount)
      return reply({ error: "nothing_to_pay", message: "شعبه فعالی برای پرداخت وجود ندارد." }, 409);
  }
  const id = randomId("subpay"),
    nowIso = new Date().toISOString(),
    founding = kind === "subscription" && subscription.founding.active ? 1 : 0,
    insert = (method, status, authority, reviewedAt) =>
      db
        .prepare(
          "INSERT INTO subscription_payments (id,cafe_id,amount_rials,months,founding,kind,sms_count,method,reference,authority,status,created_at,reviewed_at,reviewed_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        )
        .bind(
          id,
          session.cafe_id,
          amount,
          kind === "sms" ? 0 : months,
          founding,
          kind,
          smsCount,
          method,
          // Replaced by the bank's reference once verified; a simulated payment has none.
          method === "demo" ? "آزمایشی" : authority,
          authority,
          status,
          nowIso,
          reviewedAt,
          reviewedAt ? method : null,
        );
  if (!gateway) {
    const current = await db
      .prepare("SELECT current_period_ends_at FROM saas_subscriptions WHERE cafe_id=?")
      .bind(session.cafe_id)
      .first();
    await db.batch([
      insert("demo", "approved", `demo-${id}`, nowIso),
      ...settledPaymentStatements(
        db,
        {
          id,
          cafe_id: session.cafe_id,
          amount_rials: amount,
          months,
          founding,
          kind,
          sms_count: smsCount,
          method: "demo",
          current_period_ends_at: current?.current_period_ends_at,
        },
        nowIso,
        terms,
        `پرداخت آزمایشی · ${description}`,
      ),
    ]);
    return reply({ ...(await readSubscription(db, session.cafe_id, options)), paid: true });
  }
  let started;
  try {
    started = await gateway.request({
      amountRials: amount,
      callbackUrl: `${origin}/api/subscription/${gateway.name}/callback`,
      description,
      mobile: session.mobile,
    });
  } catch (error) {
    console.error("subscription_payment_request_failed", error);
    return reply(
      {
        error: "gateway_unavailable",
        message: "اتصال به درگاه پرداخت برقرار نشد؛ دوباره تلاش کنید.",
      },
      502,
    );
  }
  await insert(gateway.name, "started", started.authority, null).run();
  return reply({ redirectUrl: started.url });
}

/**
 * Where the gateway sends the owner back. Verifies the payment once, applies it, and redirects to
 * the café's page with ?subscription=success|pending|failed, where the owner's panel shows it.
 * @param {import("./types").Env} env @param {string} provider @param {URL} url
 */
export async function completeSubscriptionPayment(env, provider, url) {
  const gateway = paymentGateway(env),
    db = env.DB,
    authority = String(url.searchParams.get("Authority") || "").slice(0, 100);
  /** @param {string} result @param {string} [slug] */
  const back = (result, slug) =>
    new Response(null, {
      status: 303,
      headers: {
        location: `/?${new URLSearchParams({ ...(slug ? { cafe: slug } : {}), subscription: result })}`,
        "cache-control": "no-store",
      },
    });
  if (!gateway || gateway.name !== provider || !authority) return back("failed");
  const payment = await db
    .prepare(
      "SELECT p.*,c.slug AS cafe_slug,s.current_period_ends_at FROM subscription_payments p JOIN cafes c ON c.id=p.cafe_id LEFT JOIN saas_subscriptions s ON s.cafe_id=p.cafe_id WHERE p.method=? AND p.authority=? LIMIT 1",
    )
    .bind(provider, authority)
    .first();
  if (!payment) return back("failed");
  const slug = String(payment.cafe_slug);
  if (payment.status === "approved") return back("success", slug);
  const nowIso = new Date().toISOString();
  // Claiming the payment first means a repeated or concurrent callback cannot verify it twice.
  const claimed = await db
    .prepare("UPDATE subscription_payments SET status='verifying' WHERE id=? AND status='started'")
    .bind(payment.id)
    .run();
  if (!claimed.meta?.changes)
    return back(payment.status === "verifying" ? "pending" : "failed", slug);
  const fail = async (error) => {
    await db
      .prepare("UPDATE subscription_payments SET status='failed',error=? WHERE id=?")
      .bind(error, payment.id)
      .run();
    return back("failed", slug);
  };
  // After a verification whose outcome was lost, the money may already be settled: verify again.
  if (url.searchParams.get("Status") !== "OK" && payment.error !== VERIFY_UNKNOWN)
    return fail("cancelled_at_gateway");
  let verified;
  try {
    verified = await gateway.verify({ amountRials: Number(payment.amount_rials), authority });
  } catch (error) {
    console.error("subscription_payment_verify_failed", error);
    await db
      .prepare(
        "UPDATE subscription_payments SET status='started',error=? WHERE id=? AND status='verifying'",
      )
      .bind(VERIFY_UNKNOWN, payment.id)
      .run();
    return back("pending", slug);
  }
  if (!verified.ok) return fail(`verify_${verified.code}`);
  const what =
    payment.kind === "sms"
      ? `بسته ${payment.sms_count} پیامکی`
      : `اشتراک ${Number(payment.months) === 12 ? "سالانه" : "ماهانه"}`;
  await db.batch([
    db
      .prepare(
        "UPDATE subscription_payments SET status='approved',reviewed_at=?,reviewed_by=?,reference=?,card_last4=?,error='' WHERE id=? AND status='verifying'",
      )
      .bind(
        nowIso,
        provider,
        verified.reference,
        verified.cardPan ? verified.cardPan.slice(-4) : null,
        payment.id,
      ),
    ...settledPaymentStatements(
      db,
      payment,
      nowIso,
      subscriptionTerms(env),
      `پرداخت آنلاین ${what} · پیگیری ${verified.reference}`,
    ),
  ]);
  return back("success", slug);
}
