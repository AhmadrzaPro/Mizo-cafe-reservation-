// Sign-in for the platform owner's SaaS console (/saas-admin): a one-time code sent by SMS to the
// mobile set in SAAS_OWNER_MOBILE, and a session cookie of its own, apart from café staff sessions.
// Changing SAAS_OWNER_MOBILE ends the sessions of the previous number.
import { sendOtp } from "./otp.js";
import { cookieValue, reply, replyWithHeaders } from "../http.js";
import { isoInstant } from "../util/dates.js";
import { isDemo } from "../util/env.js";
import { randomId, secureCode, sha256 } from "../util/ids.js";
import { normalizeDigits, normalizeMobile } from "../util/mobile.js";

const COOKIE = "mizo_saas",
  SESSION_MS = 12 * 3600000,
  SEEN_EVERY = 5 * 60000,
  clearCookie = {
    "set-cookie": `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`,
  };

/** The platform owner's mobile, or "" when SMS sign-in to the console is not set up. */
/** @param {import("../types").Env} env */
export const saasOwnerMobile = (env) => normalizeMobile(env.SAAS_OWNER_MOBILE) || "";

/** @param {import("../types").Env} env @param {any} body */
export async function requestSaasOtp(env, body) {
  const owner = saasOwnerMobile(env),
    mobile = normalizeMobile(body.mobile);
  if (!owner)
    return reply(
      { error: "saas_login_not_configured", message: "ورود به کنسول هنوز تنظیم نشده است." },
      503,
    );
  if (!mobile) return reply({ error: "invalid_mobile", message: "شماره موبایل معتبر نیست." }, 400);
  if (mobile !== owner)
    return reply({ error: "not_saas_owner", message: "این شماره مدیر پلتفرم کافیو نیست." }, 403);
  if (!isDemo(env) && (!env.KAVENEGAR_API_KEY || !env.KAVENEGAR_TEMPLATE))
    return reply(
      { error: "sms_not_configured", message: "سرویس ورود پیامکی هنوز تنظیم نشده است." },
      503,
    );
  const nowMs = Date.now(),
    now = isoInstant(nowMs),
    recent = await env.DB.prepare(
      "SELECT COUNT(*) AS count,MAX(created_at) AS last FROM otp_challenges WHERE cafe_id IS NULL AND mobile=? AND created_at>?",
    )
      .bind(mobile, isoInstant(nowMs - 3600000))
      .first();
  if (!isDemo(env) && recent?.last && nowMs - Date.parse(String(recent.last)) < 60000)
    return reply({ error: "too_soon", message: "برای ارسال دوباره کد یک دقیقه صبر کنید." }, 429);
  if (Number(recent?.count) >= 20)
    return reply(
      { error: "rate_limited", message: "تعداد درخواست‌ها زیاد است؛ بعداً تلاش کنید." },
      429,
    );
  const code = secureCode(),
    salt = crypto.randomUUID(),
    challengeId = randomId("otp"),
    codeHash = await sha256(`${salt}:${code}`);
  try {
    if (!isDemo(env)) await sendOtp(env, mobile, code);
  } catch {
    return reply({ error: "sms_unavailable", message: "ارسال پیامک انجام نشد." }, 503);
  }
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE otp_challenges SET consumed_at=? WHERE cafe_id IS NULL AND mobile=? AND consumed_at IS NULL",
    ).bind(now, mobile),
    env.DB.prepare(
      "INSERT INTO otp_challenges (id,cafe_id,mobile,salt,code_hash,expires_at,attempts,consumed_at,created_at) VALUES (?,NULL,?,?,?,?,0,NULL,?)",
    ).bind(challengeId, mobile, salt, codeHash, isoInstant(nowMs + 120000), now),
  ]);
  return reply({
    challengeId,
    expiresIn: 120,
    delivery: isDemo(env) ? "demo" : "kavenegar",
    ...(isDemo(env) ? { demoCode: code } : {}),
  });
}

/** @param {import("../types").Env} env @param {any} body */
export async function verifySaasOtp(env, body) {
  const owner = saasOwnerMobile(env),
    mobile = normalizeMobile(body.mobile),
    code = normalizeDigits(body.code).replace(/\D/g, ""),
    nowMs = Date.now(),
    now = isoInstant(nowMs);
  if (!owner || mobile !== owner)
    return reply({ error: "not_saas_owner", message: "این شماره مدیر پلتفرم کافیو نیست." }, 403);
  const challenge = await env.DB.prepare(
    "SELECT * FROM otp_challenges WHERE id=? AND cafe_id IS NULL AND mobile=?",
  )
    .bind(String(body.challengeId || ""), mobile)
    .first();
  if (!challenge || challenge.consumed_at || Date.parse(String(challenge.expires_at)) <= nowMs)
    return reply({ error: "expired_code", message: "کد منقضی یا نامعتبر است." }, 400);
  const attempt = await env.DB.prepare(
    "UPDATE otp_challenges SET attempts=attempts+1 WHERE id=? AND attempts<5 AND consumed_at IS NULL AND expires_at>?",
  )
    .bind(challenge.id, now)
    .run();
  if (!attempt.meta?.changes)
    return reply({ error: "too_many_attempts", message: "تلاش‌ها زیاد شد؛ کد تازه بگیرید." }, 429);
  if ((await sha256(`${challenge.salt}:${code}`)) !== challenge.code_hash)
    return reply({ error: "wrong_code", message: "کد واردشده صحیح نیست." }, 400);
  // Conditional consumption: two concurrent checks cannot both use one code.
  const consumed = await env.DB.prepare(
    "UPDATE otp_challenges SET consumed_at=? WHERE id=? AND consumed_at IS NULL AND expires_at>?",
  )
    .bind(now, challenge.id, now)
    .run();
  if (!consumed.meta?.changes)
    return reply({ error: "expired_code", message: "کد منقضی یا نامعتبر است." }, 400);
  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
  await env.DB.prepare(
    "INSERT INTO saas_sessions (id,mobile,token_hash,expires_at,created_at,last_seen_at) VALUES (?,?,?,?,?,?)",
  )
    .bind(randomId("saas"), mobile, await sha256(token), isoInstant(nowMs + SESSION_MS), now, now)
    .run();
  return replyWithHeaders({ authenticated: true, mobile }, 200, {
    "set-cookie": `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`,
  });
}

/**
 * The platform owner signed in to the console with the current SAAS_OWNER_MOBILE, or null.
 * @param {import("../types").Env} env @param {Request} request
 */
export async function saasSession(env, request) {
  const owner = saasOwnerMobile(env),
    token = cookieValue(request, COOKIE);
  if (!owner || !token || !env.DB) return null;
  const nowMs = Date.now(),
    now = isoInstant(nowMs),
    session = await env.DB.prepare(
      "SELECT id,mobile,last_seen_at FROM saas_sessions WHERE token_hash=? AND expires_at>? AND mobile=? LIMIT 1",
    )
      .bind(await sha256(token), now, owner)
      .first();
  if (session && nowMs - Date.parse(String(session.last_seen_at)) >= SEEN_EVERY)
    await env.DB.prepare("UPDATE saas_sessions SET last_seen_at=? WHERE id=?")
      .bind(now, session.id)
      .run();
  return session ? { id: `mobile:${session.mobile}`, email: "", sessionId: session.id } : null;
}

/** @param {import("../types").Env} env @param {Request} request */
export async function logoutSaas(env, request) {
  const session = await saasSession(env, request);
  if (session)
    await env.DB.prepare("DELETE FROM saas_sessions WHERE id=?").bind(session.sessionId).run();
  return replyWithHeaders({ authenticated: false }, 200, clearCookie);
}
