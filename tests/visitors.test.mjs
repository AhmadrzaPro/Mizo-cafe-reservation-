// Visitors of the 3D floor: their name and gender are stored once per device, a return visit is
// counted on the same row, and nothing else about them is kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/worker.mjs";

const ME = { "CF-Connecting-IP": "203.0.113.30" };

async function setup(env) {
  const f = await fixture(env),
    cafe = await f.setupCafe();
  const visit = (body, headers = ME) =>
    f.call(`${cafe.base}/visitors`, { method: "POST", headers, body });
  const rows = () => f.DB.raw.prepare("SELECT * FROM cafe_visitors").all();
  return { f, cafe, visit, rows };
}

test("a visitor's name and gender are stored, and their token counts a return visit", async () => {
  const { visit, rows } = await setup();
  const first = await visit({ name: "  سارا  ", gender: "female" });
  assert.equal(first.status, 201);
  assert.match(first.data.token, /^[0-9a-f]{64}$/);
  assert.deepEqual(
    [first.data.name, first.data.gender, first.data.returning],
    ["سارا", "female", false],
  );
  const [row] = rows();
  assert.equal(row.name, "سارا");
  assert.equal(row.gender, "female");
  assert.equal(row.visits, 1);
  assert.notEqual(row.token_hash, first.data.token, "only the token's hash is kept");
  assert.deepEqual(
    Object.keys(row).sort(),
    ["branch_id", "created_at", "gender", "id", "last_seen_at", "name", "token_hash", "visits"],
    "no phone number or IP",
  );

  const again = await visit({ name: "سارا رضایی", gender: "female", token: first.data.token });
  assert.equal(again.status, 200);
  assert.equal(again.data.returning, true);
  assert.equal(rows().length, 1, "the same row");
  assert.equal(rows()[0].visits, 2);
  assert.equal(rows()[0].name, "سارا رضایی");
});

test("an unknown token starts a new visitor; bad names and genders are refused", async () => {
  const { visit, rows } = await setup();
  const fresh = await visit({ name: "علی", gender: "male", token: "f".repeat(64) });
  assert.equal(fresh.status, 201);
  assert.notEqual(fresh.data.token, "f".repeat(64));
  for (const [body, error] of [
    [{ name: "   ", gender: "male" }, "invalid_name"],
    [{ name: "‮‏", gender: "male" }, "invalid_name"],
    [{ name: "علی", gender: "other" }, "invalid_gender"],
    [{ name: "علی" }, "invalid_gender"],
  ]) {
    const r = await visit(body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.data.error, error);
  }
  const long = await visit({ name: "ن".repeat(120), gender: "male" });
  assert.equal(long.data.name.length, 40, "names are cut to 40 characters");
  assert.equal(rows().length, 2);
});

test("visitors are rate limited per IP", async () => {
  const { visit } = await setup({ RATE_LIMIT_VISITORS_PER_IP_HOUR: "3" });
  for (let i = 0; i < 3; i++)
    assert.equal((await visit({ name: "مهمان", gender: "male" })).status, 201);
  const blocked = await visit({ name: "مهمان", gender: "male" });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.error, "rate_limited");
  assert.equal(
    (await visit({ name: "مهمان", gender: "male" }, { "CF-Connecting-IP": "203.0.113.31" })).status,
    201,
  );
});
