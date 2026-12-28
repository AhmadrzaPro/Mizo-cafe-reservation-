import { assets, page, pageHash, saasPage } from "./site-content.js";
import { legalPage } from "./legal.js";
import { bookingLink } from "./links.js";
import { saasOwnerMobile } from "./auth/saas.js";
import { requireSaasAdmin } from "./saas-admin.js";
// Everything the pages load comes from this origin. Inline style attributes stay allowed because
// rendered markup sets positions and sizes with style="…"; scripts are limited to our own files.
export const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
const securityHeaders = {
  "content-security-policy": contentSecurityPolicy,
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "strict-transport-security": "max-age=31536000",
};
export function decodeBase64(value) {
  const binary = atob(value),
    bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
// Answers 304 when the client already holds this version.
function notModified(request, etag, headers) {
  const match = request.headers.get("if-none-match") || "";
  return match.split(",").some((value) => value.trim().replace(/^W\//, "") === etag)
    ? new Response(null, { status: 304, headers: { ...headers, etag } })
    : null;
}
/** @param {import("./types").Env} env @param {string} key the café's slug or link name */
async function cafeExists(env, key) {
  if (!env.DB) return false;
  return Boolean(
    await env.DB.prepare("SELECT 1 FROM cafes WHERE slug=? OR link_slug=? LIMIT 1")
      .bind(key, key)
      .first(),
  );
}
export async function serveStatic(request, env, url) {
  if (url.pathname === "/saas-admin") {
    // With SMS sign-in the page itself holds no data: it asks the owner to sign in first.
    if (!saasOwnerMobile(env) && !(await requireSaasAdmin(env, request)))
      return new Response("کنسول مدیریت کافیو تنظیم نشده است: SAAS_OWNER_MOBILE را تنظیم کنید.", {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
      });
    return new Response(saasPage, {
      headers: {
        ...securityHeaders,
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
      },
    });
  }
  const legal = legalPage(url.pathname, env);
  if (legal)
    return new Response(legal, {
      headers: {
        ...securityHeaders,
        "cache-control": "no-cache",
        "content-type": "text/html; charset=utf-8",
      },
    });
  // A visit survey's link, /r/<token>: the app's page reads the token itself.
  const survey = /^\/r\/[a-z0-9]{1,64}\/?$/.test(url.pathname),
    bookingPath = bookingLink(url.pathname);
  if (bookingPath && !(await cafeExists(env, bookingPath.cafe)))
    // An unknown café: the page explains it, with a status search engines and scripts understand.
    return new Response(page, {
      status: 404,
      headers: {
        ...securityHeaders,
        "cache-control": "no-cache",
        "content-type": "text/html; charset=utf-8",
      },
    });
  if (url.pathname === "/" || url.pathname === "/index.html" || survey || bookingPath) {
    // The page itself is revalidated on every load so a deploy is picked up at once.
    const etag = `"${pageHash}"`,
      headers = { ...securityHeaders, "cache-control": "no-cache" };
    return (
      notModified(request, etag, headers) ||
      new Response(page, {
        headers: { ...headers, etag, "content-type": "text/html; charset=utf-8" },
      })
    );
  }
  const asset = Object.hasOwn(assets, url.pathname) ? assets[url.pathname] : null;
  if (!asset) return new Response("Not found", { status: 404 });
  // A URL carrying the current hash never changes content; any other URL must revalidate.
  const etag = `"${asset.hash}"`,
    headers = {
      "x-content-type-options": "nosniff",
      "cache-control":
        url.searchParams.get("v") === asset.hash
          ? "public, max-age=31536000, immutable"
          : "public, max-age=0, must-revalidate",
    };
  return (
    notModified(request, etag, headers) ||
    new Response(asset.base64 ? decodeBase64(asset.base64) : asset.body, {
      headers: { ...headers, etag, "content-type": asset.type },
    })
  );
}
