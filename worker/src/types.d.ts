// Shared types for JSDoc annotations in the Worker. Checked by `npm run typecheck`.

export interface Env {
  DB: D1Database;
  /** Where the daily backups are kept; without it there are none. */
  BACKUPS?: R2Bucket;
  BACKUP_KEEP_DAYS?: string;
  /** Who runs the platform, shown on the terms and privacy pages. */
  OPERATOR_NAME?: string;
  OPERATOR_ADDRESS?: string;
  SUPPORT_EMAIL?: string;
  DEMO_MODE?: string;
  DEFAULT_CAFE_SLUG?: string;
  KAVENEGAR_API_KEY?: string;
  KAVENEGAR_TEMPLATE?: string;
  KAVENEGAR_CONFIRMATION_TEMPLATE?: string;
  KAVENEGAR_REMINDER_TEMPLATE?: string;
  KAVENEGAR_REVIEW_TEMPLATE?: string;
  CLIENT_IP_HEADER?: string;
  /** "oai-header" only on a host that sets oai-authenticated-user-* itself. */
  SAAS_ADMIN_AUTH?: string;
  /** The platform's card for cafés paying their subscription card to card. */
  SUBSCRIPTION_CARD_NUMBER?: string;
  SUBSCRIPTION_CARD_HOLDER?: string;
  SUBSCRIPTION_BRANCH_PRICE_RIALS?: string;
  SUBSCRIPTION_TRIAL_DAYS?: string;
  SUBSCRIPTION_EXTRA_BRANCH_PRICE_RIALS?: string;
  SUBSCRIPTION_FOUNDING_CAFES?: string;
  SUBSCRIPTION_FOUNDING_DISCOUNT_PERCENT?: string;
  SUBSCRIPTION_FOUNDING_MONTHS?: string;
  SUBSCRIPTION_ANNUAL_MONTHS_CHARGED?: string;
  SMS_MONTHLY_QUOTA_PER_BRANCH?: string;
  SMS_PACK_SIZE?: string;
  SHOWCASE_CAFE?: string;
  SUPPORT_PHONE?: string;
  SMS_PACK_PRICE_RIALS?: string;
  SAAS_OWNER_MOBILE?: string;
  /** "zarinpal" to take deposits through ZarinPal. */
  PAYMENT_GATEWAY?: string;
  ZARINPAL_MERCHANT_ID?: string;
  /** "true" to use sandbox.zarinpal.com. */
  ZARINPAL_SANDBOX?: string;
  [limit: `RATE_LIMIT_${string}` | `${string}_PER_${string}`]: string | undefined;
}

/** A signed-in staff member, as returned by sessionStaff(). */
export interface Staff {
  id: string;
  cafe_id: string;
  branch_id: string | null;
  mobile: string;
  name: string;
  role: "owner" | "branch_manager" | "reception" | "barista";
  active: number;
  cafe_slug: string;
  session_id: string;
}

/** An active branch, as returned by branchRow(). */
export interface Branch {
  id: string;
  cafe_id: string;
  name: string;
  city: string;
  address: string;
  active: number;
  space_mode: string;
}
