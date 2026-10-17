# SAREE3 · سريع

> بدك وقتك ما يضيع؟ ما إلك إلا سريع

Point-to-point courier logistics for Lebanon: **pick-up & drop-off**, **store / restaurant orders**, and the **urgent moto ride** (مشوار موتو مستعجل, service type `URGENT`): a motorcycle captain picks up one person and drives them to their destination. Rides have no goods value, no recipient and no parcel photos, only motorcycle captains receive them, and shops can't book them.
SAREE3 doesn't sell anything. It works like Toters, minus the marketplace.

One Expo codebase, four portals picked by role at login:

| Portal | Platforms | What it does |
| --- | --- | --- |
| **Client** | iOS · Android | Pin pickup/drop-off on the map or pick a saved place, book now or for later, see the price breakdown, pay with Cash, Whish or OMT, track the driver live, repeat a past order, cancel with a reason, rate and tip, reach WhatsApp support |
| **Driver** | Android (iOS works too) | Online/offline switch, same-area dispatch alerts with a 30-second countdown, Google Maps/Waze links for turn-by-turn, a status slider, photo/video proof of delivery, an offline queue for when the signal drops, wallet and credit limit |
| **Company / restaurant / snack** | iOS · Android · Web | Request a captain for its own customers, see today's deliveries live, monthly statement of account (deliveries, fees owed, cash collected, balance), emailed on the 1st |
| **Admin** | Web (also runs on a tablet) | Live fleet map, orders and payment checks, drivers (approve, block, credit, settle), zone pricing, promo codes, push campaigns, daily reports and CSV export, and an admin trail of every hand-made change |

---

## Tech stack

- **Expo SDK 57** · React Native 0.86 · TypeScript · **expo-router** (file-based routes)
- **NativeWind 4** (Tailwind) with brand tokens taken from the logo: `brand` yellow `#F9C521` and `navy` blue `#102F70`. Yellow is a fill colour — white on it is 1.6:1, so anything sitting on yellow uses `navy-deep` text, and brand-coloured text on a light surface uses `brand-ink` `#8A6400` (5.4:1).
- **Supabase**: Postgres with Row Level Security, Realtime, Storage, Edge Functions, pg_cron and pg_net
- **MapLibre** drawing **OpenStreetMap** — `@maplibre/maplibre-react-native` on the phones, `maplibre-gl` on the web. Open source, no map key, no billing account. Place search and reverse geocoding use **Photon** (OpenStreetMap data), with the phone's own geocoder first.
- **expo-location** background task for driver GPS, **expo-notifications** (Expo Push) for alerts
- Hand-written Arabic/English dictionaries. RTL is applied with `I18nManager` on native and `dir="rtl"` on web.

## Project structure

```
app/
  _layout.tsx            providers, gesture root, notification tap routing
  index.tsx              role router → /client | /driver | /merchant | /admin
  auth/                  sign-in (email + password) · sign-up (client / driver / company cards) · reset · onboarding · pending
  client/                index (map picker) · addresses (my places) · new-order · track/[id] · orders · search · assistant · settings
  driver/                index (online + dispatch modal) · job/[id] · log-order (shop counter) · wallet · history · settings
  merchant/              index (request captain + live orders) · statement (monthly) · settings
  admin/                 index (live map) · orders · drivers · merchants · pricing · promos · broadcasts · reports · audit · whatsapp
src/
  components/            AppMap (.tsx native / .web.tsx), SlideToConfirm, IncomingOrderModal,
                         PaymentPicker, PriceBreakdown, RateOrder, ServicePicker, admin shell, ui kit
  hooks/                 useLiveOrder (client tracking), useIncomingOffers (driver dispatch)
  lib/                   supabase, basemap, geocode, addresses, reorder, offline-queue, id,
                         location-task, notifications, uploads, deeplinks, geo, format
  i18n/                  ar.ts · en.ts
  providers/             AuthProvider (session/profile/driver/settings), LanguageProvider (RTL)
  types/db.ts            row types
supabase/
  migrations/            0001 schema · 0002 logic + RLS + storage · 0003 zones seed · 0004 dispatch triggers + cron · 0005 account deletion · 0006 merchants + billing · 0007 WhatsApp · 0008 new API keys · 0009 moto rides · 0010 booking on WhatsApp · 0011 search + assistant · 0012 saved addresses, scheduling, safety + audit
  functions/             dispatch-order · notify-status · broadcast · delete-account · send-statements
                         wa-webhook (WhatsApp agent) · wa-notify · order-chat · wa-admin-reply · assistant (in-app voice)
                         _shared/{expo-push,whatsapp,wa-templates,keys,transcribe}.ts
assets/                  icon, adaptive icon, splash, intro.mp4 (blue + yellow scooter logo)
```

---

## How the business rules work

### Pricing (all in LBP, editable in Admin → Pricing & zones)

The server (`quote_order`) is the only place prices are calculated. The app shows the same function's result as a preview, and the price is recalculated when the order is saved.

| Trip | Rule | Example |
| --- | --- | --- |
| Beirut ↔ Beirut | **Flat 300,000** | Hamra → Achrafieh = 300,000 (≈ $3.35) |
| Beirut ↔ Greater Beirut | Flat 450,000 | Hamra → Hazmieh = 450,000 (≈ $5) |
| Anything further | 300,000 base (first 5 km) + 20,000/km for the next 30 km + 15,000/km after that, rounded up to 50,000 | Hamra → Jounieh ≈ 650,000 · → Saida ≈ 1,150,000 · → Tripoli ≈ 1,750,000 |
| Zone override | Admin can set a flat price on any zone | — |

Other knobs: urgent moto ride extra (default 0, so a ride costs the same as a delivery), store-order surcharge, night surcharge (%), USD display rate, and road-distance factor. The distance is straight-line × 1.3 so it works without a paid Directions API.

For comparison, the Transport Ministry's official fares (May 2024) were 150,000 for a shared "service" and 600,000 for a private taxi inside Beirut. Local couriers charge about $3 inside Beirut, about $5 for Greater Beirut, and $5–7 nationwide.

### Launch offer: 2nd order free
After a client's **first completed** order, the delivery fee on their next order is 0 (`discount_reason = SECOND_ORDER_FREE`). The driver is still paid in full, and SAREE3 absorbs the discount. You can switch this off in Pricing.

### Payments
- **Cash on delivery**: the driver collects the total.
- **Whish Money / OMT Pay**: the customer must enter their wallet phone number. SAREE3 requests the payment from that number to the business number (81865658), then an admin marks it paid in Admin → Orders.
- **Required fields** (checked in the app and again in the database): pickup, drop-off, item description, goods value (USD or LBP, 0 allowed), recipient name and phone, store name for store orders, payment method, and the wallet number for Whish/OMT.
- Every order card shows the payment type and **goods + fee**, e.g. `COD · $30 goods + 300,000 LBP fee`.

### Driver wallet & credit limit (75% driver / 25% SAREE3)
Each completed order writes one ledger line: `amount = what the driver is owed − what the driver physically collected`.

| Case | Wallet effect |
| --- | --- |
| Cash order, 300,000 fee | −75,000 (driver keeps the cash, owes the 25% commission) |
| Whish/OMT order, 300,000 fee | +225,000 (SAREE3 received the money and owes the driver 75%) |
| Store order paid electronically | + item cost the driver paid at the shop |
| Free 2nd order paid cash | +driver share (SAREE3 subsidises it) |
| Tip | cash: recorded only · Whish/OMT: credited to the driver |

- **Credit limit** defaults to 8,950,000 LBP (≈ $100). When a driver owes that much, they're **auto-blocked** and knocked offline. Recording a settlement unblocks them automatically.
- **Smart filtering:** cash store orders only go to drivers whose remaining credit covers the item price. Everyone else still gets normal deliveries.
- **Low ratings:** drivers averaging below 3.5 after 10 ratings are auto-blocked. Admins can block or unblock anyone manually.

### Dispatch ("a Hamra driver gets Hamra orders")
1. Every online driver's GPS is saved about every 5–10 s. A trigger tags which **zone** they're in (46 seeded zones: Hamra, Achrafieh, Dahieh, Jounieh, Saida…).
2. A new order fires the `dispatch-order` edge function (pg_net trigger). **Round 0** goes to drivers in the same zone as the pickup, or within 2 km.
3. Each driver gets a **high-priority push** plus a realtime alert with a **30-second** countdown.
4. If nobody accepts, pg_cron re-dispatches every minute at 5 km, then 10 km, then 25 km.
5. `accept_order` is atomic: first tap wins, and the other offers expire.
6. Drivers who are blocked, over their limit, busy or offline for more than 3 minutes are skipped.

### The opening
The logo animation (`assets/intro.mp4`, 6 seconds) plays **once**, the first time a phone opens the app, and never again — a courier app is opened in a hurry. `BrandIntro` remembers it in AsyncStorage, a tap skips it, and it gives up after 8 seconds if the video fails, so it can never trap anyone on a blue screen. The website does the same on its first visit (`intro.mp4` with an `intro.webm` fallback, muted because browsers refuse to autoplay sound).

### Order lifecycle
`SCHEDULED → PENDING → ASSIGNED → (arrived) → PICKED_UP → COMPLETED` (or `CANCELLED`).
`SCHEDULED` is an order booked for later: it is priced and accepted, but no captain is pinged until pg_cron releases it `schedule_lead_minutes` before its time (default 10). Everything else starts at `PENDING`.
A photo or ≤15 s video is required at pickup and at drop-off. The client gets a push at every step.

### My places (saved addresses)
A pin gets a captain to the building; the floor, the flat and "across from the pharmacy" get him to the door. A customer saves a place once — name, kind (home / work / other), street, building, floor, flat, landmark, notes for the captain, and who receives there — and then picks it with one tap on the map screen. The list sorts itself: favourites first, then whatever is actually used. Addresses are the customer's own: RLS means nobody else can read or write them, and the tests prove it.

### Booking for later
On the order screen: **Now** or **Later**. Later is a day plus a half-hour slot — no calendar widget, so it behaves the same on Android, iPhone and web. The order is priced and accepted immediately and sits in `SCHEDULED`; `pg_cron` releases it to `PENDING` and pings captains `schedule_lead_minutes` before the time (default 10). The database refuses a time that is too soon (`schedule_min_minutes`, default 30) or too far ahead (`schedule_max_days`, default 7), and the whole feature can be switched off with `scheduling_enabled`. All four knobs live in `app_settings`.

### One tap, one order
Every order screen makes a `client_request_id` when it opens and sends it with the order. A unique index on `(client_id, client_request_id)` means a double tap — or a retry after a dropped connection — can't create a second order; the app notices the collision and opens the order that already exists.

### When the signal drops
A captain in a car park taps "delivered" and the request fails. Rather than leaving him to tap again (two deliveries recorded) or forget (an order stuck at picked-up), the step is written to the phone and sent when the signal returns, in the order it happened. Proof photos wait with it. Replays are safe because `advance_order` refuses a step that already happened, and the queue treats that refusal as "already done". A small navy line at the top of the captain's screens says how many steps are still waiting.

### Cancelling, with a reason
The customer can cancel while the order is `SCHEDULED`, `PENDING` or `ASSIGNED`, and picks a reason: changed my mind, taking too long, wrong address, found another way, by mistake, something else. Once a captain has picked up, the app stops offering to cancel and sends the customer to WhatsApp instead. The reason is stored on the order — that's how we find out whether captains are slow in one particular area.

### Send it again
Any finished or cancelled order has a **Send this again** button. It reopens the order screen with the old details filled in, and quotes the price fresh — a trip that cost 300,000 in March is never silently charged at March's rate.

### Admin trail
Every change an admin makes by hand to an order (status, fee, payment, assigned captain) or to a captain (blocked, approved, credit limit) is recorded with who did it, what the value was before and after, and — when the admin screen passes one — why. The dispatcher, the cron jobs and the edge functions run as the service role and are deliberately not recorded: their work is already in the order's own timestamps. Admins read the trail at **Admin → Admin trail**; nobody can write to it from the app.

---

## Accounts & sign-up

- Sign-in is **email + password** (Supabase Auth). A 6-digit email code confirms new accounts and resets passwords, so the Supabase email templates **Confirm signup** and **Reset password** must show `{{ .Token }}`.
- The sign-up screen offers three account types, saved in `profiles.role` by the `handle_new_user` trigger:
  - **Client**: full name, email, phone, password.
  - **Driver**: full name, email, phone, vehicle (motorcycle/car), plate, password, plus optional ID/licence/registration uploads (`driver-docs` bucket). Needs admin approval before going online.
  - **Company / restaurant / snack**: business name, contact person, official email (for invoices), phone, detailed address + map pin, password. Needs admin approval before requesting deliveries.
- Nobody can make themselves admin: `account_type` only accepts client, driver or company.

## Shops & monthly billing (B2B)

- A shop order records the sender shop (`merchant_id`), the customer's address and phone, the **invoice value** the captain collects in cash (0 if prepaid), and the delivery fee. `billing_mode = MERCHANT_ACCOUNT` means the fee goes on the monthly statement, not to the end customer.
- Orders come from the **shop portal**, from **Admin**, or are **logged by a captain at the counter** (`driver_log_merchant_order`, assigned to him straight away).
- `merchant_statement(shop, month)` returns deliveries, delivery fees, cash collected, and **balance = cash collected − fees**. Positive: SAREE3 pays the shop. Negative: the shop pays SAREE3.
- Admin → **Shops & statements**: approve shops, set a fixed fee per shop, see every statement for a month, export CSV.
- `send-statements` edge function (pg_cron, 1st of each month) emails each shop its statement through Resend (`RESEND_API_KEY`, `STATEMENT_FROM_EMAIL`).

## WhatsApp agent, private numbers & offers

| Number | Used for |
|---|---|
| **81 865 658** | The SAREE3 number for everything: WhatsApp agent on the Cloud API (order updates, AI replies, captain messages, offers), in-app WhatsApp button, social media, Whish / OMT payments |
| **70 358 880** | A person: customer & recipient support (WhatsApp Business app). The agent hands customers over here |
| **76 358 880** | A person: dispatch line for captains and shops (WhatsApp Business app). Pending/driver/shop support buttons open it |

All three are editable in Admin → Pricing & settings.

- **Drivers never see a phone number.** On insert, `recipient_phone` and `payer_wallet_phone` move to `order_private` (sender, shop and admins only) and the order row keeps `•••• 456`. The "counterpart" profile policy is gone; screens use `order_people()` for first names.
- **Captain ↔ recipient relay.** The job screen has quick replies ("I've arrived", "Can't find the address"…) and free text → `send_order_message()` → `order-chat` sends it to the recipient on WhatsApp (text inside the 24-hour window, `saree3_captain_message` template outside) and pushes the sender. Recipient replies and shared locations come back through `wa-webhook` and push the captain.
- **Recipient updates.** `wa-notify` sends utility templates on ASSIGNED, PICKED_UP (amount due), COMPLETED (asks once about offers) and CANCELLED, each with a link to `website/track.html?t=<tracking_token>` (public, 7 days, `public_track()`).
- **Contacts & consent.** Every recipient and every person who writes is saved in `contacts`. Offers go **only** to `marketing_opt_in = true`: they replied «نعم»/YES to the delivered message, sent «عروض»/OFFERS, said yes to the agent, or turned it on in the app (sign-up or Settings). «وقف»/STOP sets `opted_out_at` and nothing business-initiated is sent again.
- **AI agent** (`wa-webhook`, Claude Haiku 4.5 by default) — *SAREE3 AI Operations & Dispatch Assistant*, for people who don't use apps, prefer chatting, or send voice notes. Answers in Lebanese Arabic, Arabizi or English.
  - **Voice notes** are transcribed with OpenAI (`gpt-transcribe`) and handled like typed messages.
  - **Books on WhatsApp:** pulls out pickup, drop-off, item and payment → `quote_trip` (same prices as the app via `wa_quote` → `quote_order`, plus captains online nearby and a rough arrival time) → asks "Would you like me to confirm this order?" (in Arabic: «هل تودّ تأكيد الطلب؟») → `book_order` (`wa_book`) only after a clear yes to a price already sent. Customers without an account get a guest client account. Outside Greater Beirut a location pin is required. Max 3 open WhatsApp orders per number. Status updates and captain messages come back in the chat.
  - **Companies:** `save_business_lead` (table `business_leads`) and hand-off to the captains & shops line.
  - **Calls:** the number can't take calls, so `send_call_card` sends a tap-to-call card for 70 358 880 (customers) or 76 358 880 (captains & shops).
  - Also `relay_to_captain`, `set_offers_subscription`, `stop_all_messages`, `handoff_to_human`. Every reply is logged with its triage (intent, places, distance, fare) in `wa_messages.meta` and shown in Admin → WhatsApp.
- **Admin → WhatsApp inbox:** contacts, consent counts, conversations in real time, "take over" (pauses the AI 12 h) and replies within 24 h.
- **Admin → Notifications:** one form sends the push to app users and, if ticked, the `saree3_offer` template to subscribed contacts, capped by `wa_daily_marketing_limit` (Meta starts new accounts at 250 people / 24 h).

### Talking to the app, and searching in it

- **Voice assistant** (`assistant` edge function + `app/client/assistant.tsx`): the customer taps the mic, speaks in Arabic, Arabizi or English, and the recording goes to OpenAI for transcription and then to Claude with the same prices and their own orders as context. It answers in one or two short sentences (read out loud with `expo-speech`) and returns one action: usually `NEW_ORDER`, which opens the order screen already filled in — the customer still sees the price and taps Confirm, so the assistant can never book by itself. It can also open an order, the orders list, settings, a search, or WhatsApp support. Typing works the same way.
- **Voice shortcuts**: "Hey Siri, open Saree3" and "Hey Google, open Saree3" work once the app is installed. `saree3://client/assistant` (and `saree3://client/assistant?listen=1`, which starts listening) can be added as a Siri Shortcut or a Google routine with any phrase; the assistant screen shows the link and the steps. A true always-listening wake word is not possible for a third-party app.
- **Search** (`app_search` RPC + `app/client/search.tsx`): one box over the customer's own orders (reference, address, area, recipient, contents), the 46 areas, and approved shops (name and area only — never a phone or email). Arabic is folded (أ إ آ → ا, ة → ه, diacritics removed), so «الحمرا», «الحمراء» and "hamra" all match. Service words ("moto", "مشوار", "ابعت") and the help topics in `src/i18n` are matched in the app, and anything with no result offers the assistant.

Templates to create in WhatsApp Manager are in `supabase/functions/_shared/wa-templates.ts` (names, categories, Arabic + English text).
Secrets: `WA_TOKEN`, `WA_PHONE_NUMBER_ID`, `WA_APP_SECRET`, `WA_VERIFY_TOKEN`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` (voice notes) (optional `ANTHROPIC_MODEL`, `OPENAI_TRANSCRIBE_MODEL`, `WA_GRAPH_VERSION`, `WA_GUEST_EMAIL_DOMAIN`).
Webhook URL: `https://<ref>.supabase.co/functions/v1/wa-webhook`, subscribed to `messages`.

## Store readiness (added for publishing)

- **In-app account deletion**: Settings → Delete my account, handled by the `delete-account` edge function. Orders are kept without personal data. Blocked while an order is active or a driver's wallet isn't settled.
- **Web deletion page** writes to `deletion_requests`.
- **Background-location disclosure** appears before the Android/iOS permission prompt when a driver first goes online.
- **`website/`**: home, privacy, terms, support and delete-account pages (Arabic + English). Deploy to your domain root.
- **`store-assets/`**: Play Store icon 512×512 and feature graphic 1024×500.
- **`public/_redirects`**: SPA fallback so the admin panel's routes work on Netlify.
- `ios.config.usesNonExemptEncryption: false`, `android.googleServicesFile`, and blocked broad media permissions.
- Store reviewers sign in with email + password test accounts you create in advance (one client, one approved driver, one approved shop).

The full click-by-click publishing checklist is in the "SAREE3 Publishing Guide" page.

## Setup

### 1. Install
```bash
npm install          # .npmrc sets legacy-peer-deps
cp .env.example .env # fill in the keys below
```

### 2. Supabase
1. Create a project at supabase.com (region: Frankfurt `eu-central-1` is closest to Beirut).
2. **Authentication → Sign In / Providers → Email**: keep it enabled with *Confirm email* on. Add a custom SMTP sender (for example Resend) under Authentication → Emails, and put `{{ .Token }}` in the *Confirm signup* and *Reset password* templates.
3. **Database → Extensions**: enable `pg_net` and `pg_cron`.
4. Push the schema:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push
   ```
5. Store the secrets the dispatch trigger needs (SQL editor):
   ```sql
   select vault.create_secret('https://<ref>.supabase.co/functions/v1', 'functions_url');
   select vault.create_secret('<sb_secret_… key, or the legacy service_role key>', 'secret_key');
   ```
6. Deploy the edge functions: `npm run functions:deploy`
7. Make yourself admin after signing up once:
   ```sql
   update profiles set role = 'admin' where email = 'your-saree3-gmail@gmail.com';
   ```

### 3. Maps
Nothing to do to start: the map is MapLibre drawing OpenStreetMap, with no key and no account.

Before launch, set `EXPO_PUBLIC_MAP_STYLE_URL` (or `EXPO_PUBLIC_MAP_TILES_URL`) in `.env` to a tile source that allows an app's traffic — a provider's free tier, or our own tile server. The public OpenStreetMap tile server is for development only; its [usage policy](https://operations.osmfoundation.org/policies/tiles/) doesn't cover a busy app. Whichever source you use, the "© OpenStreetMap" credit stays on the map — that's the licence, not decoration.

Place search is the same story: `EXPO_PUBLIC_GEOCODER_URL` points at a [Photon](https://github.com/komoot/photon) instance and defaults to the public one.

### 4. Push notifications
```bash
npm i -g eas-cli && eas init   # copy the projectId into EAS_PROJECT_ID
eas credentials                # upload FCM v1 key (Android) + APNs key (iOS)
```

### 5. Run
Background location, push and MapLibre need a **development build**, not Expo Go:
```bash
eas build --profile development --platform android
npx expo start --dev-client
```
Admin panel in the browser: `npx expo start --web` → `/admin`.
To deploy it: `npx expo export --platform web` and upload `dist/` to Vercel, Netlify or Cloudflare Pages with a SPA fallback to `index.html`.

### 6. Store release
```bash
eas build --profile production --platform all
eas submit --platform android   # listing name: "Saree3 - سريع"
eas submit --platform ios
```
Google Play requires a **background location declaration** (a video showing the driver online toggle) and a privacy policy URL.

---

## What's verified
- `npm test` passes: TypeScript, the string check and the database tests.
- `npm run i18n:check` compares every `t('…')` in the app against both dictionaries. It was added after a screen shipped showing raw keys (`admin.audit.title`) instead of Arabic — that class of bug can't come back silently now.
- The Android JS bundle and the web bundle both build (`expo export`).
- The migrations ran on Postgres 18 (PGlite) via `npm run db:test`, and the end-to-end test covered: role guard, zone pricing, driver approval, same-zone dispatch, offer expiry, accept, proof required, cash/Whish wallet maths, 2nd-order-free, promo codes, credit-limit auto-block and unblock, RLS isolation, storage policies, the daily report, moto rides, WhatsApp booking (same price as the app, pins, confirmation, limits), the one-box search, saved addresses (including that another customer can't read or write them), booking for later (too soon, too far, not dispatched early, released on time), the double-tap guard, cancelling with a reason, reorder, and the admin trail.

### Not verified here (no keys, no phone, no network in the build environment)
- The map drawing real tiles, and place search: the build environment can't reach `tile.openstreetmap.org` or the geocoder, so both were written against the published APIs and compiled, not seen on screen. First thing to check on a real device.
- WhatsApp Cloud API, OpenAI transcription and the Anthropic assistant — all need live keys.
- Background location and push on a real phone.

## Not built yet / next steps
- **Whish / OMT API**: payments are checked by hand for now. Ask Whish and OMT whether they offer a merchant API you can connect to, and automate this once you have access.
- **Road-accurate routes**: add the Google Directions or Routes API for real route polylines and ETAs. The app currently uses a straight line × 1.3.
- **Toters-style extras** worth adding next: in-app VoIP calls, loyalty points, and a referral code for each client. (Saved addresses, scheduled deliveries, reorder and cancel-with-a-reason are done.)
- **Our own tile and geocoding servers**, once traffic justifies it — see *Maps* above.
- **Real device testing**: NativeWind 4 on RN 0.86 bundles cleanly, but test on real Android phones (especially low-end ones) before launch.
- Regenerate `src/types/db.ts` with `supabase gen types typescript` once the project is live.
