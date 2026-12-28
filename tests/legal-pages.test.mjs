// The terms and privacy pages: served under the page policy, with the operator's details.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../dist/server/index.js";
import { fixture } from "./helpers/worker.mjs";

const get = async (path, env = {}) => {
  const response = await worker.fetch(new Request("https://test.local" + path), env, {
    waitUntil() {},
  });
  return { response, html: await response.text() };
};

test("both pages are served and load only the platform's own files", async () => {
  for (const [path, title] of [
    ["/terms", "قوانین استفاده"],
    ["/privacy/", "حریم خصوصی"],
  ]) {
    const { response, html } = await get(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-security-policy"), /default-src 'self'/);
    assert.ok(html.includes(`<h1>${title}</h1>`));
    assert.doesNotMatch(html, /<script|<!--operator-->/);
    for (const [, ref] of html.matchAll(/href="(\/[^"]*\.(?:css|woff2)[^"]*)"/g))
      assert.equal((await get(ref)).response.status, 200, ref);
  }
});

test("the operator's details are shown where set, as text", async () => {
  const { html } = await get("/privacy", {
    OPERATOR_NAME: 'شرکت <b>"نمونه"</b> $&',
    SUPPORT_PHONE: "۰۲۱-91001234",
    SUPPORT_EMAIL: "help@example.com",
  });
  assert.ok(html.includes("شرکت &lt;b&gt;&quot;نمونه&quot;&lt;/b&gt; $&amp;"));
  assert.ok(html.includes('href="tel:02191001234"'));
  assert.ok(html.includes('href="mailto:help@example.com"'));
  assert.doesNotMatch(html, /نشانی: /);
  assert.match((await get("/terms")).html, /با کافه‌ای که در آن رزرو کرده‌اید تماس بگیرید/);
});

test("a café cannot take the pages' addresses as its link name", async () => {
  const f = await fixture(),
    cookie = await f.login(await f.setupCafe());
  for (const link of ["terms", "privacy"]) {
    const r = await f.call("/api/cafe/link", { method: "PATCH", cookie, body: { link } });
    assert.equal(r.data.error, "invalid_link", JSON.stringify(r));
  }
});
