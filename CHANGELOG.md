# Changelog

Notable changes, newest first. Each entry lists what a deploy needs under **Upgrade**.

## Unreleased

### Upgrade

- Apply migration `0030_deposit_settlements.sql` (deposit settlements) before deploying. Refunds recorded earlier count as already sent.
- Create the backup bucket before deploying: `npx wrangler r2 bucket create cafiew-backups` ([docs/backups.md](docs/backups.md)). `wrangler.toml` now binds it as `BACKUPS`, and the deploy needs it to exist. No migration.
- Set `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `SUPPORT_EMAIL` and `SUPPORT_PHONE` for the new `/terms` and `/privacy` pages.
- Apply migrations `0015` to `0022` together with the new Worker, and do not run the old Worker against the migrated database: it would misread session and sign-in code expiry. See [docs/deployment.md](docs/deployment.md#upgrading-an-existing-database).
  - `0015_payment_attempts.sql` and `0016_subscription_payments.sql` add tables.
  - `0017_required_subscription.sql` gives cafés without a subscription, or with it off, a 14-day trial.
  - `0018_iso_instants.sql` stores sign-in codes, sessions and reminder times as ISO UTC text.
  - `0021_booking_links.sql` adds optional café and branch link names.
  - `0022_floor_3d.sql` adds each table's turn and features. Existing floors are read as one room in 3D, with the same table ids; they are stored that way once the owner saves the floor.
- `OPENAI_API_KEY` and `MAP_VISION_MODEL` are no longer read; remove them if set.
- API clients: `GET …/map` answers `{ room, items }` and `PUT …/map` takes `{ layout: { room, items } }`; `…/map/analyze` is gone. See `docs/openapi.yaml`.
  - `0019_virtual_cafe_phase_2.sql` adds table holds (a table and a trigger) and each room's door/window/counter layout. It also added a Virtual Cafe switch to `branch_settings`, which `0020_remove_virtual_cafe.sql` drops again.
- Sites deployments must set `SAAS_ADMIN_AUTH=oai-header` to keep the SaaS console.
- Set `SUBSCRIPTION_CARD_NUMBER` for subscription payments, and `PAYMENT_GATEWAY` and `ZARINPAL_MERCHANT_ID` for online deposits. Make one ZarinPal sandbox payment first.
- Cafés whose trial or paid period has already ended become past due on deploy, and their online booking pauses three days after the end date. Check the SaaS console first.
- Apply `0024_saas_sessions.sql` with the Worker: it adds the `saas_sessions` table of SaaS console sign-ins.
- Set `SAAS_OWNER_MOBILE` to the platform owner's mobile to sign in to the SaaS console by SMS on any host, Cloudflare Workers included. Until it is set, the console stays closed there.
- Apply `0025_subscription_pricing.sql` with the Worker: it adds each café's founding-price end and SMS credit, and marks transfers priced at the founding discount.
- **The subscription price changes:** 7,000,000 toman a month for the first branch and 5,600,000 for each further one, and a year for the price of 10 months. The founding discount (30% off for the first cafés to pay, 12 months) is off until `SUBSCRIPTION_FOUNDING_CAFES` is set; cafés that already have it keep it until it ends. Set the `SUBSCRIPTION_…` variables to keep other prices. Transfers already waiting keep the amount they were reported with.
- Apply `0026_online_subscription_payments.sql` with the Worker: it lets subscription payments be made online and be SMS packs.
- With `PAYMENT_GATEWAY` and `ZARINPAL_MERCHANT_ID` set, owners pay the subscription online and it is applied without review. Set `SMS_PACK_PRICE_RIALS` (and optionally `SMS_PACK_SIZE`, default 500) to sell SMS packs. Make one sandbox payment of each first.
- Booking messages are limited to 300 per active branch in 30 days (`SMS_MONTHLY_QUOTA_PER_BRANCH`, `0` for no limit); add credit for a café in the SaaS console.
- Optional: `SUBSCRIPTION_TRIAL_DAYS` (default 14) sets a new café's trial. Existing trials keep their end date.
- Apply `0027_menu_preorders.sql` with the Worker: it adds `menu_items` and `reservation_items`, and `branch_settings.preorder_enabled` (on). Customers see nothing new until a branch's menu is written.
- Apply `0029_no_show_deposits.sql` with the Worker: it adds `branch_settings.no_show_deposit` (off).
- Apply `0028_visit_reviews.sql` with the Worker: it adds `reviews` and `branch_settings.reviews_enabled` (off).
- To send the survey after a visit by SMS, register a Kavenegar template whose text links to `https://<your site>/r/%token` and set `KAVENEGAR_REVIEW_TEMPLATE`. Without it guests can rate a visit only from tracking.
- Apply `0023_cafe_visitors.sql` with the Worker: it adds the `cafe_visitors` table of visitors who say who they are on a café's page.
- Optional: `RATE_LIMIT_VISITORS_PER_IP_HOUR` (default 60) limits visits recorded from one address.
- Optional: `RATE_LIMIT_HOLDS_PER_IP_HOUR` (default 30) limits table holds. `VIRTUAL_CAFE` is no longer read; remove it if set.
- API clients: tracking lookup moved from `GET /api/reservations/<code>?mobile=…` to `POST /api/reservations/<code>` with `{mobile}`, and SMS `scheduledAt` is now a UTC instant.

### Added

- **Settling deposits with cafés.** Every café's deposits arrive in the platform's one gateway account. The console («تسویه با کافه‌ها») now shows what each café is owed, what was paid on and what belongs to bookings still to come, and records each transfer by its bank reference. The café's owner enters a Sheba and sees the same balance in the payments dialog. See [docs/payments.md](docs/payments.md#paying-the-cafés).
- **Refunds are sent by the platform.** A café's "refund" used to ask staff to return the money in a gateway panel they cannot open. It now records the refund, and the console lists it until the platform owner has sent it.
- **Deleting a guest's data** on request: the café's owner from the customer club, for that café, or the platform owner by mobile, for every café. Name, mobile, notes, messages and comments go; bookings, ratings and payment amounts stay without a person. Refused while a booking or refund is open. Known-guest counts in the reports drop accordingly.
- A daily backup of the whole database to R2, kept 30 days (the first of each month for six months). The console lists them, warns when one is late, and can make or download one ([docs/backups.md](docs/backups.md)).
- Terms (`/terms`) and privacy (`/privacy`) pages, linked from the sales page, café setup, the visitor's introduction and the booking form. `terms` and `privacy` can no longer be a café's link name.
- **A deposit from guests who do not come.** With «بیعانه از مشتری بدقول» in the deposit settings, a guest who missed two bookings in a row at the café must pay the deposit to book online, even where nobody else does; one visit clears it. The dashboard shows how many bookings a guest missed. Off by default.
- **Booking QR code and banners.** «QR و بنر رزرو» in the panel draws, for the branch on screen, an A4 poster to print, an Instagram story and a plain QR code, light or dark, with the café's own 3D front at dusk and a headline the owner can change; to download or, on a phone, share. The code holds the internal address, so it keeps working after the link name is changed.
- **A survey after the visit.** Where a branch turns it on («نظر مشتری‌ها» in the panel), a completed booking is followed by one SMS with a link to rate the visit from 1 to 5 stars and comment: half an hour later, never at night, at most once a month per guest, and counted in the SMS quota. Guests can also rate from tracking. Managers see the average, the count of each rating and every answer, with low ones marked and a link to call the guest, and tick the comments the booking page shows by first name. The average there counts every rating.
- **Menu and pre-order.** Owners and branch managers write each branch's menu under «منو و پیش‌سفارش»: items by section with prices, taken off sale with one tick, starting from a sample if they like. Customers can add items to their booking, priced on the server and paid at the café; the confirmation and tracking show them. The dashboard lists the day's pre-orders by time, for the barista too, without who booked. The 3D menu board shows the café's own coffees and drinks with prices. Pre-ordering can be switched off per branch.
- **Mizo is now Cafiew (کافیو)**, from café and view, with a new logo: an eye whose pupil is a coffee bean, with steam above it. The name and logo appear on the sales page, café pages, the staff panel, the SaaS console, payment descriptions and the browser tab; the logo files are in `brand/`. Internal names (the `mizo` database, cookies and stored keys) stay, so sessions and saved data carry over.
- The site without a café is now a sales page for café owners: features, how setup works, a price table, questions and answers, and a free-trial button on every section. Its prices, trial length, SMS allowance and founding places come from the server's settings (`GET /api/pricing`), so they follow the `SUBSCRIPTION_…` variables. Optional `SHOWCASE_CAFE` links an example café and `SUPPORT_PHONE` shows a support number.
- Owners pay the subscription online through ZarinPal, a month or a year, and it is extended at once when they return from the bank; card to card stays as a second way. They can also buy SMS packs online. The SaaS console lists the latest online payments.
- Subscription pricing: further branches at a discount, an optional founding price for the first cafés to pay, paying a year at once, and a monthly quota of booking messages per branch with credit the platform owner adds in the SaaS console. The owner's subscription dialog shows the fee line by line and the messages used; the SMS center shows the quota too.
- The SaaS console (`/saas-admin`) signs the platform owner in with a one-time code sent by SMS to `SAAS_OWNER_MOBILE`, so it works on any host. It was usable only on a host that signs users in itself (`SAAS_ADMIN_AUTH=oai-header`), and stayed closed on Cloudflare Workers, where no transfer could be approved. Sessions last 12 hours and have a sign-out button.
- The subscription's price per branch and the trial length are set with `SUBSCRIPTION_BRANCH_PRICE_RIALS` and `SUBSCRIPTION_TRIAL_DAYS`.
- The staff dashboard warns about guests still seated after their time: each card names the table, how long the guest has overstayed and the next booking coming to that table, red when it is due within 30 minutes, with a «میز آزاد شد» button that marks the guest completed. Until then the table shows as occupied and is not offered for a quick walk-in. `GET …/operations` answers these as `alerts`.
- Deposits through ZarinPal, verified on the server with the stored amount; refunds recorded from the payments dialog.
- Café subscriptions paid card to card to the platform and approved in the SaaS console. The subscription is required; an unpaid period gets 3 days of grace, then online booking pauses until payment.
- Staff sessions: last use, a device list, and signing out of every device. Deactivating a member ends their sessions.
- Per-IP limits on code verification and tracking.
- Browser tests with Playwright at desktop and phone size, run in CI.
- `docs/` with configuration, deployment, payments, architecture and testing guides, and `docs/openapi.yaml`, an OpenAPI 3.1 reference of every API route. A test fails when the routes and the reference disagree.
- `wrangler.toml` and `.env.example`.

### Added: the café's entrance and walking through it

- The booking page opens with a short film: the café's street at dusk, the café's name on a neon sign over the door, the doors opening, the camera flying in and up as the front walls sink into the floor plan. «رد شدن» or Escape skips it; it plays once per visit and never with reduced motion.
- «گشت در کافه» walks through the café in first person, under pendant lamps and fairy lights, with WASD or the arrow keys, dragging to look, or a joystick on touch screens. Tapping a table walks up to it and opens the booking panel; «نقشه‌ی کافه» or Escape goes back to the floor plan.
- The floor plan gains a menu board and fairy lights on its walls.
- The café looks real on devices with a GPU: oak parquet, plaster walls, wooden tables, upholstered seats, a marble bar, a brick façade and stone pavements, all drawn in code with no downloads; the light of a room reflected in them, soft shadows and shade under furniture, and rounded furniture edges. Devices without a GPU keep the plain look.
- With reduced motion, free tables glow steadily instead of pulsing and the pin stands still, so an idle floor plan is not redrawn.
- The entrance first shows the whole café from across the street, then comes down to its door. «گشت در کافه» likewise starts on the pavement in front of the café and walks in through the doors.
- Walking, a tap on the floor walks there, and a tap on the stair climbs it. The walker bumps into each chair and table top instead of passing through chairs, and fits between tables; walking up to a table goes round the others. A terrace's planters leave a way in, in line with the door. The walk in through the door can be skipped with a tap or Escape.
- Booked tables have guests sitting at them with their coffee, and a barista stands behind the bar. The bar has a lit pastry case, a till and, where there is room, a back counter with shelves of cups, jars and syrups. Paintings, a pink neon and shelves of books and plants hang on the walls.
- The front has lettering on its windows and an upper storey with lit, curtained windows and a balcony over the sign. A terrace gets a pergola with string lights, patio heaters and olive trees. The street has parked cars, a car passing, bicycles, a flower cart and people walking by.
- A spiral stair leads to an upper floor, for show: walking into it climbs to a room of café tables, most of them taken, a lounge by the windows and a bookcase. Its tables are not booked, and the floor plan and editor stay one floor. The stair stands in a free corner of the hall, or along a wall; a hall with no free spot, or smaller than 7 by 6 metres, has no upper floor.
- The menu board on the left wall is larger and lists coffees, hot drinks and cold drinks in three columns, each by its Persian and English name, without prices. Walking up to it and facing it offers «دیدن منو», and tapping the board does the same: the camera turns to the board and fills the screen with it, one column at a time on a phone, with arrows or a swipe between them. «بستن منو», Escape or a step turns back. The stair keeps clear of the board and of the space in front of it.
- A location board hangs on the hall's right wall, between two windows: a map of Iran with a pin on the café's town, the café's name, its address and its coordinates. Walking up to it and facing it offers «دیدن موقعیت», and tapping it does the same: the camera turns to it, and a bar under it shows the address with links that open the spot in Google Maps and OpenStreetMap. Every café shows a test address for now, Daneshjoo Boulevard in Gonbad-e Kavus (`TEST_LOCATION` in `web/src/floor3d/place.js`), with the pin on the town; the links search for that address. Owners cannot set their own yet.
- A café's page first asks the visitor's name and whether they come in as a woman or a man, once on each device, with a choice to come in without saying; «معرفی خودم» on the walking bar changes it. A host standing a few steps inside the door greets them by name («سلام سارا خانم!» or «سلام علی آقا!») in a speech bubble each time they walk in, and again when they walk up to the host. Each visit is stored in `cafe_visitors` (name, woman or man and a count of visits, recognised by a token kept on the device; no phone number or address) through `POST …/visitors`.
- People in the café are better shaped: women in a manteau fitted at the waist, with a headscarf framing the face or long hair, and a shoulder bag; passers-by on the street are women and men.

### Changed: the booking page is the café's 3D floor

- A café's page is an isometric 3D view of its floor. Customers choose the day, time and party on top, see free tables in green, booked ones in amber and unsuitable ones dimmed, filter by hall, VIP or terrace, open a table's schedule, features and alternatives, and book it in the side panel (a bottom sheet on phones). The table is held while they fill in the form, and a deposit is paid from the same panel.
- A list of tables does the same job for anyone who prefers it, and wherever the 3D view cannot run.
- Staff with map rights switch the view to «چینش کافه»: room and terrace size, six table types, a bar, plants and a VIP area, drag to move, turn, label, features, online booking on or off per table, JSON export and import, and one «ذخیره و انتشار».
- three.js is in its own bundle, `/floor3d.js`, loaded only on a café's page; the scene draws on demand and drops shadows without a GPU.
- The operations dashboard's quick table control is a grid of table cards.

### Removed

- The booking card, the 2D table map and booking dialogs, and the 2D map editor with its photo tracing, OpenAI floor-plan analysis, separate indoor and outdoor areas, door/window/counter walls and drafts.

### Added: booking links per branch

- Each branch has its own booking link, `/<café>/<branch>`. The owner names the café and each branch in the branches panel, for example `/lamiz/vanak`, and copies a branch's link from its card. Without names the links use the internal slugs.
- Customers of a café with several open branches can switch branch on the booking page; before, they always got the first one.
- Old `/?cafe=<slug>` links keep working and show the readable link. After a ZarinPal payment, the customer returns to the reservation's own branch link.
- `PATCH /api/cafe/link` sets the café's link name; branches take `link` when created or edited.

### Added: table holds

- The chosen table is held for 5 minutes while the customer fills in the booking form. Nobody else can hold or book it meanwhile (a conditional insert and a database trigger), the form shows a countdown, and going back releases it. Staff walk-ins respect holds too.
- `app.js` and the SaaS console's script are minified.
- A booking refused with `409` now refreshes availability and the map, and clears the taken table.
- Fixed: saving settings returned only stored fields, so the page lost `onlineBookingPaused` and the payment mode until it reloaded.

### Changed

- The API runs on Hono with auth middleware; public endpoints validate their body with `zod/mini`. Unsupported methods answer `405`, a malformed body `400 invalid_json`, and unexpected failures `500 internal_error`.
- Every stored instant is ISO-8601 UTC text, and the panel shows times on Tehran's clock.
- Frontend markup is built only with the escaping `html` tag; ESLint forbids `innerHTML` and its relatives.
- The SaaS console is an ES module (`web/src/saas-console.js`) bundled like the main page, with the same escaping, linting and type checks. Its per-branch price comes from the server instead of being written into the page, and transfer times are shown in the Persian calendar on Tehran's clock.
- Stylesheets are split by feature; `!important` is gone outside `prefers-reduced-motion`, and lint rejects it.
- Assets carry content hashes and are cached as immutable; the Vazirmatn font is self-hosted; pages send a CSP, `Permissions-Policy` and HSTS.
- The whole Worker and frontend are type-checked with `strictNullChecks`; API answers kept by the page are typed in `web/src/types.d.ts`, and element lookups are typed from `web/index.html`.
- A café's page shows only its own data; without a café the page introduces Mizo.
- Background work also runs on café API requests, for hosts without a cron.

### Fixed

- The «بازگشت» and close buttons of the panel's dialogs did nothing; only Esc closed them. They work again and return to the dialog before.
- The day shown at the top of the dashboard was white on white.
- On a slow connection, moving on to the next field of the booking form before the table's hold was answered sent a second hold, which the customer's own first one refused: the form disappeared as if the table were taken. Holds now go one at a time, and a booking waits for the one on its way.
- A café closing at or after midnight (for example 16:00 to 01:00) showed no bookable times at all; it now takes bookings until it closes, and the schedule marks such days «بسته‌شدن بعد از نیمه‌شب». The schedule lists the week from Saturday.
- After midnight the staff dashboard shows a table taken by last night's late booking as occupied.
- The staff list of a day left out a booking at 23:59.
- Customers could cancel a booking from the tracking page after its time had passed; staff decide then.
- A walk-in or a booking made less than the reminder time ahead got a reminder SMS straight after its confirmation, and a reminder could go to a guest who had already arrived.
- A table set «نظافت» or «غیرفعال» on the dashboard was closed to bookings on every future day too, until someone set it back; now it is closed for today only. Its card on the dashboard says so.
- Adding a closure over days that already had bookings gave no sign of them. The schedule now shows, for each closure, how many bookings fall inside it, and saving says to call those guests.
- A booking whose deposit was overdue could still block a table hold or a staff booking until the floor was reloaded.

- Tables too big for the party no longer turn see-through on the floor plan: they stay solid, with a grey ring and a dimmed label.
- The SaaS console trusted an identity header that any client could send.
- Handler failures that escaped error handling.
- The SMS panel showed send times in UTC, and instants were dated by the UTC day.
- Dialogs whose late-loading data overwrote edits.
- The map editor had a second, always-hidden "back" button for phones; it is removed, and a browser test checks the visible one at every size, including the question about unpublished changes.

### Security

- The tracking lookup no longer puts the customer's mobile in the URL.

## Stage 1 foundations

### Upgrade

- Apply `0014_rate_limits.sql`. It only adds the `rate_limits` table.

### Added

- Abuse protection: per-IP limits on sign-in codes, café setup and public booking; a cap on active bookings per mobile; a daily SMS budget per café. See [docs/configuration.md](docs/configuration.md#abuse-protection).

### Changed

- The Worker is split into domain modules under `worker/src` and the frontend into ES modules under `web/src`, both bundled with esbuild.
- Sources are formatted with Prettier.

## Large floors

### Upgrade

- Apply `0013_area_dimensions.sql`. It adds a width and height to each area, defaulting to the old fixed size.

### Added

- Each area has its own dimensions, and large floors pan and zoom in the editor, the booking page and the live floor.

## Tenant and booking integrity

### Upgrade

- Back up, review overlapping active reservations, then apply migrations through `0012_tenant_booking_integrity.sql`. Pending sign-in codes are invalidated; cafés, reservations and sessions are kept.
- A café without staff needs its verified owner's mobile added to `staff_members` by an administrative migration.
- Give customers and staff each café's own URL, `/?cafe=<slug>`.

### Changed

- Every booking page uses `/?cafe=<slug>`; `/` no longer picks the last-created café. `DEFAULT_CAFE_SLUG` can choose one café for `/`.
- `/?new=1` creates a café, and setup records the owner's mobile with the café, its branch and map. Only invited mobiles sign in afterwards; the first visitor can no longer claim a café.
- Sign-in codes are bound to their café and used once. Staff APIs check both café and branch.
- Database triggers reject overlapping reservations, buffer time included, at any start time.
- Dates, opening hours, table status and indoor/outdoor visibility are checked on the server. Moving a reservation onto a taken interval keeps it where it was.
- Payment, cancellation and refund are conditional writes: a cancelled reservation cannot be paid, and repeated requests record nothing twice.
- Demo mode is explicit (`DEMO_MODE=true`). Without it, missing SMS configuration is an error instead of showing the code.
