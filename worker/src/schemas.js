import * as z from "zod/mini";
import { readJson } from "./http.js";
// Request-body shapes for the public endpoints. They check types and sizes only; each handler
// still applies its own business rules and answers them with its specific error codes.
// looseObject keeps fields a schema does not list, so handlers see the body unchanged.
// zod/mini keeps the Worker bundle small: only the validators used here are included.
/** @param {number} max */
const text = (max) => z.optional(z.string().check(z.maxLength(max)));
const mobile = z.optional(z.union([z.string().check(z.maxLength(20)), z.number()]));
export const schemas = {
  otpRequest: z.looseObject({ cafeSlug: text(64), mobile }),
  saasOtpRequest: z.looseObject({ mobile }),
  saasOtpVerify: z.looseObject({
    challengeId: text(100),
    mobile,
    code: z.optional(z.union([z.string().check(z.maxLength(12)), z.number()])),
  }),
  otpVerify: z.looseObject({
    cafeSlug: text(64),
    challengeId: text(100),
    mobile,
    code: z.optional(z.union([z.string().check(z.maxLength(12)), z.number()])),
    name: text(70),
  }),
  setup: z.looseObject({
    cafeName: text(200),
    city: text(200),
    branchName: text(200),
    branchSlug: text(64),
    address: text(500),
    ownerMobile: mobile,
    ownerName: text(200),
    structure: text(20),
  }),
  publicReservation: z.looseObject({
    customerName: text(200),
    mobile,
    notes: text(1000),
    date: text(10),
    time: text(5),
    partySize: z.optional(z.union([z.number(), z.string().check(z.maxLength(3))])),
    tableIds: z.optional(
      z.array(z.union([z.string().check(z.maxLength(120)), z.number()])).check(z.maxLength(10)),
    ),
    source: text(20),
    holdToken: text(80),
    items: z.optional(
      z
        .array(
          z.looseObject({
            id: text(80),
            quantity: z.optional(z.union([z.number(), z.string().check(z.maxLength(3))])),
          }),
        )
        .check(z.maxLength(40)),
    ),
  }),
  hold: z.looseObject({
    date: text(10),
    time: text(5),
    partySize: z.optional(z.union([z.number(), z.string().check(z.maxLength(3))])),
    tableId: text(160),
  }),
  holdRelease: z.looseObject({ token: text(80) }),
  visitor: z.looseObject({ name: text(200), gender: text(10), token: text(80) }),
  review: z.looseObject({ rating: z.optional(z.number()), comment: text(2000) }),
  reviewUpdate: z.looseObject({ published: z.optional(z.boolean()) }),
  trackingAction: z.looseObject({ mobile }),
  cardTransfer: z.looseObject({
    reference: z.optional(z.union([z.string().check(z.maxLength(60)), z.number()])),
    cardLast4: z.optional(z.union([z.string().check(z.maxLength(8)), z.number()])),
    months: z.optional(z.union([z.literal(1), z.literal(12)])),
  }),
  smsCredit: z.looseObject({ add: z.number() }),
  payout: z.looseObject({ amountRials: z.number(), reference: text(60) }),
  payoutAccount: z.looseObject({ iban: text(60), holder: text(200) }),
  guest: z.looseObject({ mobile }),
  subscriptionPay: z.looseObject({
    kind: z.optional(z.enum(["subscription", "sms"])),
    months: z.optional(z.union([z.literal(1), z.literal(12)])),
    packs: z.optional(z.number()),
  }),
};
// Thrown for a JSON body that does not match its schema; the API answers it with 400.
export class InvalidBodyError extends Error {
  /** @param {string[]} fields */
  constructor(fields) {
    super("invalid_request");
    this.fields = fields;
  }
}
/**
 * Reads the request body as JSON and checks it against `schema`.
 * @template T
 * @param {Request} request
 * @param {z.ZodMiniType<T>} schema
 * @returns {Promise<T>}
 */
export async function readBody(request, schema) {
  const result = schema.safeParse(await readJson(request));
  if (!result.success)
    throw new InvalidBodyError([
      ...new Set(result.error.issues.map((issue) => issue.path.join(".") || "body")),
    ]);
  return result.data;
}
