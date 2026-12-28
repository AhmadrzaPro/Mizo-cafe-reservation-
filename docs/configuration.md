# Configuration

Every setting is an environment variable. `.env.example` lists them all; copy it to `.dev.vars` for `wrangler dev`, and set each as a host variable or secret in production. Never commit real values.

## Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `DB` | — | The D1 binding. Required. |
| `DEMO_MODE` | off | `true` shows sign-in codes on screen and simulates payments. See [Runtime modes](#runtime-modes). |
| `DEFAULT_CAFE_SLUG` | — | The café shown at `/` when the URL names no café (`/<café>/<branch>` or `?cafe=`). |
| `KAVENEGAR_API_KEY` | — | Kavenegar SMS account (secret). |
| `KAVENEGAR_TEMPLATE` | — | Kavenegar template for sign-in codes. |
| `KAVENEGAR_CONFIRMATION_TEMPLATE` | — | Template for booking confirmations. |
| `KAVENEGAR_REMINDER_TEMPLATE` | — | Template for booking reminders. |
| `KAVENEGAR_REVIEW_TEMPLATE` | — | Template for the survey after a visit. Its text holds the site's own address before the first token, e.g. `نظر شما درباره‌ی %token3: https://example.com/r/%token`. Without it, cafés can still ask for ratings, but guests find the form only through tracking. |
| `PAYMENT_GATEWAY` | — | `zarinpal` to take deposits online. See [payments.md](payments.md). |
| `ZARINPAL_MERCHANT_ID` | — | The merchant ID from the ZarinPal panel (secret). |
| `ZARINPAL_SANDBOX` | off | `true` uses `sandbox.zarinpal.com`. |
| `SUBSCRIPTION_CARD_NUMBER` | — | The platform's 16-digit card, shown to café owners paying their subscription. |
| `SUBSCRIPTION_CARD_HOLDER` | — | The card holder's name shown beside it. |
| `SUBSCRIPTION_BRANCH_PRICE_RIALS` | `70000000` | Monthly price of a café's first active branch, in rials (70,000,000 rials = 7,000,000 toman). |
| `SUBSCRIPTION_EXTRA_BRANCH_PRICE_RIALS` | 80% of the above | Monthly price of each further active branch, in rials (default 56,000,000). |
| `SUBSCRIPTION_FOUNDING_CAFES` | `0` (off) | How many cafés get the founding price, for example `50`. `0` turns it off; cafés that already have it keep it until it ends. See [payments.md](payments.md#subscription-price). |
| `SUBSCRIPTION_FOUNDING_DISCOUNT_PERCENT` | `30` | The founding discount, 0 to 90. |
| `SUBSCRIPTION_FOUNDING_MONTHS` | `12` | How long a café keeps the founding price after its first approved payment. |
| `SUBSCRIPTION_ANNUAL_MONTHS_CHARGED` | `10` | A year paid at once costs this many months (1 to 12). |
| `SUBSCRIPTION_TRIAL_DAYS` | `14` | Free trial of a new café, in days (1 to 365). |
| `SHOWCASE_CAFE` | unset | Slug or link name of a café shown as an example on the sales page ("دیدن کافه‌ی نمونه"). Ignored if no such café exists. |
| `SUPPORT_PHONE` | unset | Support and sales number shown in the sales page's footer. |
| `SMS_MONTHLY_QUOTA_PER_BRANCH` | `300` | Booking messages (confirmations and reminders) a café may send in 30 days, per active branch. Past it they need credit added in the SaaS console. `0` turns the quota off. |
| `SMS_PACK_SIZE` | `500` | Messages in one SMS pack the owner can buy online from the subscription dialog; they are added as credit. |
| `SMS_PACK_PRICE_RIALS` | unset | Price of one SMS pack, in rials. Unset or `0` hides SMS packs; the platform owner can still add credit in the console. |
| `SAAS_OWNER_MOBILE` | — | The platform owner's mobile: the SaaS console signs in with a code sent to it. See [SaaS console](#saas-console). |
| `SAAS_ADMIN_AUTH` | — | `oai-header` lets the host sign the platform owner in instead. See [SaaS console](#saas-console). |
| `CLIENT_IP_HEADER` | `CF-Connecting-IP` | The request header holding the client IP. See [Client IP](#client-ip). |
| `RATE_LIMIT_…`, `MAX_…`, `SMS_DAILY_CAP_PER_CAFE` | see below | [Abuse protection](#abuse-protection) limits. |

## Runtime modes

**Production** (`DEMO_MODE` unset):

- Sign-in needs Kavenegar. Without it, requesting a code returns `503 sms_not_configured` instead of revealing a code.
- Booking messages whose template is missing are logged as failed.
- A branch that takes deposits needs a payment gateway. Without one, its public booking returns `503 payment_not_configured`. Bookings without a deposit work regardless.

**Demo** (`DEMO_MODE=true`): for an isolated demonstration only, never with real customers.

- The sign-in code is returned to the page.
- Deposits, refunds and subscription renewal are simulated, unless a gateway is configured, which is then used.
- SMS are logged as `demo_sent` instead of sent.

## SaaS console

The platform owner's console is at `/saas-admin`. It signs in one of two ways:

- **By SMS (any host, such as Cloudflare Workers).** Set `SAAS_OWNER_MOBILE` to the platform owner's mobile. The console asks for that number and sends it a one-time code through Kavenegar, like staff sign-in (in demo mode the code is shown on screen). The session lasts 12 hours; changing `SAAS_OWNER_MOBILE` ends the previous number's sessions. Any other number is refused.
- **By the host (Sites).** With `SAAS_ADMIN_AUTH=oai-header`, the console identifies the platform owner by the `oai-authenticated-user-id` header; the first such user becomes the owner. Set it only on a host that authenticates users and sets the header itself: elsewhere any client could send the header.

With neither set, `/saas-admin` answers `403` and the console API is closed.

## Backups

| Variable | Default | Meaning |
| --- | --- | --- |
| `BACKUPS` | none | The R2 bucket binding the daily backups go to. See [backups.md](backups.md) |
| `BACKUP_KEEP_DAYS` | `30` | Days a daily backup is kept (1 to 365). The first of each month stays about six months |

## Terms and privacy pages

`/terms` and `/privacy` show these where set; an unset one is left out.

| Variable | Meaning |
| --- | --- |
| `OPERATOR_NAME` | The person or company that runs the platform |
| `OPERATOR_ADDRESS` | Its postal address |
| `SUPPORT_EMAIL` | Support email |

`SUPPORT_PHONE`, also on the sales page, is shown as the phone number.

## Abuse protection

Each limit is counted in the `rate_limits` table with one atomic upsert per check, so concurrent requests cannot both take the last slot. A blocked request returns `429` with `error: "rate_limited"`. A missing or invalid value uses the default.

| Variable | Default | Limits |
| --- | --- | --- |
| `RATE_LIMIT_OTP_PER_IP_HOUR` | `10` | Sign-in code requests per client IP per hour, on top of one a minute and twenty an hour per mobile |
| `RATE_LIMIT_OTP_VERIFY_PER_IP_HOUR` | `30` | Code checks per client IP per hour, on top of five attempts per code |
| `RATE_LIMIT_TRACKING_PER_IP_HOUR` | `30` | Tracking lookups, cancellations and payments per client IP per hour, counting misses |
| `RATE_LIMIT_SETUP_PER_IP_DAY` | `5` | New cafés per client IP per day (and three an hour per owner mobile) |
| `RATE_LIMIT_RESERVATIONS_PER_IP_HOUR` | `10` | Public bookings per client IP per café per hour |
| `RATE_LIMIT_HOLDS_PER_IP_HOUR` | `30` | Table holds per client IP per hour; a client also holds at most two tables of a branch at once (`429 too_many_holds`) |
| `RATE_LIMIT_VISITORS_PER_IP_HOUR` | `60` | Visitors recorded on arriving at a 3D floor, per client IP per hour |
| `MAX_ACTIVE_RESERVATIONS_PER_MOBILE` | `3` | Active future public bookings per mobile per branch (`429 active_reservation_limit`). Staff bookings are not capped |
| `SMS_DAILY_CAP_PER_CAFE` | `300` | Booking SMS per café per day. Past it the booking still succeeds and the message is logged as `skipped` with error `daily_cap`. The monthly quota (`SMS_MONTHLY_QUOTA_PER_BRANCH`) is checked after it; a message past the quota without credit is `skipped` with error `monthly_quota` |

Days start at midnight Tehran time (UTC+03:30).

## Client IP

`CLIENT_IP_HEADER` must name a header that the proxy in front of the app sets and overwrites; otherwise clients choose their own IP and escape the limits. For a comma-separated list such as `X-Forwarded-For`, the right-most entry is used. Requests with a missing or malformed IP share one `unknown` client, so they are limited together rather than skipped.
