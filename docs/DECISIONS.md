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
