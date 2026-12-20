# Pressroom operations console

Pressroom is print-as-a-service: a paid artwork order moves through production, quality check, packing, dispatch, and delivery. The staff console covers orders, quotes, the production queue and history, shop listing counts, and the product catalog. It follows the supplied Torvian palette, Geist typography, navigation, tables, and side drawers. Shops and catalog are read-only in this first release.

## Run a local demo

```sh
npm ci --prefix admin
npm run build --prefix admin
npm run test:admin
npm run admin:demo
```

Open http://127.0.0.1:4190. Demo orders are synthetic and in memory. The demo can exercise quote and sequential fulfilment actions, but never calls a payments service. Regular local admin mode uses the existing CLI bearer from the process environment; it binds only to loopback and must not be exposed through a tunnel. Use the Firebase-gated Worker for hosted use.

## Production boundaries and data flow

1. **Identity:** A Pressroom-specific Firebase project verifies staff. Use the project’s Google sign-in provider through the bundled Firebase SDK with in-memory persistence. The console sends ID tokens to the admin Worker; it does not collect passwords. The Worker uses the project-scoped Firebase account lookup, accepts only the configured project and approved UIDs, and rejects disabled and unverified users. Tokens remain in browser memory; the existing commerce bearer stays in the Worker secret. The admin origin has no browser access to Torvian Payments.
2. **Commerce:** The existing Pressroom Worker remains the authority for orders, quotes, and paid state. Its existing Torvian Payments binding stays unchanged. Only previously supported quote and next-step fulfilment actions are available, and both are off in the hosted admin by default. Paid settlement and fulfilment append print facts in the same SQLite transaction when event production is enabled.
3. **Queue and Neon:** The existing minute reconciliation trigger sends up to 50 pending facts per pass. It removes only sent entries; duplicates are safe. A queue failure leaves the facts in the outbox. Queue messages contain only order ID, event ID and stage. The Neon function records each stage once and never lets a late delivery move a job backwards. Failed processing retries and eventually lands in a dead-letter queue. This creates a print-job record, not an instruction to start a physical print job.
4. **WebSockets:** A hibernating Durable Object consumes short-lived, single-use grants minted for verified staff. It broadcasts only an “orders changed” hint, never a customer record, payment token, or artwork. The console reloads from the authenticated API and falls back to polling. Open order drawers are not replaced while staff are entering data. Browser-facing sockets do not use a shop customer's scope.
5. **Next slice:** A printer integration needs a separate fulfilment adapter, an immutable print-ready artwork reference in private storage, data retention, and idempotent dispatch using the externally confirmed job ID. Bulk operations need cursor-based commerce reads and separate role/audit controls. Moving existing order history from Durable Objects to Neon is a separate migration, not a side effect of this rollout.

References: [Firebase ID tokens](https://firebase.google.com/docs/auth/admin/verify-id-tokens), [Cloudflare queue delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/), [hibernating WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), [Neon serverless driver](https://neon.com/docs/serverless/serverless-driver).

## Local Worker smoke test

After installing both `admin` and `server` dependencies and running `npm run build --prefix admin`, run `node admin/worker-smoke.mjs`. It bundles the deployable Worker, checks sign-in and redirect denial, and runs a real local queue and hibernating WebSocket with synthetic Firebase and Neon responses. It makes no payment requests. Hosted verification is still required: these fixtures do not prove real Firebase, Neon, or Cloudflare bindings.

## Isolated rollout checklist

- Apply `admin/migrations/0001_print_jobs.sql` once with the Neon owner on a new Pressroom database. Set up a distinct login with membership in `pressroom_print_runtime` (not the database owner), with only the projector function available. Store its connection string as the admin Worker's `PRESSROOM_DATABASE_URL` secret; do not print it or store it in Git.
- Use a Pressroom-only Firebase project with Google enabled. Authorize only the exact staging admin hostname for this test and allowlist only the approved test UID. Do not enable a password provider to make the console work. Supply the Firebase project ID, `FIREBASE_WEB_API_KEY`, and comma-separated `PRESSROOM_STAFF_UIDS`. The Worker only serves the configured `ADMIN_ORIGIN`; keep Workers preview URLs off, and place this origin behind staff Access when available.
- The checked-in `server/wrangler.stage.jsonc` and `admin/wrangler.stage.jsonc` are separate, closed-by-default targets. Neither has a public route or preview URL. Staging commerce has no Torvian Payments binding, payment credentials or periodic reconciliation; it can never take a real payment with this configuration. The admin uses only the staging commerce binding. Do not copy production secrets.
- The staging queue and dead-letter queue are `pressroom-stage-print-events` and `pressroom-stage-print-events-dlq`. Keep messages synthetic and bounded. Cloudflare Free retains queued messages for 24 hours, so check the retry queue promptly during the pass. The stage consumer is capped at 10 messages per batch and three retries. See [limits](https://developers.cloudflare.com/queues/platform/limits/) and [pricing](https://developers.cloudflare.com/queues/platform/pricing/).
- The GitHub staging workflow runs only on the dedicated admin branch. Restrict the `pressroom-staging` environment to `jupiter/pressroom-admin-print-platform`, set its `PRESSROOM_STAGE_CF_ACCOUNT_ID` and `PRESSROOM_STAGE_FIREBASE_PROJECT_ID` variables, and save the staging-only `PRESSROOM_STAGE_CF_API_TOKEN` secret there. Deployment is off unless the staging environment has `PRESSROOM_STAGE_DEPLOY_ENABLED=true`. Leave runtime credentials in Cloudflare Worker secrets. This workflow cannot attach the public route; keep that a separate step after verifying Access.
- Bundle both configs with Wrangler `deploy --dry-run --config <stage-config>`. Deploy the private commerce Worker first, then the admin Worker, with matching stage-only admin bearer secrets. Configure narrowly scoped Access on the admin hostname **before** attaching its custom domain; verify a signed-out browser gets Access, not the console. To exercise queue→Neon→WebSocket without a payment or printing, publish a single synthetic event through the **staging** queue, then replay it and an older stage. Never use the production queue for this test.
- Verify signed-out and non-staff requests are rejected; then verify authorized staff, one synthetic print event, queue replay, out-of-order delivery, a temporarily unavailable Neon database, and socket reconnect. Verify that staging exposes no payment methods and verify the production checkout configuration separately without a charge. Check the dead-letter queue and retained outbox before activating live bindings.
- Keep `ADMIN_WRITES_ENABLED=false` until staff access and the quote/fulfilment path are proven. Flip the producer flag off to stop creating new outbox entries without deleting records; pause the consumer if needed. Payment configuration is not a rollback step.
