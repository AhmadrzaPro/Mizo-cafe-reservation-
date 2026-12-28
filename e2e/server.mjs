// Serves the built Worker for the browser tests: Node HTTP in front of worker.fetch, an in-memory
// D1 (SQLite) with every migration, demo mode, and a fake ZarinPal. Test-only; never deployed.
import { createServer } from "node:http";
import worker from "../dist/server/index.js";
import { bucket } from "../tests/helpers/r2.mjs";
import { database } from "../tests/helpers/worker.mjs";

const port = Number(process.env.E2E_PORT || 8790),
  DB = database(),
  env = {
    DB,
    BACKUPS: bucket(),
    DEMO_MODE: "true",
    SAAS_ADMIN_AUTH: "oai-header",
    SUBSCRIPTION_CARD_NUMBER: "6219861930664833",
    SMS_PACK_PRICE_RIALS: "5000000",
    SUPPORT_PHONE: "021-91001234",
    OPERATOR_NAME: "شرکت نمونه",
    PAYMENT_GATEWAY: "zarinpal",
    ZARINPAL_MERCHANT_ID: "00000000-0000-0000-0000-000000000000",
    ZARINPAL_SANDBOX: "true",
    // Every test creates cafés and bookings from the same address.
    RATE_LIMIT_OTP_PER_IP_HOUR: "100000",
    RATE_LIMIT_OTP_VERIFY_PER_IP_HOUR: "100000",
    RATE_LIMIT_SETUP_PER_IP_DAY: "100000",
    RATE_LIMIT_RESERVATIONS_PER_IP_HOUR: "100000",
    RATE_LIMIT_TRACKING_PER_IP_HOUR: "100000",
    RATE_LIMIT_VISITORS_PER_IP_HOUR: "100000",
  };

const smsConsoleEnv = { ...env, SAAS_OWNER_MOBILE: "09350000000" };
delete smsConsoleEnv.SAAS_ADMIN_AUTH;

// ZarinPal answers locally; the browser's trip to the bank is intercepted in the tests.
let authorities = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (!String(url).includes("zarinpal.com")) return realFetch(url, init);
  const answer = String(url).endsWith("/request.json")
    ? { data: { code: 100, authority: `A${String(++authorities).padStart(35, "0")}` }, errors: [] }
    : { data: { code: 100, ref_id: 123456789, card_pan: "6037****1234" }, errors: [] };
  return new Response(JSON.stringify(answer), { headers: { "content-type": "application/json" } });
};

// Test hooks for states that otherwise take days.
const hooks = {
  "/__e2e/trial-ended": (params) =>
    DB.raw
      .prepare(
        "UPDATE saas_subscriptions SET trial_ends_at=? WHERE cafe_id=(SELECT id FROM cafes WHERE slug=?)",
      )
      .run(
        new Date(Date.now() - Number(params.get("days")) * 86400000).toISOString(),
        params.get("cafe"),
      ),
  // Lets every table hold of a café run out, as five minutes would.
  "/__e2e/expire-holds": (params) =>
    DB.raw
      .prepare(
        "UPDATE table_holds SET expires_at='2000-01-01T00:00:00.000Z' WHERE branch_id IN (SELECT b.id FROM branches b JOIN cafes c ON c.id=b.cafe_id WHERE c.slug=?)",
      )
      .run(params.get("cafe")),
};

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  if (hooks[url.pathname]) {
    hooks[url.pathname](url.searchParams);
    res.end("ok");
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const response = await worker.fetch(
    new Request(url, {
      method: req.method,
      headers: req.headers,
      body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
    }),
    // A browser that sends x-e2e-saas: sms sees a host without sign-in headers, where the platform
    // owner signs in to the console by SMS instead.
    req.headers["x-e2e-saas"] === "sms" ? smsConsoleEnv : env,
    { waitUntil() {} },
  );
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, "127.0.0.1", () => console.log(`e2e server on ${port}`));
