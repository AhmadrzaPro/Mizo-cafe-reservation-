# Payments

There are two flows of money, and they use different channels:

- **Customers pay cafés deposits** through the payment gateway (ZarinPal). With many cafés, card transfers to each café could not be matched to who paid.
- **Cafés pay the platform a subscription** online through the same gateway, applied at once, or card to card, approved by hand in the SaaS console.

## Customer deposits (ZarinPal)

A branch can ask for a deposit on every booking or only at peak times, as a fixed amount or per person (booking settings). Configure the gateway:

| Variable | Value |
| --- | --- |
| `PAYMENT_GATEWAY` | `zarinpal` |
| `ZARINPAL_MERCHANT_ID` | The merchant ID from the ZarinPal panel (secret) |
| `ZARINPAL_SANDBOX` | `true` for `sandbox.zarinpal.com`; unset in production |

With **«بیعانه از مشتری بدقول»** (`noShowDeposit`), a guest who missed two bookings in a row at any branch of the café in the last year pays the same deposit at any hour, even where nobody else does. One visit clears what was missed before it. Bookings staff make never ask for a deposit. The dashboard shows how many bookings a guest has missed.

A configured gateway is used even with `DEMO_MODE=true`. Without one, demo mode simulates payments, and production refuses deposit bookings (`503 payment_not_configured`).

1. **Booking.** The reservation is `pending` with its deposit due, and the table is held until `payment.dueAt` (the branch's payment deadline).
2. **Start.** "Pay deposit" calls `POST /api/reservations/{code}/pay`. The Worker requests a payment for the deposit stored with the reservation (rials), records it in `payment_attempts` and returns `redirectUrl`. The page sends the customer to ZarinPal. The table stays held for at least 10 more minutes so they can finish at the bank.
3. **Return.** ZarinPal returns the customer to `GET /api/payments/zarinpal/callback?Authority=…&Status=OK|NOK`. The Worker claims the attempt once, then verifies the payment with the amount stored on the server, never one from the URL.
4. **Outcome.** A verified payment marks the deposit paid, records the ZarinPal reference, confirms the reservation (unless the branch confirms by hand) and sends the confirmation SMS. The customer lands on the reservation's branch link, `/<café>/<branch>?code=…&payment=success|late|pending|failed`, where the tracking dialog shows the result.

When it goes wrong:

| Case | Result |
| --- | --- |
| Cancelled at the bank, or rejected by ZarinPal | Not verified, so no money is taken or ZarinPal returns it by itself (`failed`). The customer can pay again while the hold lasts |
| The hold expired while the customer was at the bank | Not verified, so ZarinPal returns the money (`failed`) |
| ZarinPal unreachable while verifying | `pending`; opening the same callback URL again retries |
| The hold was released while the money was being verified | `late`: the payment is recorded on the cancelled reservation so staff can refund it |
| The same callback arrives again | The deposit is marked paid once; later arrivals change nothing |

**Refunds.** The money is in the platform's ZarinPal account, so a refund takes two steps:

1. The café presses "refund" in its payments dialog. That records it (provider `manual`), cancels the reservation and takes the amount off the café's balance.
2. The console lists it under «بازپرداخت‌های منتظر واریز به مشتری» with the ZarinPal reference. The platform owner returns the money in the ZarinPal panel and presses «واریز شد» (`sent_at`). Until then the café sees it as waiting.

### Paying the cafés

Every café's deposits arrive in one ZarinPal account and belong to the cafés. The console («تسویه با کافه‌ها») shows for each café:

| Figure | Counts |
| --- | --- |
| Ready to pay (قابل تسویه) | Unrefunded deposits of bookings that are over, less what was paid on |
| Bookings to come (رزروهای پیش رو) | Deposits the café may still have to refund |
| Late or duplicate payments | Money that belongs to the guest and waits for a refund; never paid on |

A booking is over once it is completed or missed. One left open, or cancelled without a refund, counts as over 3 days after its time.

Transfer the money at the bank, then record it with the bank's reference: the app moves no money itself. A payout above the balance or with a reference already used is refused. «اشتباه بود» takes back one recorded by mistake and keeps it in the history. A deposit refunded after it was paid on makes the balance negative and comes off the next payout.

ZarinPal's own fee is not known to the app and is not deducted; agree with each café who bears it. Simulated payments count only with `DEMO_MODE=true`.

The café's owner enters a Sheba (checked by its check digits) and sees the balance and payouts in the payments dialog. Branch managers and other staff do not.

### Before going live

Set `ZARINPAL_SANDBOX=true`, enable deposits for a branch, then book and pay end to end. Then remove `ZARINPAL_SANDBOX` and set the production merchant ID.

## Café subscriptions

Every café pays a monthly subscription to the platform, in either of two ways:

- **Online**, through the gateway set for deposits (`PAYMENT_GATEWAY`, `ZARINPAL_MERCHANT_ID`). The payment is verified when the owner returns from the bank and applied at once, with no review. This is the main way to pay.
- **Card to card**, to `SUBSCRIPTION_CARD_NUMBER` (16 digits, Luhn-checked; optionally `SUBSCRIPTION_CARD_HOLDER`). Each transfer waits for the platform owner's review.

Set either or both. Owners who could pay either way see online payment first and card to card under "یا پرداخت کارت به کارت".

### Subscription price

Each setting is in [configuration.md](configuration.md); the defaults are:

- **First branch:** 7,000,000 toman a month (`SUBSCRIPTION_BRANCH_PRICE_RIALS`, in rials).
- **Each further active branch:** 5,600,000 toman, 20% off (`SUBSCRIPTION_EXTRA_BRANCH_PRICE_RIALS`).
- **Founding price:** off by default. With `SUBSCRIPTION_FOUNDING_CAFES` set (for example 50), 30% off the whole fee for that many of the first cafés to pay, for 12 months from their first approved payment. Turning it off again closes it to new cafés; those that have it keep it until it ends. Until then a café sees the founding price while places remain; a transfer waiting for review at that price holds a place, and a rejected one frees it. A café that has paid at the full price no longer qualifies.
- **A year at once:** 12 months for the price of 10. Approving it adds 365 days.
- **Booking messages:** 300 confirmations and reminders per active branch in 30 days. Past the quota they are not sent (logged `skipped`, `monthly_quota`) unless the café has credit. Sign-in codes are not counted.
- **SMS packs:** the owner buys extra messages online, `SMS_PACK_SIZE` (default 500) at `SMS_PACK_PRICE_RIALS` each, 1 to 10 packs at a time. They are added as credit at once and do not expire. Packs are offered only once their price is set and online payment works. The platform owner can also add credit by hand in the SaaS console.

The platform owner reviews transfers in the SaaS console (`/saas-admin`), signed in by SMS to `SAAS_OWNER_MOBILE` (see [configuration.md](configuration.md#saas-console)).

The subscription is required. A new café starts a trial at setup, of `SUBSCRIPTION_TRIAL_DAYS` (default 14). Owners cannot switch it off; to make a café free, switch its subscription off in the SaaS console, or set it active without an end date.

1. **Paying online.** The owner's subscription dialog shows the fee line by line and the SMS quota used. The owner picks a month or a year and presses "پرداخت آنلاین"; the server prices the payment and sends them to the bank. Back at `/api/subscription/zarinpal/callback`, the payment is claimed once and verified with the stored amount, then applied exactly as an approved transfer (below), and the owner's page opens the subscription with the result. If the bank's answer is lost, the owner is told to wait, and opening the same URL again verifies again. The console lists the latest online payments.
2. **Paying card to card.** The owner transfers the amount and reports the bank reference (and optionally the card's last 4 digits). Only one transfer per café can wait for review at a time, and while it waits the owner cannot also pay online for the subscription (SMS packs still can be bought).
3. **Reviewing transfers.** The SaaS console lists transfers awaiting review, and flags a bank reference used more than once.
   - **Approve:** the subscription becomes active and the paid period grows by 30 days (365 for a year), from today or from the current period's end if later. A café's first approved payment at the founding price starts its founding period.
   - **Reject:** recorded in the café's subscription history.

### When a period ends unpaid

A trial (14 days by default) or paid period (30 days, or 365 for a year) that ends unpaid makes the subscription `past_due` at once, and adds an "expired" entry to the café's history.

- **Grace, 3 days:** the owner's panel shows a warning with the grace end date and a "Pay subscription" button. Booking stays open.
- **After the grace:** public online booking pauses. The booking page says booking is temporarily paused, and `POST …/reservations` returns `409 online_booking_paused`. The staff panel, existing reservations, tracking, and phone and walk-in bookings keep working.
- **Reopening:** an online payment, or approving a transfer, reopens booking at once.

The SaaS console shows past-due and paused cafés.
