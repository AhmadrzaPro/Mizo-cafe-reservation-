// Backups: the file rebuilds the same database by itself, one is made each night, old ones go,
// and only the platform owner sees or downloads them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import worker from "../dist/server/index.js";
import { expiredBackups } from "../worker/src/backup.js";
import { bucket } from "./helpers/r2.mjs";
import { fixture } from "./helpers/worker.mjs";

const OWNER = { headers: { "oai-authenticated-user-id": "platform" } },
  EMPTIED = ["otp_challenges", "staff_sessions", "saas_sessions", "rate_limits", "table_holds"],
  // 04:30 in Tehran.
  NIGHT = Date.parse("2026-12-28T01:00:00Z");

async function platform() {
  const BACKUPS = bucket(),
    f = await fixture({ BACKUPS, SAAS_ADMIN_AUTH: "oai-header" }),
    cron = async (scheduledTime) => {
      const pending = [];
      await worker.scheduled({ scheduledTime }, f.env, { waitUntil: (p) => pending.push(p) });
      await Promise.all(pending);
    },
    sql = (key) => gunzipSync(BACKUPS.files.get(key).body).toString();
  return { f, BACKUPS, cron, sql };
}
const objects = (db) =>
  db
    .prepare(
      "SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name",
    )
    .all();

test("the night's file rebuilds the same database, without sign-ins", async () => {
  const { f, BACKUPS, cron, sql } = await platform(),
    cafe = await f.setupCafe("کافه «O'Neil»; -- آزمایش"),
    owner = await f.login(cafe);
  // More than one page of rows, awkward text, and every kind of value.
  for (let i = 0; i < 3; i++) await f.book(cafe, { mobile: `0912111000${i}` });
  f.DB.raw.prepare("UPDATE reservations SET notes=?").run("خط ۱\nخط 'دو'; DROP TABLE cafes;--");
  const visitor = f.DB.raw.prepare(
    "INSERT INTO cafe_visitors (id,branch_id,name,gender,visits,token_hash,created_at,last_seen_at) VALUES (?,?,'سارا','female',1,?,'x','x')",
  );
  for (let i = 0; i < 1203; i++) visitor.run(`v${i}`, cafe.branchId, `hash${i}`);
  f.DB.raw.prepare("DELETE FROM cafe_visitors WHERE id IN ('v3','v700')").run();
  assert.ok(owner);
  await cron(NIGHT);
  assert.deepEqual([...BACKUPS.files.keys()], ["backups/2026-12-28.sql.gz"]);

  const text = sql("backups/2026-12-28.sql.gz"),
    restored = new DatabaseSync(":memory:");
  restored.exec("PRAGMA foreign_keys=ON");
  restored.exec(text);
  assert.deepEqual(objects(restored), objects(f.DB.raw));
  let rows = 0;
  for (const { name } of objects(f.DB.raw).filter((o) => o.type === "table")) {
    const all = (db) => db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all();
    if (EMPTIED.includes(name)) assert.equal(all(restored).length, 0, name);
    else {
      assert.deepEqual(all(restored), all(f.DB.raw), name);
      rows += all(restored).length;
    }
  }
  assert.ok(rows > 1200);
  assert.match(text, new RegExp(`-- backup complete: ${rows} rows\\n$`));
  assert.deepEqual(restored.prepare("PRAGMA foreign_key_check").all(), []);

  // The restored database works: the same booking still refuses another on its table.
  assert.throws(
    () =>
      restored.exec(
        "INSERT INTO reservation_locks (id,reservation_id,table_id,lock_start) SELECT id,reservation_id,table_id,lock_start FROM reservation_locks LIMIT 1",
      ),
    /UNIQUE/,
  );
});

test("one a day after four in Tehran, tried again an hour after a failure", async (t) => {
  const { BACKUPS, cron } = await platform(),
    night = NIGHT + 10 * 86400000,
    put = BACKUPS.put;
  t.mock.method(console, "error", () => {});
  await cron(night - 3600000); // 03:30
  assert.equal(BACKUPS.files.size, 0);
  let tries = 0;
  BACKUPS.put = async () => {
    tries++;
    throw new Error("r2 down");
  };
  await cron(night);
  await cron(night + 5 * 60000);
  assert.equal(tries, 1);
  BACKUPS.put = put;
  await cron(night + 3600000);
  assert.deepEqual([...BACKUPS.files.keys()], ["backups/2027-01-07.sql.gz"]);
  const { uploaded } = BACKUPS.files.get("backups/2027-01-07.sql.gz");
  await cron(night + 2 * 3600000);
  assert.equal(BACKUPS.files.get("backups/2027-01-07.sql.gz").uploaded, uploaded);
  await cron(night + 86400000);
  assert.equal(BACKUPS.files.size, 2);
});

test("a host without a cron backs up from café requests", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2089-09-01T08:00:00Z") });
  const { f, BACKUPS } = await platform(),
    cafe = await f.setupCafe();
  await f.call(`${cafe.base}/settings`);
  assert.deepEqual([...BACKUPS.files.keys()], ["backups/2089-09-01.sql.gz"]);
});

test("thirty days are kept, and the first of each month for half a year", async () => {
  const all = [];
  for (let day = 0; day < 400; day++)
    all.push({ name: new Date(NIGHT - day * 86400000).toISOString().slice(0, 10) });
  const gone = new Set(expiredBackups(all, NIGHT, 30).map((b) => b.name)),
    kept = all.map((b) => b.name).filter((name) => !gone.has(name));
  assert.equal(kept.filter((name) => name >= "2026-11-28").length, 31);
  assert.deepEqual(
    kept.filter((name) => name < "2026-11-28"),
    ["2026-11-01", "2026-10-01", "2026-09-01", "2026-08-01", "2026-07-01"],
  );
  // The bucket itself: an old one goes with the next backup, and other files are left alone.
  const { BACKUPS, cron } = await platform();
  for (const key of ["backups/2025-01-02.sql.gz", "backups/notes.txt", "photos/a.png"])
    await BACKUPS.put(key, new Uint8Array(1));
  await cron(NIGHT);
  assert.deepEqual([...BACKUPS.files.keys()].sort(), [
    "backups/2026-12-28.sql.gz",
    "backups/notes.txt",
    "photos/a.png",
  ]);
});

test("the platform owner makes and downloads backups; nobody else does", async () => {
  const { f } = await platform(),
    cafe = await f.setupCafe(),
    owner = await f.login(cafe);
  await f.call("/api/saas/overview", OWNER);
  for (const [path, method] of [
    ["/api/saas/backups", "GET"],
    ["/api/saas/backups", "POST"],
    ["/api/saas/backups/now", "GET"],
  ])
    assert.equal((await f.call(path, { method, cookie: owner })).status, 403);
  assert.equal((await f.call("/api/saas/backups", OWNER)).data.late, true);
  const made = (await f.call("/api/saas/backups", { ...OWNER, method: "POST" })).data;
  assert.deepEqual([made.configured, made.late, made.total], [true, false, 1]);
  assert.match(made.backups[0].name, /^\d{4}-\d\d-\d\d-\d{4}$/);
  assert.ok(made.backups[0].rows > 5);
  for (const name of [made.backups[0].name, "now"]) {
    const file = await worker.fetch(
      new Request(`https://test.local/api/saas/backups/${name}`, OWNER),
      f.env,
      { waitUntil() {} },
    );
    assert.equal(file.headers.get("content-type"), "application/gzip");
    assert.match(file.headers.get("content-disposition"), /filename="cafiew-[\d-]+\.sql\.gz"/);
    assert.match(gunzipSync(Buffer.from(await file.arrayBuffer())).toString(), /backup complete/);
  }
  for (const name of ["2020-01-01", "..%2Fphotos%2Fa", "notes"])
    assert.equal((await f.call(`/api/saas/backups/${name}`, OWNER)).status, 404);
});

test("without a bucket the cron and the console say so, and the direct download works", async () => {
  const f = await fixture({ SAAS_ADMIN_AUTH: "oai-header" });
  await worker.scheduled({ scheduledTime: NIGHT }, f.env, { waitUntil() {} });
  const { data } = await f.call("/api/saas/backups", OWNER);
  assert.deepEqual([data.configured, data.late, data.backups], [false, false, []]);
  assert.equal((await f.call("/api/saas/backups", { ...OWNER, method: "POST" })).status, 503);
  assert.equal((await f.call("/api/saas/backups/now", OWNER)).status, 200);
});
