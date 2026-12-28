// Shapes of the API answers the page keeps in `store` and `state` (see docs/openapi.yaml).
// Only the fields the page reads are listed.

export interface ManagerSession {
  id: string;
  name: string;
  mobile: string;
  role: "owner" | "branch_manager" | "reception" | "barista";
  roleLabel: string;
  branchId: string | null;
  cafeId: string;
  cafeSlug: string;
  permissions: string[];
}

export interface OtpChallenge {
  id: string;
  mobile: string;
}

export interface PendingPayment {
  trackingCode: string;
  mobile: string;
}

export interface StaffMember {
  id: string;
  name: string;
  mobile: string;
  role: ManagerSession["role"];
  roleLabel: string;
  active: boolean;
  branchId: string | null;
  branchName: string;
}

export interface SmsMessage {
  id: string;
  kind: "confirmation" | "reminder";
  mobile: string;
  customerName: string;
  message: string;
  status: string;
  /** ISO UTC instant. */
  scheduledAt: string;
  sentAt: string | null;
  provider: string;
  error: string;
  createdAt: string;
}

export interface SmsData {
  mode: string;
  settings: { confirmationEnabled: boolean; reminderEnabled: boolean; reminderMinutes: number };
  stats: { total: number; sent: number; queued: number; failed: number };
  quota: SubscriptionData["sms"];
  messages: SmsMessage[];
}

export interface SubscriptionEvent {
  id: string;
  type: string;
  fromPlan: string | null;
  toPlan: string | null;
  note: string;
  amountRials: number;
  createdAt: string;
}

export interface SubscriptionData {
  enabled: boolean;
  status: "trial" | "active" | "past_due" | "inactive";
  activeBranchCount: number;
  unitPriceRials: number;
  extraBranchPriceRials: number;
  listPriceRials: number;
  monthlyPriceRials: number;
  annualPriceRials: number;
  annualMonthsCharged: number;
  founding: {
    active: boolean;
    until: string | null;
    discountPercent: number;
    discountRials: number;
    months: number;
    placesLeft: number;
  };
  sms: { limited: boolean; quota: number; used: number; credit: number; windowDays: number };
  trialEndsAt: string | null;
  currentPeriodEndsAt: string | null;
  endsAt: string | null;
  graceEndsAt: string | null;
  bookingPaused: boolean;
  payment: {
    card: { cardNumber: string; cardHolder: string } | null;
    demo: boolean;
    /** How the owner pays online: the gateway's name, "demo" (simulated) or "none". */
    online: string;
    smsPack: { size: number; priceRials: number } | null;
    pending: {
      id: string;
      amountRials: number;
      months: number;
      reference: string;
      createdAt: string;
    } | null;
  };
  events: SubscriptionEvent[];
}

export interface ReportsData {
  days: number;
  start: string;
  branchId: string | null;
  summary: {
    reservations: number;
    guests: number;
    completed: number;
    noShow: number;
    uniqueCustomers: number;
    repeatCustomers: number;
    completionRate: number;
    noShowRate: number;
  };
  daily: { date: string; reservations: number; guests: number }[];
  busyHours: { hour: string; reservations: number }[];
  branches: { id: string; name: string; reservations: number; guests: number; completed: number }[];
}

export interface LoyaltyCustomer {
  id: string;
  name: string;
  mobile: string;
  points: number;
  completedVisits: number;
  lastSeenAt: string;
  createdAt: string;
}

export interface LoyaltyData {
  canWrite: boolean;
  canErase: boolean;
  pointsPerVisit: number;
  rewardThreshold: number;
  stats: { total: number; points: number; returning: number };
  customers: LoyaltyCustomer[];
}

export interface OpsReservation {
  id: string;
  trackingCode: string;
  customerName: string;
  mobile: string;
  partySize: number;
  date: string;
  time: string;
  durationMinutes: number;
  status: string;
  tables: string[];
  tableIds: string[];
  notes: string;
  internalNotes: string;
  source: string;
  createdAt: string;
  preorder?: Preorder | null;
  /** Bookings the guest missed since their last visit. */
  noShows?: number;
}

/** What was pre-ordered with a booking, at the prices it was ordered at. */
export interface Preorder {
  items: { name: string; priceRials: number; quantity: number }[];
  totalRials: number;
}

/** A day's pre-order on the dashboard: what the bar has to make, for which table and when. */
export interface OpsPreorder extends Preorder {
  time: string;
  tables: string[];
  partySize: number;
  status: string;
  customerName: string;
  trackingCode: string;
}

export type MenuCategory = "coffee" | "hot" | "cold" | "food" | "dessert";

export interface MenuItem {
  id?: string;
  category: MenuCategory;
  name: string;
  nameEn: string;
  priceRials: number;
  available: boolean;
}

/** A branch's menu: what customers can pre-order with a booking. */
export interface Menu {
  categories: { id: MenuCategory; label: string }[];
  preorderEnabled: boolean;
  items: MenuItem[];
}

/** The survey after a visit, as its guest sees it. */
export interface Survey {
  cafeName: string;
  branchName: string;
  customerName: string;
  date: string;
  time: string;
  answered: boolean;
  rating: number | null;
  comment: string;
  bookingUrl: string;
}

/** What the booking page shows of a branch's ratings. */
export interface PublicReviews {
  count: number;
  average: number | null;
  reviews: { name: string; rating: number; comment: string; date: string }[];
}

/** The panel's report of a branch's ratings. */
export interface ReviewsReport {
  enabled: boolean;
  smsReady: boolean;
  stats: {
    asked: number;
    answered: number;
    average: number | null;
    distribution: { rating: number; count: number }[];
  };
  reviews: {
    id: string;
    rating: number;
    comment: string;
    published: boolean;
    answeredAt: string;
    customerName: string;
    mobile: string;
    trackingCode: string;
    date: string;
    time: string;
  }[];
}

export interface OpsTable {
  id: string;
  name: string;
  shape: "round" | "square" | "rect";
  capacity: number;
  x: number;
  y: number;
  reservable: boolean;
  manualStatus: "available" | "dirty" | "inactive";
  liveStatus: string;
  canQuickLock: boolean;
  areaId: string;
  areaName: string;
  areaWidth: number;
  areaHeight: number;
  reservation: {
    trackingCode?: string;
    customerName?: string;
    time: string;
    partySize?: number;
    source?: string;
  } | null;
}

export interface WaitlistEntry {
  id: string;
  customerName: string;
  mobile: string;
  partySize: number;
  quotedMinutes: number;
  status: string;
  notes: string;
  createdAt: string;
}

export interface OpsData {
  viewTime: string;
  branch: { id: string; name: string };
  permissions: string[];
  stats: {
    reservations: number;
    guests: number;
    occupiedTables: number;
    totalTables: number;
    capacityPercent: number;
    remainingCapacity: number;
    waiting: number;
    delayed: number;
  };
  reservations: OpsReservation[];
  tables: OpsTable[];
  waitlist: WaitlistEntry[];
  nextReservation: OpsReservation | null;
  /** Guests still seated after their time, soonest next booking first. */
  alerts?: OverstayAlert[];
  /** The day's pre-orders still to make or being served, by time. */
  preorders?: OpsPreorder[];
}

export interface OverstayAlert {
  trackingCode: string;
  customerName: string;
  tables: string[];
  endedAt: string;
  minutesOver: number;
  next: { time: string; customerName: string; minutesUntil: number } | null;
}

export interface OpeningHours {
  weekday: number;
  openTime: string;
  closeTime: string;
  closed: boolean;
}

export interface Closure {
  id?: string;
  startDate: string;
  endDate: string;
  reason: string;
  /** Bookings still to come inside the closure, which it does not cancel. */
  bookings?: number;
}

export interface Availability {
  date: string;
  closed: boolean;
  reason: string;
  openTime?: string;
  closeTime?: string;
  slots: { time: string; available: boolean; tableIds: string[]; remaining: number }[];
}

/** A table suggested by floor-plan analysis, before the owner accepts it. */
export interface DraftTable {
  /** Percent of the image width and height. */
  x: number;
  y: number;
  shape: "round" | "square" | "rect";
  capacity: number;
  confidence: "high" | "medium" | "low";
}

export interface CafeBranch {
  id: string;
  slug: string;
  name: string;
  city: string;
  address: string;
  /** The owner's link name for the branch's booking link; empty means the slug is used. */
  link?: string;
  active?: boolean;
}

/** GET /api/setup: the café of the page and its branches. */
export interface CafeProfile {
  configured: boolean;
  cafe: { id?: string; slug: string; name: string; link?: string; structure: "single" | "multi" };
  branches: CafeBranch[];
}

/** GET /api/saas/settlements: deposits owed to cafés, and refunds to send to guests. */
export interface SaasSettlements {
  settleAfterDays: number;
  totals: { dueRials: number; upcomingRials: number; settledRials: number };
  cafes: {
    id: string;
    name: string;
    iban: string;
    holder: string;
    receivedRials: number;
    refundedRials: number;
    lateRials: number;
    upcomingRials: number;
    settledRials: number;
    /** Below zero when a deposit was refunded after it had been paid on. */
    dueRials: number;
  }[];
  refunds: {
    id: string;
    cafeName: string;
    customerName: string;
    trackingCode: string;
    amountRials: number;
    gatewayReference: string;
    cardPan: string;
    createdAt: string;
  }[];
  payouts: {
    id: string;
    cafeName: string;
    amountRials: number;
    reference: string;
    iban: string;
    createdAt: string;
    voided: boolean;
  }[];
}
/** The console's backups of the database, newest first. */
export interface SaasBackups {
  configured: boolean;
  keepDays: number;
  /** The last backup is missing or over a day old. */
  late: boolean;
  total: number;
  /** `name` is the Tehran date, with the time when made by hand. */
  backups: { name: string; size: number; rows: number; createdAt: string }[];
}
/** GET /api/saas/overview: every café, the platform's figures and transfers awaiting review. */
export interface SaasOverview {
  unitPriceRials: number;
  terms: {
    unitPriceRials: number;
    extraBranchPriceRials: number;
    foundingCafes: number;
    foundingDiscountPercent: number;
    foundingMonths: number;
    foundingPlacesLeft: number;
    annualMonthsCharged: number;
    smsPerBranch: number;
    smsPackSize: number;
    smsPackPriceRials: number;
  };
  stats: {
    cafes: number;
    enabled: number;
    trials: number;
    active: number;
    pastDue: number;
    paused: number;
    founding: number;
    mrrRials: number;
  };
  onlinePayments: {
    id: string;
    cafeName: string;
    amountRials: number;
    kind: "subscription" | "sms";
    months: number;
    smsCount: number;
    reference: string;
    paidAt: string;
  }[];
  pendingPayments: {
    id: string;
    cafeId: string;
    cafeName: string;
    amountRials: number;
    months: number;
    founding: boolean;
    reference: string;
    cardLast4: string;
    createdAt: string;
    duplicateReference: boolean;
  }[];
  cafes: {
    id: string;
    name: string;
    slug: string;
    branchCount: number;
    enabled: boolean;
    status: SubscriptionData["status"];
    bookingPaused: boolean;
    graceEndsAt: string | null;
    unitPriceRials: number;
    listPriceRials: number;
    monthlyPriceRials: number;
    founding: boolean;
    foundingUntil: string | null;
    sms: { quota: number; used: number; credit: number };
    trialEndsAt: string | null;
    currentPeriodEndsAt: string | null;
    createdAt: string;
  }[];
}

/** GET /api/pricing: the public price list on the sales page. Prices are in rials. */
export interface Pricing {
  unitPriceRials: number;
  extraBranchPriceRials: number;
  annualMonthsCharged: number;
  annualPriceRials: number;
  trialDays: number;
  smsPerBranch: number;
  smsPack: { size: number; priceRials: number } | null;
  founding: {
    discountPercent: number;
    months: number;
    cafes: number;
    placesLeft: number;
    priceRials: number;
  } | null;
  showcase: { url: string; name: string } | null;
  supportPhone: string | null;
}
