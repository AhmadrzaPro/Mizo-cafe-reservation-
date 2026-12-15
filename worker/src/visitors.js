// Visitors of a café's 3D floor: the first name and gender each gives on arriving, for the figure
// they walk as and the greeting at the door. Each visitor's device keeps a token; sending it again
// counts a return visit on the same row instead of adding one. No phone number or IP is stored.
import { reply } from "./http.js";
import { isoInstant } from "./util/dates.js";
import { randomId, sha256 } from "./util/ids.js";

export const GENDERS = ["male", "female"];
export const NAME_MAX = 40;

/**
 * A visitor's name as stored: trimmed, single-spaced, without control or formatting characters
 * that could hide text, and at most NAME_MAX characters. Empty when nothing is left.
 * @param {unknown} value
 */
export function visitorName(value) {
  return [
    ...String(value ?? "")
      .replace(/[\p{Cc}‎‏‪-‮⁦-⁩]/gu, " ")
      .replace(/\s+/g, " ")
      .trim(),
  ]
    .slice(0, NAME_MAX)
    .join("")
    .trim();
}

/**
 * Records a visitor arriving at a branch: a new row, or a return visit when the token is one this
 * branch gave out. Answers the token to keep for next time.
 * @param {D1Database} db @param {import("./types").Branch} branch
 * @param {{ name?: unknown, gender?: unknown, token?: unknown }} body
 */
export async function recordVisit(db, branch, body) {
  const name = visitorName(body.name),
    gender = String(body.gender || "");
  if (!name) return reply({ error: "invalid_name", message: "لطفاً نامتان را بنویسید." }, 400);
  if (!GENDERS.includes(gender))
    return reply(
      { error: "invalid_gender", message: "لطفاً یکی از گزینه‌ها را انتخاب کنید." },
      400,
    );
  const now = isoInstant(),
    given = typeof body.token === "string" && /^[a-f0-9]{64}$/.test(body.token) ? body.token : "";
  if (given) {
    const updated = await db
      .prepare(
        "UPDATE cafe_visitors SET name=?,gender=?,visits=visits+1,last_seen_at=? WHERE token_hash=? AND branch_id=?",
      )
      .bind(name, gender, now, await sha256(given), branch.id)
      .run();
    if (updated.meta?.changes) return reply({ token: given, name, gender, returning: true });
  }
  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
  await db
    .prepare(
      "INSERT INTO cafe_visitors (id,branch_id,name,gender,visits,token_hash,created_at,last_seen_at) VALUES (?,?,?,?,1,?,?,?)",
    )
    .bind(randomId("visitor"), branch.id, name, gender, await sha256(token), now, now)
    .run();
  return reply({ token, name, gender, returning: false }, 201);
}
