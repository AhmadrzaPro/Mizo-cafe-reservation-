// The JSON API: every /api route, its auth middleware and error handling. Documented in
// docs/openapi.yaml; tests/openapi.test.mjs fails when the two disagree.
import { Hono } from "hono";
import { requestOtp, verifyOtp } from "./auth/otp.js";
import { createBackup, downloadBackup, readBackups } from "./backup.js";
import { logoutSaas, requestSaasOtp, saasOwnerMobile, verifySaasOtp } from "./auth/saas.js";
import {
  canUseBranch,
  hasPermission,
  listSessions,
  logout,
  logoutEverywhere,
  sessionStaff,
  staffSessionPublic,
} from "./auth/session.js";
import { availability } from "./availability.js";
import { branchRow, createBranch, updateBranch } from "./branches.js";
import { updateCafeLink } from "./links.js";
import { clientIp, InvalidJsonError, readJson, reply } from "./http.js";
import { eraseCustomer, eraseGuest, findGuest } from "./guests.js";
import { adjustLoyalty, readLoyalty } from "./loyalty.js";
import { readMap, writeMap } from "./map.js";
import {
  processDueReminders,
  readNotifications,
  writeNotificationSettings,
} from "./notifications.js";
import {
  createWaitlist,
  readOperations,
  updateOperationalReservation,
  updateTableStatus,
  updateWaitlist,
} from "./operations.js";
import { paymentMode } from "./gateway.js";
import { completeGatewayPayment, payReservation, readPayments, refundPayment } from "./payments.js";
import { consumeLimit, limits, rateLimitedReply } from "./rate-limit.js";
import { createHold, releaseHold } from "./holds.js";
import { recordVisit } from "./visitors.js";
import { readReports } from "./reports.js";
import {
  cancelReservation,
  createReservation,
  expireUnpaidReservations,
  lookupReservation,
  publicReservation,
} from "./reservations.js";
import {
  addSmsCredit,
  readSaasOverview,
  requireSaasAdmin,
  reviewSubscriptionPayment,
  updateSaasAccount,
} from "./saas-admin.js";
import { InvalidBodyError, readBody, schemas } from "./schemas.js";
import { completeSubscriptionPayment, startSubscriptionPayment } from "./subscription-payments.js";
import { readMenu, writeMenu } from "./menu.js";
import { answerReview, publicReviews, readReview, readReviews, updateReview } from "./reviews.js";
import { readSchedule, readSettings, writeSchedule, writeSettings } from "./settings.js";
import { readSetup, writeSetup } from "./setup.js";
import {
  markRefundSent,
  readCafeSettlement,
  readSettlements,
  recordPayout,
  savePayoutAccount,
  voidPayout,
} from "./settlements.js";
import { listStaff, saveStaff } from "./staff.js";
import {
  onlineBookingPausedBySlug,
  readSubscription,
  renewSubscriptionDemo,
  submitSubscriptionTransfer,
  subscriptionPaymentOptions,
  readPricing,
  subscriptionTerms,
  updateSubscription,
} from "./subscription.js";
import { tehranNow, validDate, validTime } from "./util/dates.js";
import { isDemo } from "./util/env.js";
import { safeSlug } from "./util/ids.js";

/** @typedef {import("./types").Env} Env */
/** @typedef {import("./types").Staff} Staff */
/** @typedef {import("./types").Branch} Branch */
/** @typedef {{ Bindings: Env, Variables: { session: Staff, branch: Branch, admin: { id: string } } }} AppEnv */
/** @typedef {import("hono").Context<AppEnv>} Ctx */

const methodNotAllowed = () => reply({ error: "method_not_allowed" }, 405);
const authenticationRequired = () =>
  reply({ error: "authentication_required", message: "ابتدا وارد پنل شوید." }, 401);
const forbidden = (message) => reply({ error: "forbidden", message }, 403);
/** @param {Ctx} c @param {keyof typeof limits} policy @param {string} name */
const withinLimit = (c, policy, name) =>
  consumeLimit(c.env, limits[policy], `${name}:ip:${clientIp(c.req.raw, c.env)}`);
/** @param {Ctx} c */
const cafeQuery = (c) => c.req.query("cafe") || c.env.DEFAULT_CAFE_SLUG;

/** Requires a signed-in staff member and stores it as `session`. */
/** @type {import("hono").MiddlewareHandler<AppEnv>} */
const requireStaff = async (c, next) => {
  const session = await sessionStaff(c.env.DB, c.req.raw);
  if (!session) return authenticationRequired();
  c.set("session", session);
  await next();
};
/** Requires the café owner. */
const requireOwner = (message) =>
  /** @type {import("hono").MiddlewareHandler<AppEnv>} */ (
    async (c, next) => {
      const session = await sessionStaff(c.env.DB, c.req.raw);
      if (!session || session.role !== "owner") return forbidden(message);
      c.set("session", session);
      await next();
    }
  );
/**
 * Loads the active branch of the URL and requires a staff member who may use it with
 * `permission`. With `missingBranch` a branch that does not exist answers 404 before any auth.
 * @param {string | ((c: Ctx) => string)} permission
 * @param {string} message
 * @param {{ missingBranch?: boolean }} [options]
 */
const requireBranch = (permission, message, { missingBranch = false } = {}) =>
  /** @type {import("hono").MiddlewareHandler<AppEnv>} */ (
    async (c, next) => {
      const branch = await branchRow(c.env.DB, c.req.param("cafe"), c.req.param("branch"));
      if (missingBranch && !branch) return reply({ error: "branch_not_found" }, 404);
      const session = await sessionStaff(c.env.DB, c.req.raw),
        needed = typeof permission === "function" ? permission(c) : permission;
      if (!session || !branch || !canUseBranch(session, branch) || !hasPermission(session, needed))
        return forbidden(message);
      c.set("session", session);
      c.set("branch", branch);
      await next();
    }
  );
/** Branch resources that need a published branch but no staff (availability, public booking). */
/** @type {import("hono").MiddlewareHandler<AppEnv>} */
const loadBranch = async (c, next) => {
  const branch = await branchRow(c.env.DB, c.req.param("cafe"), c.req.param("branch"));
  if (!branch)
    return reply({ error: "branch_not_found", message: "ابتدا نقشه شعبه را منتشر کنید." }, 404);
  c.set("branch", branch);
  await next();
};
/** @param {Ctx} c */
const cafeBookingPaused = (c) => onlineBookingPausedBySlug(c.env.DB, c.req.param("cafe") || "");
/** @param {Ctx} c */
const branchSettings = (c) => readSettings(c.env.DB, c.req.param("cafe"), c.req.param("branch"));

/** @type {Hono<AppEnv>} */
const app = new Hono();

app.use("/api/*", async (c, next) => {
  if (!c.env.DB) return reply({ error: "database_unavailable" }, 503);
  await next();
});

// Auth
app.post("/api/auth/request", async (c) => {
  if (!(await withinLimit(c, "otpPerIp", "otp"))) return rateLimitedReply();
  return requestOtp(c.env, await readBody(c.req.raw, schemas.otpRequest));
});
app.post("/api/auth/verify", async (c) => {
  if (!(await withinLimit(c, "otpVerifyPerIp", "otp-verify"))) return rateLimitedReply();
  return verifyOtp(c.env, await readBody(c.req.raw, schemas.otpVerify));
});
app.get("/api/auth/session", async (c) => {
  const session = await sessionStaff(c.env.DB, c.req.raw);
  return reply(
    session
      ? { authenticated: true, staff: staffSessionPublic(session) }
      : { authenticated: false },
  );
});
app.post("/api/auth/logout", (c) => logout(c.env, c.req.raw));
app.get("/api/auth/sessions", requireStaff, (c) => listSessions(c.env.DB, c.get("session")));
app.post("/api/auth/logout-all", requireStaff, (c) => logoutEverywhere(c.env.DB, c.get("session")));

// Café-wide staff areas
app.get("/api/reports", requireStaff, (c) =>
  readReports(c.env.DB, c.get("session"), new URL(c.req.url)),
);
app.get("/api/payments", requireStaff, (c) =>
  readPayments(c.env.DB, c.get("session"), new URL(c.req.url), paymentMode(c.env)),
);
app.post("/api/payments/:id/refund", requireStaff, (c) =>
  refundPayment(c.env.DB, c.get("session"), c.req.param("id"), { demo: isDemo(c.env) }),
);
// The gateway returns the customer here after payment; the response redirects to the booking page.
app.get("/api/payments/:provider/callback", (c) =>
  completeGatewayPayment(c.env, c.req.param("provider"), new URL(c.req.url)),
);
app.get("/api/loyalty", requireStaff, (c) =>
  readLoyalty(c.env.DB, c.get("session"), new URL(c.req.url)),
);
app.patch("/api/loyalty/:customer", requireStaff, async (c) =>
  adjustLoyalty(c.env.DB, c.get("session"), c.req.param("customer"), await readJson(c.req.raw)),
);
const ownsCustomers = requireOwner("فقط مالک کافه می‌تواند اطلاعات مشتری را حذف کند.");
app.delete("/api/loyalty/:customer", ownsCustomers, (c) =>
  eraseCustomer(c.env.DB, c.get("session"), c.req.param("customer")),
);
// The café's deposits held by the platform, and where it wants them paid.
const ownsMoney = requireOwner("فقط مالک کافه به تسویه دسترسی دارد.");
app.get("/api/settlement", ownsMoney, (c) =>
  readCafeSettlement(c.env.DB, isDemo(c.env), c.get("session")),
);
app.put("/api/settlement", ownsMoney, async (c) =>
  savePayoutAccount(
    c.env.DB,
    isDemo(c.env),
    c.get("session"),
    await readBody(c.req.raw, schemas.payoutAccount),
  ),
);
app.get("/api/subscription", requireStaff, async (c) =>
  reply(
    await readSubscription(c.env.DB, c.get("session").cafe_id, subscriptionPaymentOptions(c.env)),
  ),
);
app.put("/api/subscription", requireStaff, async (c) =>
  updateSubscription(
    c.env.DB,
    c.get("session"),
    await readJson(c.req.raw),
    subscriptionPaymentOptions(c.env),
  ),
);
app.post("/api/subscription/renew", requireStaff, async (c) =>
  isDemo(c.env)
    ? renewSubscriptionDemo(
        c.env.DB,
        c.get("session"),
        subscriptionPaymentOptions(c.env),
        await readJson(c.req.raw).catch(() => ({})),
      )
    : reply({ error: "payment_not_configured" }, 503),
);
app.post("/api/subscription/card-transfer", requireStaff, async (c) =>
  submitSubscriptionTransfer(
    c.env.DB,
    c.get("session"),
    await readBody(c.req.raw, schemas.cardTransfer),
    subscriptionPaymentOptions(c.env),
  ),
);
// Online payment of the subscription or an SMS pack; the gateway returns the owner to the callback.
app.post("/api/subscription/pay", requireStaff, async (c) =>
  startSubscriptionPayment(
    c.env,
    c.get("session"),
    await readBody(c.req.raw, schemas.subscriptionPay),
    new URL(c.req.url).origin,
    subscriptionPaymentOptions(c.env),
  ),
);
app.get("/api/subscription/:provider/callback", (c) =>
  completeSubscriptionPayment(c.env, c.req.param("provider"), new URL(c.req.url)),
);
app.get("/api/staff", requireStaff, (c) => listStaff(c.env.DB, c.get("session")));
app.post("/api/staff", requireStaff, async (c) =>
  saveStaff(c.env.DB, c.get("session"), await readJson(c.req.raw)),
);
app.patch("/api/staff/:id", requireStaff, async (c) =>
  saveStaff(c.env.DB, c.get("session"), await readJson(c.req.raw), c.req.param("id")),
);
for (const path of [
  "/api/payments",
  "/api/payments/:id/refund",
  "/api/loyalty",
  "/api/loyalty/:customer",
  "/api/settlement",
  "/api/subscription",
  "/api/subscription/renew",
  "/api/subscription/card-transfer",
  "/api/subscription/pay",
  "/api/staff",
  "/api/staff/:id",
  "/api/auth/sessions",
  "/api/auth/logout-all",
])
  app.all(path, requireStaff, methodNotAllowed);

// SaaS console. Without a host that signs users in, the platform owner signs in by SMS.
app.post("/api/saas/auth/request", async (c) => {
  if (!(await withinLimit(c, "otpPerIp", "saas-otp"))) return rateLimitedReply();
  return requestSaasOtp(c.env, await readBody(c.req.raw, schemas.saasOtpRequest));
});
app.post("/api/saas/auth/verify", async (c) => {
  if (!(await withinLimit(c, "otpVerifyPerIp", "saas-otp-verify"))) return rateLimitedReply();
  return verifySaasOtp(c.env, await readBody(c.req.raw, schemas.saasOtpVerify));
});
app.get("/api/saas/auth/session", async (c) =>
  reply({
    authenticated: Boolean(await requireSaasAdmin(c.env, c.req.raw)),
    // "host": the host signs the owner in; "sms": a code to SAAS_OWNER_MOBILE; "none": neither.
    signIn:
      c.env.SAAS_ADMIN_AUTH === "oai-header" ? "host" : saasOwnerMobile(c.env) ? "sms" : "none",
  }),
);
app.post("/api/saas/auth/logout", (c) => logoutSaas(c.env, c.req.raw));
for (const path of ["/api/saas/auth/request", "/api/saas/auth/verify", "/api/saas/auth/logout"])
  app.all(path, methodNotAllowed);
app.all("/api/saas/auth/session", methodNotAllowed);
app.on(["GET", "PATCH"], "/api/saas/overview", async (c) => {
  if (!(await requireSaasAdmin(c.env, c.req.raw)))
    return forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست.");
  return c.req.method === "GET"
    ? reply(await readSaasOverview(c.env.DB, subscriptionTerms(c.env)))
    : updateSaasAccount(c.env.DB, await readJson(c.req.raw), subscriptionTerms(c.env));
});
app.post("/api/saas/cafes/:id/sms-credit", async (c) => {
  if (!(await requireSaasAdmin(c.env, c.req.raw)))
    return forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست.");
  return addSmsCredit(
    c.env.DB,
    c.req.param("id"),
    await readBody(c.req.raw, schemas.smsCredit),
    subscriptionTerms(c.env),
  );
});
app.post("/api/saas/payments/:id/:decision{approve|reject}", async (c) => {
  const admin = await requireSaasAdmin(c.env, c.req.raw);
  if (!admin) return forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست.");
  return reviewSubscriptionPayment(
    c.env.DB,
    admin,
    c.req.param("id"),
    c.req.param("decision") === "approve",
    subscriptionTerms(c.env),
  );
});
app.all("/api/saas/cafes/:id/sms-credit", async (c) =>
  (await requireSaasAdmin(c.env, c.req.raw))
    ? methodNotAllowed()
    : forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست."),
);
app.get("/api/saas/backups", async (c) =>
  (await requireSaasAdmin(c.env, c.req.raw))
    ? readBackups(c.env)
    : forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست."),
);
app.post("/api/saas/backups", async (c) =>
  (await requireSaasAdmin(c.env, c.req.raw))
    ? createBackup(c.env)
    : forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست."),
);
app.get("/api/saas/backups/:name", async (c) =>
  (await requireSaasAdmin(c.env, c.req.raw))
    ? downloadBackup(c.env, c.req.param("name"))
    : forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست."),
);
for (const path of ["/api/saas/backups", "/api/saas/backups/:name"])
  app.all(path, async (c) =>
    (await requireSaasAdmin(c.env, c.req.raw))
      ? methodNotAllowed()
      : forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست."),
  );
app.all("/api/saas/overview", async (c) =>
  (await requireSaasAdmin(c.env, c.req.raw))
    ? methodNotAllowed()
    : forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست."),
);

// Deposits owed to cafés, and guests who ask for their data to be deleted.
/** @type {import("hono").MiddlewareHandler<AppEnv>} */
const requirePlatformOwner = async (c, next) => {
  const admin = await requireSaasAdmin(c.env, c.req.raw);
  if (!admin) return forbidden("دسترسی مدیر SaaS برای این حساب فعال نیست.");
  c.set("admin", admin);
  await next();
};
app.get("/api/saas/settlements", requirePlatformOwner, (c) =>
  readSettlements(c.env.DB, isDemo(c.env)),
);
app.post("/api/saas/cafes/:id/payouts", requirePlatformOwner, async (c) =>
  recordPayout(
    c.env.DB,
    isDemo(c.env),
    c.get("admin"),
    c.req.param("id"),
    await readBody(c.req.raw, schemas.payout),
  ),
);
app.delete("/api/saas/payouts/:id", requirePlatformOwner, (c) =>
  voidPayout(c.env.DB, isDemo(c.env), c.req.param("id")),
);
app.post("/api/saas/refunds/:id/sent", requirePlatformOwner, (c) =>
  markRefundSent(c.env.DB, isDemo(c.env), c.req.param("id")),
);
app.post("/api/saas/guests/find", requirePlatformOwner, async (c) =>
  findGuest(c.env.DB, await readBody(c.req.raw, schemas.guest)),
);
app.post("/api/saas/guests/erase", requirePlatformOwner, async (c) =>
  eraseGuest(c.env.DB, await readBody(c.req.raw, schemas.guest)),
);
for (const path of [
  "/api/saas/settlements",
  "/api/saas/cafes/:id/payouts",
  "/api/saas/payouts/:id",
  "/api/saas/refunds/:id/sent",
  "/api/saas/guests/find",
  "/api/saas/guests/erase",
])
  app.all(path, requirePlatformOwner, methodNotAllowed);

// The public price list shown on the sales page.
app.get("/api/pricing", (c) => readPricing(c.env));
app.all("/api/pricing", methodNotAllowed);

// Café setup and branches
const readCafe = async (c) =>
  reply(await readSetup(c.env.DB, cafeQuery(c), await sessionStaff(c.env.DB, c.req.raw)));
app.get("/api/setup", readCafe);
app.post("/api/setup", async (c) => {
  if (!(await withinLimit(c, "setupPerIp", "setup"))) return rateLimitedReply();
  return writeSetup(
    c.env.DB,
    await readBody(c.req.raw, schemas.setup),
    null,
    subscriptionTerms(c.env).trialDays,
  );
});
app.patch("/api/setup", requireOwner("فقط مالک کافه به این بخش دسترسی دارد."), async (c) =>
  writeSetup(c.env.DB, await readJson(c.req.raw), c.get("session")),
);
app.all("/api/setup", methodNotAllowed);
// The café's link name, the first part of its booking links.
app.patch(
  "/api/cafe/link",
  requireOwner("فقط مالک کافه می‌تواند لینک کافه را تغییر دهد."),
  async (c) => updateCafeLink(c.env.DB, await readJson(c.req.raw), c.get("session")),
);
app.all("/api/cafe/link", methodNotAllowed);
const ownsBranches = requireOwner("فقط مالک کافه می‌تواند شعب را مدیریت کند.");
app.get("/api/branches", readCafe);
app.post("/api/branches", ownsBranches, async (c) =>
  createBranch(c.env.DB, await readJson(c.req.raw), c.get("session")),
);
app.patch("/api/branches/:slug", ownsBranches, async (c) =>
  updateBranch(c.env.DB, c.req.param("slug"), await readJson(c.req.raw), c.get("session")),
);
app.all("/api/branches", ownsBranches, methodNotAllowed);
app.all("/api/branches/:slug", ownsBranches, methodNotAllowed);

// Branch-scoped routes
const BRANCH = "/api/cafes/:cafe/branches/:branch";
app.use(`${BRANCH}/*`, async (c, next) => {
  if (!safeSlug(c.req.param("cafe")) || !safeSlug(c.req.param("branch")))
    return reply({ error: "invalid_slug" }, 400);
  await next();
});

const smsAccess = requireBranch("messages.read", "به پیامک‌های این شعبه دسترسی ندارید.");
/** @param {string} message */
const smsWrite = (message) =>
  /** @type {import("hono").MiddlewareHandler<AppEnv>} */ (
    async (c, next) =>
      hasPermission(c.get("session"), "messages.write") ? next() : forbidden(message)
  );
app.get(`${BRANCH}/notifications`, smsAccess, async (c) =>
  reply(await readNotifications(c.env, c.req.param("cafe"), c.req.param("branch"))),
);
app.put(
  `${BRANCH}/notifications`,
  smsAccess,
  smsWrite("اجازه تغییر تنظیمات پیامک را ندارید."),
  async (c) =>
    writeNotificationSettings(
      c.env,
      c.req.param("cafe"),
      c.req.param("branch"),
      await readJson(c.req.raw),
    ),
);
app.post(
  `${BRANCH}/notifications/process`,
  smsAccess,
  smsWrite("اجازه اجرای یادآوری‌ها را ندارید."),
  async (c) => {
    const result = await processDueReminders(c.env, c.get("branch").id);
    return reply({
      ...result,
      notifications: await readNotifications(c.env, c.req.param("cafe"), c.req.param("branch")),
    });
  },
);
app.all(`${BRANCH}/notifications`, smsAccess, methodNotAllowed);
app.all(`${BRANCH}/notifications/process`, smsAccess, methodNotAllowed);

const opsAccess = requireBranch("dashboard.view", "به عملیات این شعبه دسترسی ندارید.", {
  missingBranch: true,
});
/** @param {string} permission @param {string} message */
const opsWrite = (permission, message) =>
  /** @type {import("hono").MiddlewareHandler<AppEnv>} */ (
    async (c, next) => (hasPermission(c.get("session"), permission) ? next() : forbidden(message))
  );
app.get(`${BRANCH}/operations`, opsAccess, async (c) => {
  const now = tehranNow(),
    date = c.req.query("date") || now.date,
    time = c.req.query("time") || now.time;
  if (!validDate(date) || !validTime(time)) return reply({ error: "invalid_datetime" }, 400);
  await expireUnpaidReservations(c.env.DB, c.get("branch").id);
  return reply(
    await readOperations(
      c.env.DB,
      c.get("branch"),
      date,
      c.get("session"),
      time,
      await branchSettings(c),
    ),
  );
});
app.post(
  `${BRANCH}/operations/reservations`,
  opsAccess,
  opsWrite("reservations.write", "اجازه ثبت رزرو ندارید."),
  async (c) => {
    await expireUnpaidReservations(c.env.DB, c.get("branch").id);
    return createReservation(
      c.env,
      c.get("branch"),
      await readJson(c.req.raw),
      await branchSettings(c),
      true,
    );
  },
);
app.patch(
  `${BRANCH}/operations/reservations/:id`,
  opsAccess,
  opsWrite("reservations.write", "اجازه ویرایش رزرو ندارید."),
  async (c) =>
    updateOperationalReservation(
      c.env.DB,
      c.get("branch"),
      c.req.param("id"),
      await readJson(c.req.raw),
      await branchSettings(c),
    ),
);
const waitlistWrite = opsWrite("waitlist.write", "اجازه مدیریت لیست انتظار ندارید.");
app.post(`${BRANCH}/operations/waitlist`, opsAccess, waitlistWrite, async (c) =>
  createWaitlist(c.env.DB, c.get("branch"), await readJson(c.req.raw)),
);
app.patch(`${BRANCH}/operations/waitlist/:id`, opsAccess, waitlistWrite, async (c) =>
  updateWaitlist(c.env.DB, c.get("branch"), c.req.param("id"), await readJson(c.req.raw)),
);
app.patch(
  `${BRANCH}/operations/tables/:id`,
  opsAccess,
  opsWrite("tables.write", "اجازه تغییر وضعیت میزها را ندارید."),
  async (c) =>
    updateTableStatus(c.env.DB, c.get("branch"), c.req.param("id"), await readJson(c.req.raw)),
);
for (const path of [
  "/operations",
  "/operations/:section{reservations|waitlist|tables}",
  "/operations/:section{reservations|waitlist|tables}/:id",
])
  app.all(BRANCH + path, opsAccess, methodNotAllowed);

// Map, settings, schedule, availability and reservations of one branch. Writes and the
// reservation list need staff with the matching permission; the rest is public.
/** @param {string} resource */
const branchWrite = (resource) =>
  requireBranch(
    (c) => (c.req.method === "PUT" ? `${resource}.write` : "reservations.read"),
    "به این بخش دسترسی ندارید.",
  );
app.get(`${BRANCH}/map`, async (c) => {
  const map = await readMap(c.env.DB, c.req.param("cafe"), c.req.param("branch"));
  return map ? reply(map) : reply({ error: "map_not_found" }, 404);
});
app.put(`${BRANCH}/map`, branchWrite("map"), async (c) => {
  if (Number(c.req.header("content-length") || 0) > 150000)
    return reply({ error: "payload_too_large" }, 413);
  const result = await writeMap(
    c.env.DB,
    c.req.param("cafe"),
    c.req.param("branch"),
    await readJson(c.req.raw),
  );
  return result instanceof Response ? result : reply(result);
});
/**
 * Settings as the page needs them: the stored ones plus what the environment decides.
 * @param {Ctx} c @param {Record<string, unknown>} settings
 */
const settingsForPage = async (c, settings) => ({
  ...settings,
  paymentMode: paymentMode(c.env),
  onlineBookingPaused: await cafeBookingPaused(c),
});
app.get(`${BRANCH}/settings`, async (c) =>
  reply(await settingsForPage(c, await branchSettings(c))),
);
app.put(`${BRANCH}/settings`, branchWrite("settings"), async (c) =>
  reply(
    await settingsForPage(
      c,
      await writeSettings(
        c.env.DB,
        c.req.param("cafe"),
        c.req.param("branch"),
        await readJson(c.req.raw),
      ),
    ),
  ),
);
app.get(`${BRANCH}/schedule`, loadBranch, async (c) =>
  reply(await readSchedule(c.env.DB, c.get("branch"))),
);
app.put(`${BRANCH}/schedule`, branchWrite("schedule"), async (c) =>
  reply(await writeSchedule(c.env.DB, c.get("branch"), await readJson(c.req.raw))),
);
app.get(`${BRANCH}/availability`, loadBranch, async (c) => {
  const branch = c.get("branch"),
    settings = await branchSettings(c),
    date = c.req.query("date"),
    partySize = Math.max(
      1,
      Math.min(settings.maxPartySize, Number(c.req.query("party_size")) || 2),
    );
  await expireUnpaidReservations(c.env.DB, branch.id);
  if (!validDate(date)) return reply({ error: "invalid_date" }, 400);
  return reply(await availability(c.env.DB, branch, date, partySize, settings));
});
app.post(`${BRANCH}/reservations`, loadBranch, async (c) => {
  const branch = c.get("branch");
  await expireUnpaidReservations(c.env.DB, branch.id);
  if (!(await withinLimit(c, "reservationsPerIp", `reservation:${branch.cafe_id}`)))
    return rateLimitedReply();
  return createReservation(
    c.env,
    branch,
    await readBody(c.req.raw, schemas.publicReservation),
    await branchSettings(c),
  );
});
// Holding a table while the customer fills in the booking form (holds.js).
app.post(`${BRANCH}/holds`, loadBranch, async (c) => {
  if (!(await withinLimit(c, "holdsPerIp", "hold"))) return rateLimitedReply();
  // A booking whose deposit is overdue no longer keeps its table.
  await expireUnpaidReservations(c.env.DB, c.get("branch").id);
  return createHold(
    c.env,
    c.get("branch"),
    await readBody(c.req.raw, schemas.hold),
    await branchSettings(c),
    clientIp(c.req.raw, c.env),
  );
});
app.delete(`${BRANCH}/holds/:id`, loadBranch, async (c) =>
  releaseHold(
    c.env.DB,
    c.get("branch"),
    c.req.param("id"),
    (await readBody(c.req.raw, schemas.holdRelease)).token,
  ),
);
// A visitor arriving at the 3D floor: their name and gender, for their figure and greeting.
app.post(`${BRANCH}/visitors`, loadBranch, async (c) => {
  if (!(await withinLimit(c, "visitorsPerIp", "visitor"))) return rateLimitedReply();
  return recordVisit(c.env.DB, c.get("branch"), await readBody(c.req.raw, schemas.visitor));
});
app.all(`${BRANCH}/visitors`, methodNotAllowed);
// The branch's menu: what customers can pre-order with a booking, and the whole menu for staff
// who manage it (menu.js).
const menuAccess = requireBranch("menu.write", "اجازه ویرایش منو را ندارید.");
app.get(`${BRANCH}/menu`, loadBranch, async (c) =>
  reply(await readMenu(c.env.DB, c.get("branch"), await branchSettings(c))),
);
app.get(`${BRANCH}/menu/all`, menuAccess, async (c) =>
  reply(await readMenu(c.env.DB, c.get("branch"), await branchSettings(c), true)),
);
app.put(`${BRANCH}/menu`, menuAccess, async (c) => {
  if (Number(c.req.header("content-length") || 0) > 100000)
    return reply({ error: "payload_too_large" }, 413);
  return writeMenu(c.env.DB, c.get("branch"), await readJson(c.req.raw), await branchSettings(c));
});
app.all(`${BRANCH}/menu`, methodNotAllowed);
app.all(`${BRANCH}/menu/all`, methodNotAllowed);
// Ratings after a visit (reviews.js): the comments shown to customers, and every answer for staff.
const reviewsAccess = requireBranch("reviews.manage", "به نظرهای این شعبه دسترسی ندارید.");
app.get(`${BRANCH}/reviews`, loadBranch, async (c) =>
  reply(await publicReviews(c.env.DB, c.get("branch"))),
);
app.get(`${BRANCH}/reviews/all`, reviewsAccess, async (c) =>
  reply(await readReviews(c.env, c.get("branch"), (await branchSettings(c)).reviewsEnabled)),
);
app.patch(`${BRANCH}/reviews/:id`, reviewsAccess, async (c) =>
  updateReview(
    c.env.DB,
    c.get("branch"),
    c.req.param("id"),
    await readBody(c.req.raw, schemas.reviewUpdate),
  ),
);
app.all(`${BRANCH}/reviews`, methodNotAllowed);
app.all(`${BRANCH}/reviews/:id`, methodNotAllowed);
app.all(`${BRANCH}/holds`, methodNotAllowed);
app.all(`${BRANCH}/holds/:id`, methodNotAllowed);
app.get(`${BRANCH}/reservations`, branchWrite("reservations"), async (c) => {
  const branch = c.get("branch"),
    date = c.req.query("date");
  await expireUnpaidReservations(c.env.DB, branch.id);
  if (!validDate(date)) return reply({ error: "invalid_date" }, 400);
  const result = await c.env.DB.prepare(
    "SELECT r.tracking_code,r.customer_name,r.mobile,r.party_size,r.reserved_at,r.status,GROUP_CONCAT(t.name,'، ') AS table_names FROM reservations r LEFT JOIN reservation_tables rt ON rt.reservation_id=r.id LEFT JOIN cafe_tables t ON t.id=rt.table_id WHERE r.branch_id=? AND r.reserved_at>=? AND r.reserved_at<? GROUP BY r.id ORDER BY r.reserved_at",
  )
    // The whole day: "T24" sorts after every time of it, 23:59 included.
    .bind(branch.id, `${date}T00:00`, `${date}T24`)
    .all();
  return reply({ reservations: result.results || [] });
});
app.all(`${BRANCH}/:resource{map|settings|schedule|availability|reservations}`, methodNotAllowed);

// Public tracking: lookup, cancellation and demo payment by tracking code and mobile.
const CODE = "/api/reservations/:code{[A-Z0-9-]+}";
// In Hono `/*` also matches the code path itself, so this one middleware covers every action.
app.use(`${CODE}/*`, async (c, next) =>
  (await withinLimit(c, "trackingPerIp", "tracking")) ? next() : rateLimitedReply(),
);
const reservationNotFound = () =>
  reply({ error: "reservation_not_found", message: "رزروی با این مشخصات پیدا نشد." }, 404);
// The mobile travels in the body, not the URL, so it never reaches access logs or browser history.
app.post(CODE, async (c) => {
  const body = await readBody(c.req.raw, schemas.trackingAction),
    row = await lookupReservation(c.env.DB, c.req.param("code"), body.mobile);
  return row ? reply(publicReservation(row)) : reservationNotFound();
});
app.post(`${CODE}/:action{cancel|pay}`, async (c) => {
  const code = c.req.param("code"),
    body = await readBody(c.req.raw, schemas.trackingAction),
    row = await lookupReservation(c.env.DB, code, body.mobile);
  if (!row) return reservationNotFound();
  return c.req.param("action") === "pay"
    ? payReservation(c.env, row, new URL(c.req.url).origin)
    : cancelReservation(c.env.DB, row, code, body.mobile);
});
app.all(CODE, methodNotAllowed);
app.all(`${CODE}/:action{cancel|pay}`, methodNotAllowed);

// The survey after a visit: whoever has its link may see and answer it.
const REVIEW = "/api/reviews/:token{[a-z0-9]+}";
app.use(REVIEW, async (c, next) =>
  (await withinLimit(c, "trackingPerIp", "review")) ? next() : rateLimitedReply(),
);
app.get(REVIEW, (c) => readReview(c.env.DB, c.req.param("token")));
app.post(REVIEW, async (c) =>
  answerReview(c.env.DB, c.req.param("token"), await readBody(c.req.raw, schemas.review)),
);
app.all(REVIEW, methodNotAllowed);

app.notFound(() => reply({ error: "not_found" }, 404));
app.onError((error) => {
  if (error instanceof InvalidJsonError)
    return reply({ error: "invalid_json", message: "اطلاعات ارسالی معتبر نیست." }, 400);
  if (error instanceof InvalidBodyError)
    return reply(
      { error: "invalid_request", message: "اطلاعات ارسالی معتبر نیست.", fields: error.fields },
      400,
    );
  console.error("api_error", error);
  return reply({ error: "internal_error", message: "خطای داخلی رخ داد؛ دوباره تلاش کنید." }, 500);
});

export { app };
