# Document store: Claude Code prompts

How to use: make an empty folder, save "Part A" as `CLAUDE.md` in it, open Claude Code there, then paste one phase prompt at a time. Test each phase before the next.

---

## Part A: save as CLAUDE.md

# Project: DocStore (sell documents of any type)

## Product
- Single page web app. One seller (admin), many buyers, no buyer accounts (guest checkout with email).
- Buyer sees a catalog, clicks "View", sees ONLY page 1 (see File types). The remaining pages show as locked placeholders with the price and a Buy button.
- After successful payment (Razorpay) the buyer can download the original file.

## Video sessions (added after Phase 2)
- The seller also sells 1-on-1 video sessions (time slots). Buyers have no accounts: email plus a private order access token.
- An order is for exactly one document OR one session slot (database CHECK). Both go through the ONE `fulfilOrder()` in `backend/src/modules/orders/fulfil.ts`; refunds go through `recordRefund()` in the same file. Phase 3 plugs Razorpay into these two functions; it must not change an order any other way.
- Slots never overlap (EXCLUDE constraint). One active hold or booking per slot (partial unique index). A hold lasts 10 minutes. A slot with a hold or a paid booking cannot be edited, only cancelled; cancelling a paid slot flags the payment `needs_refund` and lists it under refunds due until the refund is recorded.
- A late payment gets the slot only if it is still open, free, unchanged and not started; otherwise the payment stays recorded, `needs_refund` is set and the seller is alerted.
- The video room is made by a background worker after payment, never inside the payment transaction. Daily sits behind the `VideoProvider` interface; tests use the fake. The order access token is `HMAC(ORDER_TOKEN_SECRET, order id)`, sent in a header or a URL fragment, never a query string, and never logged.
- `DEV_PAYMENT_STUB` marks orders paid without payment. It must be impossible in production (env validation and the route both refuse).
- Details and open items: `docs/DECISIONS.md`, section "Video sessions".

## Product direction (2026-12-22)

DocStore is moving from a single-seller shop to a multi-tenant creator platform: creators, coaches and consultants sell digital products and paid 1-on-1 sessions to their own customers.

- Stage 1 is the frontend mock only: the landing page (`#/`) and the sample storefront (`#/sample`).
- The current backend and the payment rules in this file still describe the single-seller system.
- Creator accounts, per-creator storage and listings, payouts (Razorpay Route or similar, not yet verified) and a platform fee are NOT designed yet. Do not start any of them without a plan I approve.

## Creator dashboard prototype

- The screens under `#/sample/dashboard` are sample-only: hard-coded data, state in memory, no backend calls, nothing stored.
- A real dashboard needs creator accounts, per-creator ownership of products, slots and orders, payouts and a platform fee. None of these is designed or approved.
- Do not wire the prototype to the backend without a plan I approve.

## File types
The seller can sell any file type. The buyer always downloads the original, unchanged. The preview depends on the type:
- PDF: page 1, rendered to a compressed WebP image. A preview is always an image rendered from page 1, never a copied PDF page.
- Word, Excel, PowerPoint, OpenDocument, text, CSV: convert to PDF with headless LibreOffice, then render page 1 to a WebP image.
- Images: a small, watermarked version, never the original.
- Anything else (ZIP, audio, video, CAD, code): no automatic preview. Show name, type, size and description, plus an optional sample file the seller uploads.
- If a document has only one page, page 1 is the whole product: show a partial, watermarked image of it instead.
- The seller can always replace the automatic preview with their own.
- Conversion runs as a background job, one at a time, with a time limit, in a temporary folder, with macros and external links disabled. A failed conversion keeps the document unpublished and tells the seller why.
- The backend ships as a Docker image so LibreOffice is available on Render. Check its memory need and tell me which instance size to use.

## Stack
- Monorepo: /backend, /frontend, /shared (types and Zod schemas). TypeScript strict everywhere.
- Backend: Node LTS, Fastify, PostgreSQL (Supabase, session pooler on port 5432), Prisma, Zod, pino. Deployed on Render.
- Files: Supabase Storage, private bucket `docstore-private`, reached only by the backend through the S3-compatible endpoint. RLS is enabled on every table. Never store files on the server disk (Render's is ephemeral).
- Frontend: React, Vite, Tailwind, TanStack Query. Deployed on Vercel.
- Modular monolith: routes -> services -> repositories. No microservices, Redis or message queue in v1. Postgres handles locking, idempotency and job state.
- Check current official docs for Razorpay and library APIs before using them.

## Non-negotiable rules
Security
1. The original file is never sent to an unpaid visitor in any form. A separate preview image (WebP) is generated once, in the background, after upload. Files the seller uploads as a preview or sample are validated like any other upload.
2. The bucket is private. Original downloads use signed URLs that expire in 60 seconds, issued only after a server-side entitlement check.
3. Price is read from the database. Never trust an amount, price or payment status from the client.
4. Secrets only in environment variables, validated at startup. Provide .env.example. Never log secrets, tokens or full emails.
5. Validate every input, rate limit public endpoints, strict CORS, security headers.

Payments
6. Money is stored as integer paise.
7. Order states: CREATED -> PAID -> REFUNDED, or CREATED -> EXPIRED. Failed attempts are recorded per payment and do not close the order. A late successful payment on an EXPIRED order still becomes PAID. PAID never moves back to CREATED or EXPIRED.
8. Three paths confirm a payment: the checkout callback, the webhook, and a reconciliation job. All three call ONE idempotent fulfilOrder() function inside a database transaction with a row lock.
9. Verify the checkout signature (HMAC of order_id|payment_id with the key secret) using the order id stored in our database.
10. Verify the webhook signature over the RAW request body with the webhook secret, compare in constant time, and deduplicate on x-razorpay-event-id with a unique constraint.
11. Before marking PAID, confirm the payment is captured and the amount and currency match the order.
12. Order creation takes an idempotency key so double clicks create one order.

Reliability
13. Timeouts on every external call. Retry with backoff only when the call is safe to repeat.
14. Central error handler with a consistent error shape and a request id. No stack traces to clients.
15. Graceful shutdown, database connection pooling, /health and /ready endpoints.

Performance
16. Index every lookup column, paginate lists, cache catalog and preview responses, never cache order or download responses. Stream or redirect files; do not buffer them in the API.

## Speed (always follow)
- Speed is a top priority, but never at the cost of security or payment correctness.
- API p95 under 200 ms for catalog and order status (warm server, excluding Razorpay calls).
- Minimum database round trips, indexed queries, no N+1, paginate.
- Generate previews once at upload, never per request. Cache them.
- Files go to the buyer straight from storage by signed URL. A signed URL must stay valid for at least as long as any cached response that contains it.
- Dev and production use separate buckets. Cleanup jobs delete only objects recorded in this database, never by listing the bucket.
- Small frontend bundle, lazy load, no unnecessary packages.

## Way of working
- Plan first and show me the plan before writing code.
- Write tests with each feature. A phase is done only when lint, type check and tests pass. Show me the output.
- Do not start the next phase until I say so.
- Tell me plainly what you could not test or what I must do by hand.

---

## Phase 1: foundation

Read CLAUDE.md. Do Phase 1 only. Plan first.
- Set up the monorepo, TypeScript, lint, tests, env validation, logging, error handler, health endpoints.
- Design the database schema: documents, orders, payments, webhook_events, download_grants, audit_log. Include constraints and indexes. Show me the schema and the order state diagram before migrating.
- Add a minimal frontend page that only calls /health.
- Give me the exact steps to create the Supabase project and storage bucket.

## Phase 2: documents and preview

- Admin login (single admin, hashed password from env, secure session, rate limited).
- Admin upload: detect the real file type from its content, limit size, the browser uploads the original straight to storage through a short-lived signed URL into a temporary prefix (admin only); the API checks the real size and type by streaming the object and moves it to `originals/` only if it passes; failed or abandoned uploads are deleted. Generate the WebP preview as described under File types, in the background, and store both. If any step fails, leave no half-created document. Handle encrypted or broken files cleanly. Always serve downloads as attachments so an uploaded HTML or SVG file cannot run in the browser.
- Public APIs: list documents, document detail, preview.
- Frontend (basic, unstyled is fine): upload form, list, View showing page 1 and locked placeholders.
- Test each file type, including a one-page document, and that no public endpoint can return the original file.

## Phase 3: payments

- Create order endpoint (Razorpay Orders API, idempotency key, buyer email).
- Give the buyer's browser a random order access token; store only its hash. Status and download require it.
- Razorpay Checkout in the basic frontend.
- Verify endpoint, webhook endpoint (payment.captured, order.paid, payment.failed, refund.processed), shared fulfilOrder().
- Download endpoint that checks entitlement and returns a short-lived signed URL.
- Use Razorpay TEST mode only. Tell me the dashboard settings to change, including auto-capture and the webhook.

## Phase 4: no paid buyer left without a file

- Reconciliation: check unpaid recent orders against Razorpay, on a schedule and also when a buyer polls order status. Include older EXPIRED orders for late payments.
- Email the download link after payment, plus "resend my purchases" by email that does not reveal whether an email exists. Email failure must never undo a payment.
- If an order receives a second captured payment, record it and alert me for refund.
- Admin page: orders, payment status, manual re-check, resend email.
- Tests: wrong signature, duplicate webhook, webhook before callback, both at the same moment, events out of order, buyer closes the tab after paying, database down during webhook (must return non-2xx so Razorpay retries), Razorpay timeout on order creation, amount mismatch, refund.

## Phase 5: harden and deploy backend

- Review the whole backend against every rule in CLAUDE.md and list gaps before fixing them.
- Load test the catalog, preview and order endpoints and report p95 latency.
- CI (lint, types, tests), database backup and restore notes, error monitoring.
- Deploy to Render with a deployment checklist and rollback steps. Run a full test-mode purchase on the deployed URL.

## Phase 6: full frontend

- Only after Phases 1-5 pass. Mobile-first, fast, accessible single page app: catalog, search, preview viewer, locked pages, checkout, payment pending / success / failed states, purchase recovery.
- Never show "failed" while a payment may still be processing; show "confirming" and poll.
- Lazy load the preview viewer and admin pages. Target Lighthouse performance 90+ on mobile.
- Add Contact, Terms, Privacy and Refund Policy pages (I will review the text).
- Deploy to Vercel.