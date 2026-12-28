import { consumeLimit, limits } from "./rate-limit.js";
import { claimSms, subscriptionTerms } from "./subscription.js";
import { isDemo } from "./util/env.js";
/** @param {import("./types").Env} env @param {string} kind */
const smsTemplate = (env, kind) =>
  kind === "confirmation"
    ? env.KAVENEGAR_CONFIRMATION_TEMPLATE
    : kind === "review"
      ? env.KAVENEGAR_REVIEW_TEMPLATE
      : env.KAVENEGAR_REMINDER_TEMPLATE;
/** Whether messages of this kind can be sent. @param {import("./types").Env} env @param {string} kind */
export const smsReady = (env, kind) =>
  isDemo(env) || Boolean(env.KAVENEGAR_API_KEY && smsTemplate(env, kind));
export async function sendReservationSms(env, kind, mobile, trackingCode, time, branchName) {
  const template = smsTemplate(env, kind);
  if (isDemo(env)) return { mode: "demo", messageId: null };
  if (!env.KAVENEGAR_API_KEY || !template) throw new Error("sms_not_configured");
  const endpoint = `https://api.kavenegar.com/v1/${encodeURIComponent(env.KAVENEGAR_API_KEY)}/verify/lookup.json?receptor=${encodeURIComponent(mobile)}&token=${encodeURIComponent(trackingCode)}&token2=${encodeURIComponent(time)}&token3=${encodeURIComponent(branchName)}&template=${encodeURIComponent(template)}`,
    response = await fetch(endpoint, { method: "POST" });
  if (!response.ok) throw new Error(`kavenegar_${response.status}`);
  const data = await response.json().catch(() => null);
  return {
    mode: "kavenegar",
    messageId: String(data?.return?.value || data?.entries?.[0]?.messageid || "") || null,
  };
}
export function smsText(kind, reservation, branch) {
  // Without the link: this text is what staff read in the message log, and the link is the guest's.
  if (kind === "review")
    return `از آمدنتان به ${branch.name} ممنونیم. پیامک نظرسنجی با لینک امتیاز دادن.`;
  return kind === "confirmation"
    ? `رزرو ${reservation.trackingCode} در ${branch.name} برای ${reservation.date} ساعت ${reservation.time} ثبت شد.`
    : `یادآوری رزرو ${reservation.trackingCode}: ${reservation.date} ساعت ${reservation.time} در ${branch.name} منتظر شما هستیم.`;
}
export async function deliverSmsMessage(env, row) {
  // Checked before anything is counted, so an unset template costs the café no quota or credit.
  if (!smsReady(env, row.kind)) {
    await env.DB.prepare(
      "UPDATE sms_messages SET status='failed',error='sms_not_configured' WHERE id=?",
    )
      .bind(row.id)
      .run();
    return { status: "failed", provider: "kavenegar" };
  }
  // A bug or an attack must not spend the whole SMS credit: past the café's daily cap the message
  // is recorded as skipped and the reservation itself is unaffected.
  if (!(await consumeLimit(env, limits.smsPerCafe, `sms:cafe:${row.cafe_id}`))) {
    await env.DB.prepare("UPDATE sms_messages SET status='skipped',error='daily_cap' WHERE id=?")
      .bind(row.id)
      .run();
    return { status: "skipped", provider: "none" };
  }
  // The café's monthly quota, then the extra credit the platform owner added.
  if (!(await claimSms(env.DB, row.cafe_id, subscriptionTerms(env)))) {
    await env.DB.prepare(
      "UPDATE sms_messages SET status='skipped',error='monthly_quota' WHERE id=?",
    )
      .bind(row.id)
      .run();
    return { status: "skipped", provider: "none" };
  }
  try {
    const delivery = await sendReservationSms(
        env,
        row.kind,
        row.mobile,
        // A survey carries its link's token where the others carry the tracking code.
        row.kind === "review" ? row.review_token : row.tracking_code,
        row.reserved_at.slice(11, 16),
        row.branch_name,
      ),
      status = delivery.mode === "demo" ? "demo_sent" : "sent",
      sentAt = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE sms_messages SET status=?,sent_at=?,provider=?,provider_message_id=?,error='' WHERE id=?",
    )
      .bind(status, sentAt, delivery.mode, delivery.messageId, row.id)
      .run();
    return { status, provider: delivery.mode };
  } catch (error) {
    console.error("reservation_sms_failed", error);
    await env.DB.prepare("UPDATE sms_messages SET status='failed',error=? WHERE id=?")
      .bind(String(error?.message || "send_failed").slice(0, 160), row.id)
      .run();
    return { status: "failed", provider: "kavenegar" };
  }
}
