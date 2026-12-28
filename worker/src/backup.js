// Backups of the whole database: one gzipped SQL file a day in an R2 bucket (binding BACKUPS), and
// one on demand from the SaaS console. The file rebuilds the database by itself: tables, rows,
// then indexes and triggers. docs/backups.md says how to restore it.
import { reply } from "./http.js";

/** @typedef {import("./types").Env} Env */

const PREFIX = "backups/",
  PAGE = 500,
  DAY = 86400000,
  RETRY_AFTER = 3600000,
  TEHRAN_OFFSET = 210 * 60000,
  // Early morning in Tehran, when cafés are closed.
  DAILY_AFTER_HOUR = 4,
  MONTHLY_FOR_DAYS = 190,
  /**
   * Restored empty: sign-ins and codes (everyone signs in again, and a leaked file opens no
   * session), and rows that live for minutes.
   */
  WITHOUT_ROWS = new Set([
    "otp_challenges",
    "staff_sessions",
    "saas_sessions",
    "rate_limits",
    "table_holds",
  ]);
/** A backup's name: its Tehran date, and the time too when made by hand. */
const NAME = /^\d{4}-\d{2}-\d{2}(?:-\d{4})?$/;

const quoted = (/** @type {string} */ name) => `"${name.replaceAll('"', '""')}"`;
/** @param {unknown} value */
function literal(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return String(value);
  // SQL text ends at a NUL character, so none can be written.
  return `'${String(value).replaceAll("\0", "").replaceAll("'", "''")}'`;
}

/**
 * Tables ordered so that each comes after the ones its foreign keys point at.
 * @param {{ name: string, sql: string }[]} tables
 */
function parentsFirst(tables) {
  const byName = new Map(tables.map((table) => [table.name, table])),
    ordered = /** @type {Set<{ name: string, sql: string }>} */ (new Set()),
    visiting = new Set();
  const visit = (/** @type {{ name: string, sql: string }} */ table) => {
    if (ordered.has(table) || visiting.has(table)) return;
    visiting.add(table);
    for (const [, parent] of table.sql.matchAll(/REFERENCES\s+["'`[]?(\w+)/gi)) {
      const found = byName.get(parent);
      if (found) visit(found);
    }
    ordered.add(table);
  };
  tables.forEach(visit);
  return [...ordered];
}

/**
 * The database as SQL, piece by piece, so a large one is never in memory whole. Rows added after
 * it starts are left out in every table alike, so none is written without its parent.
 * @param {D1Database} db @param {{ rows: number }} [count] receives the number of rows written
 */
export async function* databaseSql(db, count = { rows: 0 }) {
  const { results } = await db
      .prepare(
        "SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY rowid",
      )
      .all(),
    objects = /** @type {{ type: string, name: string, sql: string }[]} */ (
      /** @type {unknown} */ (results)
    ),
    tables = parentsFirst(objects.filter((object) => object.type === "table")),
    filled = tables.filter((table) => !WITHOUT_ROWS.has(table.name)),
    last = await db.batch(
      filled.map((table) => db.prepare(`SELECT MAX(rowid) AS last FROM ${quoted(table.name)}`)),
    );
  yield "PRAGMA defer_foreign_keys=TRUE;\n";
  for (const table of tables) yield `${table.sql};\n`;
  for (const [i, table] of filled.entries()) {
    const end = Number(/** @type {any} */ (last[i].results?.[0])?.last || 0);
    let after = 0;
    while (after < end) {
      const page = /** @type {Record<string, unknown>[]} */ (
        (
          await db
            .prepare(
              `SELECT rowid AS backup_rowid,* FROM ${quoted(table.name)} WHERE rowid>? AND rowid<=? ORDER BY rowid LIMIT ${PAGE}`,
            )
            .bind(after, end)
            .all()
        ).results || []
      );
      if (!page.length) break;
      let sql = "";
      for (const { backup_rowid: rowid, ...row } of page) {
        after = Number(rowid);
        sql += `INSERT INTO ${quoted(table.name)} (${Object.keys(row).map(quoted).join(",")}) VALUES (${Object.values(row).map(literal).join(",")});\n`;
      }
      count.rows += page.length;
      yield sql;
    }
  }
  for (const object of objects) if (object.type !== "table") yield `${object.sql};\n`;
  // A file without this line was cut short.
  yield `-- backup complete: ${count.rows} rows\n`;
}

/** The gzipped dump as a stream. @param {D1Database} db @param {{ rows: number }} [count] */
function gzippedSql(db, count) {
  const pieces = databaseSql(db, count),
    text = new ReadableStream({
      async pull(controller) {
        const { done, value } = await pieces.next();
        if (done) controller.close();
        else controller.enqueue(new TextEncoder().encode(value));
      },
    });
  return text.pipeThrough(new CompressionStream("gzip"));
}

/** Tehran's wall clock at an instant: `2026-12-28` and `0430`. @param {number} now */
function tehranClock(now) {
  const local = new Date(now + TEHRAN_OFFSET).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16).replace(":", "") };
}

/** @param {R2Bucket} bucket every backup, newest first */
async function listBackups(bucket) {
  const backups = [];
  let cursor = /** @type {string | undefined} */ (undefined);
  do {
    const page = /** @type {R2Objects} */ (
      await bucket.list({ prefix: PREFIX, cursor, include: ["customMetadata"] })
    );
    for (const object of page.objects) {
      const name = object.key.slice(PREFIX.length).replace(/\.sql\.gz$/, "");
      if (NAME.test(name))
        backups.push({
          name,
          key: object.key,
          size: object.size,
          rows: Number(object.customMetadata?.rows || 0),
          createdAt: new Date(object.uploaded).toISOString(),
        });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * The backups no longer kept: older than `keepDays`, except the first of each month, kept for half
 * a year. @template {{ name: string }} T @param {T[]} backups @param {number} now @param {number} keepDays
 */
export function expiredBackups(backups, now, keepDays) {
  const firstOfMonth = new Map();
  for (const { name } of backups) {
    const month = name.slice(0, 7);
    if (!firstOfMonth.has(month) || name < firstOfMonth.get(month)) firstOfMonth.set(month, name);
  }
  const since = (/** @type {number} */ days) => tehranClock(now - days * DAY).date;
  return backups.filter(({ name }) => {
    const date = name.slice(0, 10),
      monthly = firstOfMonth.get(name.slice(0, 7)) === name;
    return date < since(monthly ? Math.max(keepDays, MONTHLY_FOR_DAYS) : keepDays);
  });
}

/** @param {Env} env */
const keepDays = (env) => {
  const days = Number(env.BACKUP_KEEP_DAYS);
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : 30;
};

/**
 * Writes one backup, then removes the expired ones: never before a new one is safely stored.
 * @param {Env & { BACKUPS: R2Bucket }} env @param {string} name @param {number} now
 */
async function writeBackup(env, name, now) {
  const count = { rows: 0 },
    // R2 wants the length up front, so the compressed file is gathered first.
    body = await new Response(gzippedSql(env.DB, count)).arrayBuffer();
  await env.BACKUPS.put(`${PREFIX}${name}.sql.gz`, body, {
    httpMetadata: { contentType: "application/gzip" },
    customMetadata: { rows: String(count.rows) },
  });
  const expired = expiredBackups(await listBackups(env.BACKUPS), now, keepDays(env));
  if (expired.length) await env.BACKUPS.delete(expired.map((backup) => backup.key));
}

/** When the day's backup last failed here, so it is not tried again at every run of the cron. */
let lastFailure = -Infinity;
/**
 * The day's backup: once after four in the morning in Tehran, from the cron or a café request.
 * @param {Env} env @param {number} [now]
 */
export async function dailyBackup(env, now = Date.now()) {
  if (!env.BACKUPS) return;
  const { date, time } = tehranClock(now);
  if (Number(time.slice(0, 2)) < DAILY_AFTER_HOUR) return;
  if (now >= lastFailure && now - lastFailure < RETRY_AFTER) return;
  try {
    if (await env.BACKUPS.head(`${PREFIX}${date}.sql.gz`)) return;
    await writeBackup({ ...env, BACKUPS: env.BACKUPS }, date, now);
  } catch (error) {
    lastFailure = now;
    console.error("backup_failed", error);
  }
}

/** The console's list of backups. @param {Env} env */
export async function readBackups(env) {
  const backups = env.BACKUPS ? await listBackups(env.BACKUPS) : [];
  return reply({
    configured: Boolean(env.BACKUPS),
    keepDays: keepDays(env),
    // Over a day and a few hours old: a night was missed.
    late:
      Boolean(env.BACKUPS) &&
      (!backups.length || Date.now() - Date.parse(backups[0].createdAt) > 30 * 3600000),
    total: backups.length,
    backups: backups
      .slice(0, 10)
      .map(({ name, size, rows, createdAt }) => ({ name, size, rows, createdAt })),
  });
}

/** Makes a backup now, for the console. @param {Env} env */
export async function createBackup(env, now = Date.now()) {
  if (!env.BACKUPS)
    return reply(
      { error: "backups_not_configured", message: "فضای نگهداری پشتیبان هنوز تنظیم نشده است." },
      503,
    );
  const { date, time } = tehranClock(now);
  await writeBackup({ ...env, BACKUPS: env.BACKUPS }, `${date}-${time}`, now);
  return readBackups(env);
}

const fileHeaders = (/** @type {string} */ name) => ({
  "content-type": "application/gzip",
  "content-disposition": `attachment; filename="cafiew-${name}.sql.gz"`,
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});

/**
 * Downloads a stored backup, or with the name `now` the database as it is, which needs no bucket.
 * @param {Env} env @param {string} name
 */
export async function downloadBackup(env, name, now = Date.now()) {
  if (name === "now") {
    const { date, time } = tehranClock(now);
    return new Response(gzippedSql(env.DB), { headers: fileHeaders(`${date}-${time}`) });
  }
  const file =
    env.BACKUPS && NAME.test(name) ? await env.BACKUPS.get(`${PREFIX}${name}.sql.gz`) : null;
  if (!file) return reply({ error: "backup_not_found", message: "این پشتیبان پیدا نشد." }, 404);
  return new Response(file.body, { headers: fileHeaders(name) });
}
