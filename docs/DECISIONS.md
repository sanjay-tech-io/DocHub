# Decisions and obligations for later phases

Agreed with the owner when the Phase 1 plan was approved (16 December 2026). These add to
`CLAUDE.md`. Read this file before starting any phase.

## Design

- A `document_files` table holds one row per stored object (original, automatic preview, seller
  preview, sample). Public endpoints must never select an `ORIGINAL` row.
- A download grant token gives nothing by itself: every download also requires the order to be
  `PAID`.
- A full refund of the paying payment makes the order `REFUNDED`. A partial refund is recorded on
  the payment and the order stays `PAID`.
- The original file cannot change once a document has orders. Upload a new document instead and
  archive the old one.
- A retry of a webhook event that failed is processed again, not discarded as a duplicate.

## Requirements still to implement

The Phase 1 schema supports all of these and enforces part of them. The behaviour is not written yet.

| #   | Requirement                                                                                                                   | Database enforces                                                                            | Still to write                                                                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | Recover stuck conversions using `preview_started_at`; mark `FAILED` after a maximum number of attempts                        | One `PROCESSING` row at a time; it must have a start time; `FAILED` needs a reason           | Phase 2: recovery step in the conversion job. The stale threshold must be longer than the conversion time limit |
| 2   | An order becomes `REFUNDED` only when `paid_payment_id` is fully refunded                                                     | Yes, by trigger                                                                              | Phase 3: refund handling                                                                                        |
| 3   | Payment status never moves backwards; a refund arriving before the capture is handled and never lost                          | Order `CREATED < FAILED < AUTHORIZED < CAPTURED < REFUNDED`; refunded amount never decreases | Phase 3: see below                                                                                              |
| 4   | Retry failed download emails                                                                                                  | Columns `download_email_*` and an index on unsent ones                                       | Phase 4: sender and retry job. Scrub addresses out of `download_email_last_error`                               |
| 5   | Reprocess webhook events left `RECEIVED` after a crash                                                                        | Unprocessed events cannot be deleted; finished ones cannot reopen                            | Phase 4: job that picks up `RECEIVED` and `FAILED` rows with `FOR UPDATE SKIP LOCKED`                           |
| 6   | Run row lock tests on a separate Supabase project (a free one is enough), never the main database, before Phase 3 is complete |                                                                                              | Phase 3. Use a separate `TEST_DATABASE_URL` and refuse to run if it matches `DATABASE_URL` or `DIRECT_URL`      |
| 7   | Measure LibreOffice memory on large Word, Excel and PowerPoint files before the owner picks a Render instance                 |                                                                                              | Run `backend/scripts/measure-lo-memory.mjs` in the Docker image (needs Docker)                                  |

### Phase 3 notes on payment events

- The triggers are a backstop: they raise an error. The service must compare statuses under the row
  lock and ignore a stale event, or the webhook would fail and be retried forever.
- A refund event carries the payment entity. Store the payment directly as `REFUNDED` (or `CAPTURED`
  with a refunded amount), with `captured_at` set if Razorpay says it was captured. Then apply
  `PAID` followed by `REFUNDED` to the order in one transaction.
- If a refund refers to an order or payment that cannot be found yet, keep the webhook event
  unprocessed and retry. Never mark it `IGNORED`.
- Razorpay can authorise a failed payment late, which is why `FAILED` ranks below `AUTHORIZED`.

## Platform (17 December 2026)

- The owner moved from Neon and Cloudflare R2 to Supabase: Postgres through the session pooler
  (port 5432) and a private Storage bucket `docstore-private` through the S3-compatible endpoint.
- Only the backend touches the database and the bucket. Every table has RLS enabled and no policies.
  The S3 keys bypass RLS, so they live only in the backend environment.
- Session mode, not transaction mode (6543), so row locks, advisory locks and prepared statements
  behave as the payment code expects.
- Upload limit: 50 MB (`MAX_UPLOAD_BYTES`, bucket limit and plan limit all agree).

## Deployment (Phase 5)

- Set `TRUST_PROXY` for Render and confirm in the logs that `req.ip` is the buyer's address. Until
  then rate limiting may treat all buyers as one client. Fastify ignores a plain hop count.
- Run `npm run db:migrate` (with `DIRECT_URL`) as the pre-deploy step.
- Use `/health` as the Render health check, not `/ready`, so health polling does not keep the
  database awake.

## Phase 2 decisions (17 December 2026)

- **Previews are WebP images rendered from page 1**, never a copied PDF page. Multi-page documents
  get page 1 at reduced size. A one-page document and every image get a cropped, watermarked image.
  Rendering runs in a worker thread with a time limit and memory limit, never on the API's event loop.
- **Seller previews and samples are validated** like originals: real type from content, extension
  must match, size caps. A seller preview must be an image and is re-encoded to WebP. A sample is
  always served as an attachment and may not be byte-identical to the original.
- **Uploads go from the browser to storage** with a signed PUT URL into `tmp/`. Only a logged-in
  admin can request one. The signed size is fixed. `complete` streams the object to check the real
  size and type, then copies it to `originals/` and deletes the temporary object. Nothing under
  `tmp/` is ever served. Whether Supabase's S3 endpoint answers browser CORS preflight is unconfirmed;
  `npm run check:services` tests it, and the bucket may need a CORS rule if it fails.
- **Cleanup never lists the bucket.** Every object the server writes or signs is first recorded in the
  `uploads` table. The sweeper deletes only recorded objects that never became a `document_files`
  row. Use a separate bucket for development and production; the bucket also holds a marker object
  and the server refuses to start against a bucket marked for another environment.
- **Admin session**: an opaque random token in a first-party cookie (`__Host-` in production), only
  its hash stored. Vercel rewrites `/api/*` to Render so the cookie works when third-party cookies
  are blocked. CSRF: `Origin` must equal `FRONTEND_ORIGIN`, plus an `x-csrf-token` header derived
  from the session. Only admin calls go through the rewrite; public calls go straight to Render.
- **Login limits**: block per client IP (5 failures in 15 minutes). A global failure count only adds a
  delay (at most 2 s) and never locks the account. A second counter keyed by the address the Render
  proxy actually saw blocks only at a high threshold, so rotating a forged `X-Forwarded-For` does not
  help an attacker.
- **Client IP**: read by counting from the right of `X-Forwarded-For` (`ADMIN_IP_HOPS`, 2 behind
  Vercel and Render; `PUBLIC_IP_HOPS`, 1 for direct calls to Render). Entries to the left are
  ignored, so a forged value cannot be chosen by the client. Vercel documents that it overwrites
  `X-Forwarded-For`. Render's behaviour is not documented well: **verify the hop counts on the
  deployed system in Phase 5** (log the peer and client address from a test login).
- **Signed preview URLs** are issued with a signing time rounded down to the hour and valid for two
  hours, so the URL is stable within the hour and always has at least one hour left. Cached
  responses that contain one live for at most 5 minutes.
- **Stuck conversions**: a job is stale after 150 s (the conversion limit is 60 s, plus margin).
  Stale or transiently failed jobs go back to `PENDING`; after 3 attempts the document is `FAILED`
  with a reason. Permanent failures (encrypted, corrupt, unsafe) fail at once. A job that finishes
  after being recovered is ignored (attempt number check).
- **Unsafe files**: Office/OpenDocument zips are inspected from their directory before anything is
  opened (entry count, total size, ratio, path escapes), and again when the preview job runs, which
  also unpacks every part with its declared size as a hard cap (a directory that lies is refused).
  Files with macros, or with links to outside content other than plain hyperlinks, get no
  automatic preview (the job fails with a reason; the seller uploads their own preview, and the
  original is still sold unchanged). Macros are also disabled and link updates turned off in the
  LibreOffice profile as a second layer. Old binary Office files (.doc, .xls, .ppt) cannot be
  inspected, so only that second layer protects those. Images over 80 megapixels are refused.
  Passwords, macros and links are never echoed in a reason.
- **Untested without Docker**: real LibreOffice conversion, macro/link settings in its profile, fonts,
  and the image itself. The conversion tests use a stub converter.
- **Not covered by tests**: an encrypted PDF (the code maps pdf.js's password error to a clear
  reason, but no encrypted fixture exists; a damaged PDF is tested), the LibreOffice profile keys,
  and the Render hop counts. Seller preview rendering uses memory in the API process; the render
  worker's heap is capped but native image memory is not.
- **Preview rendering cost**: one 80-megapixel-limit image or PDF page is decoded at a time, in a
  worker thread. Measure on the real instance in Phase 5.

## Frontend design (17 December 2026)

- Look: see "Colour scheme" below (cream page, deep teal bands and text, orange accents).
  No icon or UI library; a few inline SVGs. Motion is subtle and switched off for people who ask for
  reduced motion.
- **The browser bundle has no zod.** The frontend imports types only from `@docstore/shared` and checks
  API answers with small hand-written guards in `frontend/src/api.ts`. If a response shape changes,
  update the guards and the shared type together. The server still validates every request with zod.
- **Search runs in the browser** over the pages already loaded (24 per page). **Later task:** add a
  server-side search (`GET /documents?q=`, a Postgres full-text or trigram index on title and
  description) so search covers the whole catalog. No type filter chips for now.
- Admin calls use `/api/admin/*` on the site's own origin (Vercel rewrite / Vite proxy). Public calls
  go through `/api` too in a production build (see "API base and proxy").
- When a document's page count is unknown, the page still shows a locked panel saying the full file
  unlocks after payment.

## Video sessions (17 December 2026)

Agreed with the owner: A reopen a refunded slot while it is still OPEN, in the future and outside the
minimum lead time; B derive the order access token with HMAC; C seller alerts in a table plus an admin
endpoint and log until Phase 4 adds email; D hold-griefing is only limited (2 active holds per email,
5 order requests a minute per address), not prevented.

### Design

- **One fulfilment path.** `fulfilOrder()` and `recordRefund()` (`backend/src/modules/orders/fulfil.ts`)
  are the only code that makes an order PAID or REFUNDED. They work for documents and sessions. Lock
  order is always slot, then order, then payment. They take a payment the caller has already verified.
- **Slots** (`session_slots`): `OPEN` or `CANCELLED` only. "Booked" is derived from orders. Overlap is an
  EXCLUDE constraint on `tstzrange(starts_at, ends_at)` for OPEN slots (back to back is allowed). A
  trigger blocks time, length and price changes while a CREATED or PAID order exists; the service
  also blocks every other edit then.
- **Holds** are CREATED orders with `hold_expires_at` (10 minutes, `SESSION_HOLD_MINUTES`, never past
  the start). One active order per slot is the partial unique index `orders_one_active_per_slot_idx`
  (CREATED or PAID). Expiry is lazy (creating an order first expires stale holds on that slot, under
  the slot lock) plus the room worker's sweep. A slot's start is copied to the order
  (`slot_starts_at`), so a late payment can tell the slot was changed.
- **Late payment** (EXPIRED order): PAID only if the slot is OPEN, unchanged, not started and no other
  active order holds it, all checked under the slot lock and again by the `orders_guard` trigger.
  Otherwise the order stays EXPIRED, the payment is recorded with `needs_refund` and a reason, and an
  alert is raised. No new order state was added. A cancelled slot expires its holds, so a payment that
  arrives afterwards lands in the same path.
- **Refunds due**: `payments.needs_refund` plus `refund_reason`. `GET /admin/refunds-due` lists every
  CAPTURED payment with `needs_refund`; a full refund recorded through `recordRefund()` clears the flag,
  which removes it from the list. Reasons: DUPLICATE_PAYMENT, AMOUNT_MISMATCH, SLOT_CANCELLED,
  SLOT_TAKEN, SLOT_CHANGED, SESSION_STARTED, SLOT_CANCELLED_AFTER_PAYMENT.
- **Access token**: `HMAC-SHA256(ORDER_TOKEN_SECRET, "order-access:" + order id)`, base64url. Only its
  SHA-256 hash is stored. A replayed order request (same `Idempotency-Key`, same body) returns the same
  token; the same key with a different body is 409. Rotating the secret invalidates all tokens. A wrong
  token, a missing token and an unknown order all answer 404. The token travels in the `x-order-token`
  header only. Emailed links must carry it in the URL fragment: `#/booking/<orderId>/<token>`; the page
  moves it to sessionStorage and removes it from the address bar. The browser makes the idempotency key
  (`crypto.randomUUID()`), once per checkout, and resends it unchanged on retries.
- **Rooms**: `video_rooms` has `order_id UNIQUE` (a second room is impossible) and a room name stored
  before the provider is called (so a retry after a crash reuses it). The row is inserted inside the
  payment transaction; the provider is called later by the worker (claim with `SKIP LOCKED` and a
  60 s lease, backoff 10/30/60/120/300 s, 12 attempts, then FAILED and an alert; the seller can retry).
  Refund or cancellation sets DELETE_PENDING and blocks joining at once, from database state, without
  waiting for the provider. A room finished after a refund arrived is deleted again.
- **Joining**: only a PAID, un-cancelled booking, from 10 minutes before the start until the end, to
  the buyer (order token) or the seller (admin session). The meeting token expires at the session end
  and has `eject_at_token_exp`. Rooms are private, `max_participants: 2`, expire 15 minutes after the
  end. Recording is never enabled. The room URL is returned only together with a meeting token.
- **Alerts** (`seller_alerts`, unique per kind and entity): refund reasons above, SLOT_CANCELLED_REFUNDS_DUE,
  ROOM_CREATION_FAILING (5th failed attempt), ROOM_CREATION_FAILED, ROOM_NOT_READY (paid session within
  its join window without a ready room), ROOM_DELETE_FAILING. They never contain emails or tokens.
- **Time**: stored UTC; shown in Asia/Kolkata by the frontend. The database clock (`now()`) decides every
  window. Tests move slots instead of faking the clock.
- **CORS** now allows POST and the `content-type`, `idempotency-key` and `x-order-token` headers from
  `FRONTEND_ORIGIN` for the public booking calls. Admin calls still need Origin, session and CSRF.
- **Frontend headers** (`frontend/vercel.json`, changed 25 December 2026 for staging): CSP `frame-src`
  for `*.daily.co` and Daily's fallback domains, `connect-src` for this site, `*.supabase.co`
  (uploads go straight to storage) and `*.daily.co` (https and wss), `frame-ancestors 'none'`,
  `object-src 'none'`; Permissions-Policy delegates camera and microphone to `*.daily.co`. A new
  outside service the browser calls must be added to `connect-src`.

### Obligations for Phase 3

- **The Razorpay checkout must time out before the slot hold ends.** Pass the checkout's `timeout`
  option as (`hold_expires_at` minus now minus a safety margin, at least 60 s), never more than the
  hold. Check Razorpay's current docs for the option name and unit. A payment that still arrives
  late is handled (late-payment rule above).
- Call `services.orders.fulfil()` from the checkout callback, the webhook and reconciliation, with
  amount and currency taken from Razorpay's captured payment, never from the client. Call
  `services.orders.recordRefund()` from the refund webhook (partial refunds are recorded only).
- Replace `DEV_PAYMENT_STUB` (routes `POST /dev/orders/:id/mark-paid`, `POST /admin/dev/payments/:id/refund`);
  delete the stub code once Razorpay works. Env validation must keep refusing it in production.
- Document orders: `fulfilOrder()` marks them PAID but creates no download grant. Phase 3 adds that.
- Create the order for a slot only through `bookings.createOrder()` (hold, price from the slot, token).

### Obligations for Phase 4

- Email the buyer the join link after payment (`<FRONTEND_ORIGIN>/#/booking/<orderId>/<token>`, token
  from `deriveOrderToken`), and a reminder before the session (needs a `reminder_sent_at` column and a job).
- Email the seller about every new booking and every new unread `seller_alerts` row. An email failure
  must never undo a payment or a booking.
- Reconciliation must cover EXPIRED slot orders (late payments) and use `fulfilOrder()`.

### Daily facts

Checked against docs.daily.co on 17 December 2026 and used: base URL `https://api.daily.co/v1`, bearer
key; `POST /rooms` with `name`, `privacy: "private"`, `properties.nbf`/`exp` (unix seconds),
`max_participants`; `GET` and `DELETE /rooms/{name}`; `POST /meeting-tokens` with `room_name`,
`is_owner`, `user_id`, `nbf`, `exp`, `eject_at_token_exp`; rate limits (99 requests per 5 s for rooms);
`call.join({ url, token })` as the recommended way to pass a token.

**Not confirmed by the docs** (the code is written not to depend on them; verify by hand):

- What `POST /rooms` answers when the name exists. The adapter looks the room up first, and again after
  a 400.
- What `DELETE` answers for a missing room. 404 is accepted, and a 400 followed by a lookup that finds
  nothing is accepted.
- **Free-tier limits.** The pricing page returned 404 and no docs page stated them. Check the Daily
  dashboard before relying on the free plan. `max_participants` is tagged as a paid-plan property in the
  API schema; if the free plan rejects or ignores it, rooms fail with an alert, or a third person could
  join. Test this first with a real key.
- What a third joiner sees when `max_participants` is reached.
- Whether `enable_recording` defaults to off. The adapter never sets it; confirm recording is off in the
  Daily dashboard.
- The `allow` attribute `createFrame` puts on its iframe (camera, microphone). If the browser blocks
  them, check it.
- Whether the fallback domains `*.dailywebrtc.com` and `*.dailywebrtc.net` use our subdomain. The CSP in
  `vercel.json` names them with it; if calls fail to connect, widen only the failing host.

### Test database on this machine

- The parallel tests may run on a local Postgres (`TEST_DATABASE_URL` pointing at `localhost`,
  `127.0.0.1` or `::1`). Only for such a host, and only where the code asks for it, TLS is skipped:
  `createPrismaClient(url, ca, { allowPlaintextLoopback: true })` (used by the concurrency test alone)
  and `prisma.config.ts` (`sslmode=disable` for a loopback `DIRECT_URL`). Every other host,
  including the application itself, still has certificate verification on; `db-config.test.ts`
  checks that other hosts (Supabase, private IPs, `localhost.evil.example`) stay verified.
- Put a URL-encoded password in `TEST_DATABASE_URL` (a `@`, `:`, `/`, `#`, `?` or `%` breaks parsing).
- First run on a local database: `DIRECT_URL=<TEST_DATABASE_URL> npm run db:migrate`, then `npm test`.
  Verified on PostgreSQL 19 (4 migrations, 5 parallel tests, repeated 7 times without a failure).

### Not tested

- Any real Daily call, the CSP and Permissions-Policy in a browser, camera and microphone, and the
  embedded frame. Only the fake provider and a scripted `fetch` are tested.
- True parallelism runs only when `TEST_DATABASE_URL` is set (`backend/test/sessions.concurrency.test.ts`;
  skipped otherwise). It has passed on a local PostgreSQL 19, not on Supabase. PGlite has one
  connection, so its own parallel tests only prove the database constraints.
- PGlite's socket server drops the connection after a failed statement, so the next query fails once
  (real Postgres does not). One test works around it; production is unaffected.
- The frontend test pages have no automated test; they were only type-checked and built.

## Colour scheme (17 December 2026)

Three base colours, defined once in `frontend/src/index.css` (`@theme`): cream `#F3EBDD` (page and large surfaces, about 50%), deep teal `#013230` (header, footer, hero band, text, borders as tints, about 30%), orange `#FF6A1F` (primary buttons, active nav underline, prices, locks, the illustration, about 20%). Every other shade is mixed from these three; state colours (danger red, success green) are separate on purpose so they never read as orange.

Rules kept: text on orange is teal, never white; orange is never small text on cream (prices on cream are teal text on an orange chip; on teal, orange text is allowed); text on teal is cream. Orange on cream is only 2.42:1, so it is never the only carrier of meaning on cream. Focus ring: 2px teal outline plus a 2px cream gap, so it shows on both cream and teal.

Contrast ratios checked (WCAG 2.x, computed from the hex values; AA needs 4.5 for text, 3 for large text and controls):

| Pair                                                       | Ratio                                         |
| ---------------------------------------------------------- | --------------------------------------------- |
| teal text on cream / on card / on sunk                     | 11.82 / 12.76 / 10.40                         |
| muted teal text on cream / card / sunk                     | 6.36 / 6.87 / 5.60                            |
| teal text on orange (buttons, price chips, DRAFT badge)    | 4.89                                          |
| teal text on orange hover                                  | 5.71                                          |
| teal text on orange-soft panel; muted text on it           | 9.79; 5.27                                    |
| cream text on teal (header, footer, hero)                  | 11.82                                         |
| muted cream on teal                                        | 7.73                                          |
| orange on teal (underline, eyebrow, links on hover)        | 4.89                                          |
| danger text on danger-soft / cream / card                  | 6.35 / 6.90 / 7.45                            |
| success text on success-soft / card                        | 5.74 / 6.47                                   |
| bright danger / bright success on teal (footer status dot) | 6.95 / 7.91                                   |
| control border (line-strong) on cream / card               | 3.59 / 3.87                                   |
| focus ring teal on cream; cream gap on teal                | 11.82; 11.82                                  |
| decorative lines (line on cream, band-line on teal)        | 1.47, 2.02 (not required: no meaning carried) |

Not tested: a real screen reader or colour-blindness simulation, and the pages in a browser (only lint, types, unit tests and the build were run).

## API base and proxy (22 December 2026)

A production frontend build now calls its own origin, `/api`, which Vercel forwards to Render.
`VITE_API_URL` overrides it (leave it unset on Vercel); development still calls `localhost:3000`.

**Deployment requirement: set `PUBLIC_IP_HOPS=2` on Render at the same time as this frontend is
deployed.** Public calls now pass two proxies (Vercel, then Render). With the default of 1, the rate
limiter would see Vercel's address, so all buyers would share one limit, including the 5 session
order requests a minute. The default in code is unchanged.

Consequence: with 2 hops, a direct call to Render can be spoofed. The caller adds their own
`X-Forwarded-For` entries, picks the address the limiter counts, and so dodges the limits.
**Phase 5 must verify the real hop counts on the deployed system and decide how to restrict direct
access to Render.**

**Phase 3: Razorpay webhooks will call Render directly, not through Vercel.** They have one proxy
hop, not two, so the webhook route must not depend on the proxied-client-IP logic. It is protected by
signature verification and event-id deduplication, and must not be blocked by an IP rate limit that
assumes two hops. The global limiter in `backend/src/plugins/security.ts` currently applies
`PUBLIC_IP_HOPS` to every non-admin route, so the webhook route needs its own handling there.
