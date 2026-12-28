import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const cafes = sqliteTable("cafes", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  linkSlug: text("link_slug"),
  // Where the platform pays the café its deposits.
  payoutIban: text("payout_iban").notNull().default(""),
  payoutHolder: text("payout_holder").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [uniqueIndex("idx_cafes_slug").on(table.slug), uniqueIndex("idx_cafes_link_slug").on(table.linkSlug)]);

export const saasAdmins = sqliteTable("saas_admins", {
  id: text("id").primaryKey(),
  email: text("email").notNull().default(""),
  createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
});

export const saasSessions = sqliteTable("saas_sessions", {
  id: text("id").primaryKey(),
  mobile: text("mobile").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
}, (table) => [uniqueIndex("idx_saas_sessions_token_hash").on(table.tokenHash)]);

export const saasSubscriptions = sqliteTable("saas_subscriptions", {
  cafeId: text("cafe_id").primaryKey().references(() => cafes.id, { onDelete: "cascade" }),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  plan: text("plan").notNull().default("starter"),
  status: text("status").notNull().default("inactive"),
  monthlyPriceRials: integer("monthly_price_rials").notNull().default(0),
  trialEndsAt: text("trial_ends_at"),
  currentPeriodEndsAt: text("current_period_ends_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  foundingUntil: text("founding_until"),
  smsCredit: integer("sms_credit").notNull().default(0),
}, (table) => [index("idx_saas_subscriptions_status").on(table.status)]);

export const subscriptionEvents = sqliteTable("subscription_events", {
  id: text("id").primaryKey(),
  cafeId: text("cafe_id").notNull().references(() => cafes.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  fromPlan: text("from_plan"),
  toPlan: text("to_plan"),
  amountRials: integer("amount_rials").notNull().default(0),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_subscription_events_cafe_created").on(table.cafeId, table.createdAt)]);

export const adminUsers = sqliteTable("admin_users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  displayName: text("display_name"),
  createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
}, (table) => [uniqueIndex("idx_admin_users_email").on(table.email)]);

export const cafeMemberships = sqliteTable("cafe_memberships", {
  cafeId: text("cafe_id").notNull().references(() => cafes.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => adminUsers.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("manager"),
  createdAt: text("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.cafeId, table.userId] }), index("idx_cafe_memberships_user_id").on(table.userId)]);

export const branches = sqliteTable("branches", {
  id: text("id").primaryKey(),
  cafeId: text("cafe_id").notNull().references(() => cafes.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  city: text("city").notNull().default("تهران"),
  address: text("address").notNull().default(""),
  spaceMode: text("space_mode").notNull().default("indoor"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  linkSlug: text("link_slug"),
  updatedAt: text("updated_at").notNull(),
}, (table) => [uniqueIndex("idx_branches_cafe_slug").on(table.cafeId, table.slug), uniqueIndex("idx_branches_cafe_link_slug").on(table.cafeId, table.linkSlug), index("idx_branches_cafe_id").on(table.cafeId)]);

export const branchSettings = sqliteTable("branch_settings", {
  branchId: text("branch_id").primaryKey().references(() => branches.id, { onDelete: "cascade" }),
  reservationsEnabled: integer("reservations_enabled", { mode: "boolean" }).notNull().default(true),
  autoConfirm: integer("auto_confirm", { mode: "boolean" }).notNull().default(true),
  reservationDuration: integer("reservation_duration").notNull().default(90),
  maxPartySize: integer("max_party_size").notNull().default(8),
  customerNotice: text("customer_notice").notNull().default(""),
  bufferMinutes: integer("buffer_minutes").notNull().default(15),
  slotInterval: integer("slot_interval").notNull().default(30),
  smsConfirmationEnabled: integer("sms_confirmation_enabled", { mode: "boolean" }).notNull().default(true),
  smsReminderEnabled: integer("sms_reminder_enabled", { mode: "boolean" }).notNull().default(true),
  smsReminderMinutes: integer("sms_reminder_minutes").notNull().default(120),
  depositEnabled: integer("deposit_enabled", { mode: "boolean" }).notNull().default(false),
  depositMode: text("deposit_mode").notNull().default("fixed"),
  depositAmountRials: integer("deposit_amount_rials").notNull().default(2000000),
  depositPeakOnly: integer("deposit_peak_only", { mode: "boolean" }).notNull().default(false),
  depositPeakStart: text("deposit_peak_start").notNull().default("18:00"),
  depositPeakEnd: text("deposit_peak_end").notNull().default("22:00"),
  paymentDeadlineMinutes: integer("payment_deadline_minutes").notNull().default(15),
  refundPolicy: text("refund_policy").notNull().default("تا ۲ ساعت قبل از زمان رزرو، بیعانه کامل بازگردانده می‌شود."),
  preorderEnabled: integer("preorder_enabled", { mode: "boolean" }).notNull().default(true),
  reviewsEnabled: integer("reviews_enabled", { mode: "boolean" }).notNull().default(false),
  noShowDeposit: integer("no_show_deposit", { mode: "boolean" }).notNull().default(false),
  updatedAt: text("updated_at").notNull(),
});

export const staffMembers = sqliteTable("staff_members", {
  id: text("id").primaryKey(),
  cafeId: text("cafe_id").notNull().references(() => cafes.id, { onDelete: "cascade" }),
  branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
  mobile: text("mobile").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("reception"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [uniqueIndex("idx_staff_cafe_mobile").on(table.cafeId, table.mobile), index("idx_staff_branch_id").on(table.branchId)]);

export const otpChallenges = sqliteTable("otp_challenges", {
  cafeId: text("cafe_id").references(() => cafes.id, { onDelete: "cascade" }),
  id: text("id").primaryKey(),
  mobile: text("mobile").notNull(),
  salt: text("salt").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: text("expires_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
  consumedAt: text("consumed_at"),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_otp_mobile_created").on(table.mobile, table.createdAt), index("idx_otp_cafe_mobile_created").on(table.cafeId, table.mobile, table.createdAt)]);

export const staffSessions = sqliteTable("staff_sessions", {
  id: text("id").primaryKey(),
  staffId: text("staff_id").notNull().references(() => staffMembers.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
}, (table) => [uniqueIndex("idx_staff_sessions_token_hash").on(table.tokenHash), index("idx_staff_sessions_staff_id").on(table.staffId)]);

export const operatingHours = sqliteTable("operating_hours", {
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  weekday: integer("weekday").notNull(),
  openTime: text("open_time").notNull().default("10:00"),
  closeTime: text("close_time").notNull().default("23:00"),
  closed: integer("closed", { mode: "boolean" }).notNull().default(false),
}, (table) => [primaryKey({ columns: [table.branchId, table.weekday] })]);

export const closures = sqliteTable("closures", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  reason: text("reason").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_closures_branch_dates").on(table.branchId, table.startDate, table.endDate)]);

export const customers = sqliteTable("customers", {
  id: text("id").primaryKey(),
  cafeId: text("cafe_id").notNull().references(() => cafes.id, { onDelete: "cascade" }),
  mobile: text("mobile").notNull(),
  name: text("name").notNull(),
  points: integer("points").notNull().default(0),
  completedVisits: integer("completed_visits").notNull().default(0),
  lastSeenAt: text("last_seen_at").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [uniqueIndex("idx_customers_cafe_mobile").on(table.cafeId, table.mobile)]);

export const reservations = sqliteTable("reservations", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  customerId: text("customer_id").references(() => customers.id, { onDelete: "set null" }),
  trackingCode: text("tracking_code").notNull(),
  customerName: text("customer_name").notNull(),
  mobile: text("mobile").notNull(),
  partySize: integer("party_size").notNull(),
  reservedAt: text("reserved_at").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  bufferMinutes: integer("buffer_minutes").notNull().default(0),
  status: text("status").notNull().default("pending"),
  source: text("source").notNull().default("web"),
  notes: text("notes").notNull().default(""),
  internalNotes: text("internal_notes").notNull().default(""),
  depositAmountRials: integer("deposit_amount_rials").notNull().default(0),
  paymentStatus: text("payment_status").notNull().default("not_required"),
  paymentDueAt: text("payment_due_at"),
  paidAt: text("paid_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [uniqueIndex("idx_reservations_tracking_code").on(table.trackingCode), index("idx_reservations_branch_reserved_at").on(table.branchId, table.reservedAt), index("idx_reservations_mobile").on(table.mobile), index("idx_reservations_active_interval").on(table.branchId, table.status, table.reservedAt)]);

export const loyaltyTransactions = sqliteTable("loyalty_transactions", {
  id: text("id").primaryKey(),
  cafeId: text("cafe_id").notNull().references(() => cafes.id, { onDelete: "cascade" }),
  customerId: text("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
  reservationId: text("reservation_id").references(() => reservations.id, { onDelete: "set null" }),
  type: text("type").notNull(),
  points: integer("points").notNull(),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [uniqueIndex("idx_loyalty_transactions_reservation").on(table.reservationId), index("idx_loyalty_transactions_cafe_created").on(table.cafeId, table.createdAt), index("idx_loyalty_transactions_customer_created").on(table.customerId, table.createdAt)]);

export const paymentTransactions = sqliteTable("payment_transactions", {
  id: text("id").primaryKey(),
  reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "cascade" }),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  type: text("type").notNull().default("payment"),
  amountRials: integer("amount_rials").notNull(),
  status: text("status").notNull().default("success"),
  provider: text("provider").notNull().default("demo"),
  reference: text("reference").notNull(),
  createdAt: text("created_at").notNull(),
  // A refund: when the platform sent the money back to the guest.
  sentAt: text("sent_at"),
}, (table) => [index("idx_payment_transactions_branch_created").on(table.branchId, table.createdAt), index("idx_payment_transactions_reservation").on(table.reservationId)]);

export const smsMessages = sqliteTable("sms_messages", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  reservationId: text("reservation_id").references(() => reservations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  mobile: text("mobile").notNull(),
  customerName: text("customer_name").notNull(),
  message: text("message").notNull(),
  status: text("status").notNull().default("queued"),
  scheduledAt: text("scheduled_at").notNull(),
  sentAt: text("sent_at"),
  provider: text("provider").notNull().default("demo"),
  providerMessageId: text("provider_message_id"),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_sms_branch_created").on(table.branchId, table.createdAt), index("idx_sms_status_scheduled").on(table.status, table.scheduledAt)]);

export const reservationTables = sqliteTable("reservation_tables", {
  reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "cascade" }),
  tableId: text("table_id").notNull().references(() => cafeTables.id, { onDelete: "cascade" }),
}, (table) => [primaryKey({ columns: [table.reservationId, table.tableId] }), index("idx_reservation_tables_table_id").on(table.tableId)]);

export const reservationLocks = sqliteTable("reservation_locks", {
  id: text("id").primaryKey(),
  reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "cascade" }),
  tableId: text("table_id").notNull().references(() => cafeTables.id, { onDelete: "cascade" }),
  lockStart: text("lock_start").notNull(),
}, (table) => [index("idx_reservation_locks_reservation_id").on(table.reservationId), index("idx_reservation_locks_table_id").on(table.tableId)]);

export const tableConnections = sqliteTable("table_connections", {
  tableAId: text("table_a_id").notNull().references(() => cafeTables.id, { onDelete: "cascade" }),
  tableBId: text("table_b_id").notNull().references(() => cafeTables.id, { onDelete: "cascade" }),
}, (table) => [primaryKey({ columns: [table.tableAId, table.tableBId] })]);

export const areas = sqliteTable("areas", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("indoor"),
  width: integer("width").notNull().default(820),
  height: integer("height").notNull().default(520),
  sortOrder: integer("sort_order").notNull().default(0),
  layout: text("layout"),
}, (table) => [index("idx_areas_branch_id").on(table.branchId)]);

export const tableHolds = sqliteTable("table_holds", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  tableId: text("table_id").notNull().references(() => cafeTables.id, { onDelete: "cascade" }),
  startsAt: text("starts_at").notNull(),
  endsAt: text("ends_at").notNull(),
  tokenHash: text("token_hash").notNull(),
  clientKey: text("client_key").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [uniqueIndex("idx_table_holds_token_hash").on(table.tokenHash), index("idx_table_holds_table_expires").on(table.tableId, table.expiresAt), index("idx_table_holds_client").on(table.clientKey, table.branchId, table.expiresAt)]);

export const cafeVisitors = sqliteTable("cafe_visitors", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  gender: text("gender").notNull(),
  visits: integer("visits").notNull().default(1),
  tokenHash: text("token_hash").notNull(),
  createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
}, (table) => [uniqueIndex("idx_cafe_visitors_token_hash").on(table.tokenHash), index("idx_cafe_visitors_branch_seen").on(table.branchId, table.lastSeenAt)]);

export const cafeTables = sqliteTable("cafe_tables", {
  id: text("id").primaryKey(),
  areaId: text("area_id").notNull().references(() => areas.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  shape: text("shape").notNull().default("round"),
  capacity: integer("capacity").notNull().default(2),
  positionX: real("position_x").notNull().default(0),
  positionY: real("position_y").notNull().default(0),
  rotation: real("rotation").notNull().default(0),
  tags: text("tags").notNull().default("[]"),
  reservable: integer("reservable", { mode: "boolean" }).notNull().default(true),
  operationalStatus: text("operational_status").notNull().default("available"),
  updatedAt: text("updated_at").notNull(),
}, (table) => [index("idx_cafe_tables_area_id").on(table.areaId)]);

export const waitlistEntries = sqliteTable("waitlist_entries", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  customerName: text("customer_name").notNull(),
  mobile: text("mobile").notNull().default(""),
  partySize: integer("party_size").notNull(),
  quotedMinutes: integer("quoted_minutes").notNull().default(20),
  status: text("status").notNull().default("waiting"),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [index("idx_waitlist_branch_status_created").on(table.branchId, table.status, table.createdAt)]);

export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").notNull(),
  windowStart: integer("window_start").notNull(),
  count: integer("count").notNull().default(0),
}, (table) => [primaryKey({ columns: [table.key, table.windowStart] }), index("idx_rate_limits_window_start").on(table.windowStart)]);

export const paymentAttempts = sqliteTable("payment_attempts", {
  id: text("id").primaryKey(),
  reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "cascade" }),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  authority: text("authority").notNull(),
  amountRials: integer("amount_rials").notNull(),
  status: text("status").notNull().default("pending"),
  reference: text("reference"),
  cardPan: text("card_pan"),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [uniqueIndex("idx_payment_attempts_provider_authority").on(table.provider, table.authority), index("idx_payment_attempts_reservation").on(table.reservationId)]);

export const subscriptionPayments = sqliteTable("subscription_payments", {
  id: text("id").primaryKey(),
  cafeId: text("cafe_id").notNull().references(() => cafes.id, { onDelete: "cascade" }),
  amountRials: integer("amount_rials").notNull(),
  months: integer("months").notNull().default(1),
  founding: integer("founding").notNull().default(0),
  kind: text("kind").notNull().default("subscription"),
  smsCount: integer("sms_count").notNull().default(0),
  authority: text("authority"),
  error: text("error").notNull().default(""),
  method: text("method").notNull().default("card"),
  reference: text("reference").notNull(),
  cardLast4: text("card_last4"),
  status: text("status").notNull().default("submitted"),
  createdAt: text("created_at").notNull(),
  reviewedAt: text("reviewed_at"),
  reviewedBy: text("reviewed_by"),
}, (table) => [index("idx_subscription_payments_status").on(table.status, table.createdAt), index("idx_subscription_payments_cafe").on(table.cafeId, table.createdAt), uniqueIndex("idx_subscription_payments_authority").on(table.method, table.authority)]);

export const menuItems = sqliteTable("menu_items", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  name: text("name").notNull(),
  nameEn: text("name_en").notNull().default(""),
  priceRials: integer("price_rials").notNull(),
  available: integer("available", { mode: "boolean" }).notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [index("idx_menu_items_branch").on(table.branchId, table.sortOrder)]);

export const reservationItems = sqliteTable("reservation_items", {
  id: text("id").primaryKey(),
  reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "cascade" }),
  menuItemId: text("menu_item_id").references(() => menuItems.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  priceRials: integer("price_rials").notNull(),
  quantity: integer("quantity").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_reservation_items_reservation").on(table.reservationId)]);

// The survey after a visit: made when a booking is completed, filled in by the guest from its
// link. Unanswered while `rating` is null.
export const reviews = sqliteTable("reviews", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "cascade" }),
  token: text("token").notNull(),
  rating: integer("rating"),
  comment: text("comment").notNull().default(""),
  published: integer("published", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  answeredAt: text("answered_at"),
}, (table) => [
  uniqueIndex("idx_reviews_reservation").on(table.reservationId),
  uniqueIndex("idx_reviews_token").on(table.token),
  index("idx_reviews_branch").on(table.branchId, table.answeredAt),
]);

// What the platform paid on to a café from the deposits its guests paid at the gateway.
export const cafePayouts = sqliteTable("cafe_payouts", {
  id: text("id").primaryKey(),
  cafeId: text("cafe_id").notNull().references(() => cafes.id, { onDelete: "cascade" }),
  amountRials: integer("amount_rials").notNull(),
  reference: text("reference").notNull(),
  iban: text("iban").notNull().default(""),
  createdAt: text("created_at").notNull(),
  createdBy: text("created_by").notNull(),
  voidedAt: text("voided_at"),
}, (table) => [
  index("idx_cafe_payouts_cafe").on(table.cafeId, table.createdAt),
  uniqueIndex("idx_cafe_payouts_reference").on(table.reference).where(sql`voided_at IS NULL`),
]);
