# Payments integration — API deployed, storefront HTTPS active

The owner resumed payment integration and clarified that there is no always-on server to host the API. The static storefront remains on GitHub Pages; the Cloudflare Worker and SQLite Durable Object are deployed. The API route is live and M-Pesa Express is enabled. Recent payment attempts are pending/failed; none is marked paid.

## Current release and working tree

The GitHub Pages default URL is live. Worker source changes are local and have not been pushed. The workstation API and tunnel services have been stopped and disabled; the API runs on Cloudflare and does not depend on this machine. No source repository has been made private or created, and no public distribution repository has been created.

The storefront is live at `https://pressroom.torviantech.com`. Its DNS CNAME resolves to `allan70.github.io`; GitHub approved the custom certificate and HTTPS enforcement is on. The API hostname is live and returns healthy API/config responses. The latest observed KSh 1,600 M-Pesa attempt is pending; a KSh 3,200 attempt failed. Neither is marked paid.

## Work completed locally

| File | Change |
| --- | --- |
| `dist/checkout.js` | Order review with saved design, customer contact/address and packaging preference; direct payment button for the server-calculated merchandise total, payment status and fulfilment events. Retains access to the latest order in browser storage. |
| `dist/app.js` | Replaces the demo bag handler with a PNG mockup plus immutable saved-design snapshot for each order item. Connects order review to the existing bag/add controls. |
| `dist/index.html` | Updates order-button text and explains that packaging and delivery are excluded from the merchandise payment. |
| `dist/readable-ui.css` | Adds responsive styles for the order-review dialog, item previews, forms and quote summary. |
| `server/package.json` | Separate private Node.js backend package; depends on `torvian-payments` 0.1.x. Requires Node 22.13+ for the selected built-in SQLite API. |
| `server/providers.mjs` | Uses the server-only Torvian Payments SDK for M-Pesa Express create/verify calls through a Cloudflare service binding; retains PayPal Orders create/capture/query. The Torvian API key is read only by the backend. |
| `server/worker.mjs` | Cloudflare Worker API entry point and SQLite-backed Durable Object order store. Includes CORS, rate limits, customer checkout routes, authenticated operator routes and scheduled payment reconciliation. |
| `server/wrangler.jsonc` | Worker, Durable Object SQLite migration, Torvian service binding, redirect compatibility flag, production origins and API route configuration. |
| `server/worker-admin.mjs` | Local CLI that calls the Worker's authenticated operator endpoints; it does not require a server process. |
| `server/store.mjs` | SQLite persistence for orders, hashed order access tokens, payment attempts, unique receipts and transactional updates. |
| `server/commerce.mjs` | Input validation, server-calculated catalogue merchandise totals, idempotent payment-ready order creation, optional operator quote adjustments, payment attempt state, reconciliation, callback matching and sequential fulfilment states. |
| `server/server.mjs` | Loopback HTTP API plus static storefront hosting. Includes origin checks/CORS for the configured domains, request limits, private order authorization and periodic payment reconciliation. |
| `server/manage.mjs` | Local operator CLI for listing/reviewing orders, approving a quote, and updating fulfilment. No public administration endpoint. |
| `server/commerce.test.mjs` | Ten mocked-provider and local HTTP tests covering the draft order/payment implementation. |
| `server/.env.example` | Non-secret runtime configuration template; payments disabled by default and includes the `TORVIAN_API_KEY` setting. |
| `.gitignore` | Excludes database files, local data and the server secrets directory. Existing rules already exclude local environment files. |
| `docs/commerce-plan.md` | Original architecture and commerce rollout plan. |

The M-Pesa integration uses the published `torvian-payments` SDK (`createPayment`, `getPayment`, `verifyPayment`) and does not call Daraja directly. PayPal remains a server-side adapter. The backend does not import Torvian's portfolio-specific sales/fulfilment service.

## Credentials and provider inspection

- Daraja reference: `../../APIs/API-Tests/daraja-package-tests/`. This test app uses **live production**, not sandbox. Some existing test routes send payment prompts, move money, register merchant configuration or reverse transactions. Do not run its test routes as health checks.
- M-Pesa library reference: `../../APIs/Mpesa-daraja-api/`.
- PayPal reference: `../torvian-portfolios/torvian-portfolios-api/src/payments.js` and `src/commerce.js`.
- Torvian's configured PayPal mode is live. Its card path uses PayPal checkout and card eligibility, not a guaranteed standalone card processor. Dodo test configuration also exists there but was not integrated into Pressroom.
- Authentication-only requests to live Daraja and live PayPal succeeded. No STK prompt, payment, capture, reversal, registration, refund or funds transfer was initiated by this work.
- Configure `TORVIAN_API_KEY` in the backend secret manager. The backend also accepts the existing `TORVIAN_PAYMENTS_API_KEY` environment name for compatibility. The API user service loads the ignored project-root `.env` and then `server/.env`; runtime environment variables take precedence. Do not place the key in browser code or public build output.
- The SDK defaults to `https://torvian-payments.aabere70.workers.dev`; `TORVIAN_URL` or `TORVIAN_BASE_URL` can override it. The Worker config enables payment methods.
- Wrangler is authenticated to the Aabere70 account. `TORVIAN_API_KEY` and `PRESSROOM_ADMIN_TOKEN` are uploaded as Worker secrets; their values were not displayed or committed.

## Agreed domain direction

- Storefront: `https://pressroom.torviantech.com`
- Payment API: `https://pressroomapi.torviantech.com`
- `pressroomapi.torviantech.com/*` is attached to the Worker as a Cloudflare route using its existing proxied DNS record.
- `pressroom.torviantech.com` points to GitHub Pages. GitHub approved the custom HTTPS certificate and HTTPS enforcement is enabled.
- The workstation API and tunnel user services were stopped and disabled. No always-on machine is required for the intended Worker deployment.

GitHub Pages serves the static storefront only; the Worker and Durable Object provide the separate API and order storage. Keep the backend, payment key and operator credential out of the public Pages artifact and GitHub repository.

## Draft customer and operator workflow

1. Customer selects merchandise, colour, size, quantity and artwork.
2. Adding to the order freezes a design JSON revision and mockup preview, rather than charging for a mutable editor state.
3. Customer selects packaging preference and submits contact details, town/city and delivery address. Packaging/delivery rates and last-mile integration are not configured.
4. Checkout calculates the merchandise amount using server-side catalogue prices. It discloses that packaging and delivery are excluded and may require separate payment before dispatch.
5. Customer reviews the merchandise amount and terms, then selects **Make payment**. No packaging or delivery fee is guessed or silently included.
7. The server creates a Torvian M-Pesa payment with whole-KES amount, a generated 12-character reference and the persisted attempt UUID as the idempotency key. The customer approves the STK prompt. The server reconciles using `verifyPayment`; it fulfills only when the returned status is `succeeded`. PayPal redirects to hosted approval and subsequently requires server-verified capture. The browser never collects an M-Pesa PIN or card details.
8. A Cloudflare Cron Trigger reconciles active payments every minute, even after the customer closes the page. The customer page also refreshes pending status while open. Repeated clicks reuse active payment attempts; ambiguous initiation results block a new charge pending reconciliation.
9. Operator records production → quality check → packed → dispatched → delivered. These are manual events, not real courier integrations.

Current fallback is **merchandise paid first; packaging and delivery arranged separately**. Pickup availability, courier selection, coverage, prices and service commitments have not been confirmed by the owner.

## Validation completed

- `node --test server/commerce.test.mjs`: **10 tests passed**.
- Tests cover: client price manipulation, design approval, token authorization, idempotent creation, changed-payload rejection, quote acceptance/version/expiry, duplicate STK requests, uncertain-response blocking, callback/request/amount matching, independent provider confirmation, duplicate payment events, PayPal capture verification, fulfilment ordering, HTTP origin checks and private-file routing.
- `node verify-project-autosave.mjs`: passed.
- `node verify-edit-history.mjs`: passed.
- Syntax checks for the new backend modules and checkout/editor changes passed at the checked stages; `git diff --check` passed.
- Live authentication succeeded for both providers as described above. This proves credential authentication only, not that a real transaction or merchant settlement works.
- No end-to-end browser checkout test has been completed. No controlled live payment test, live callback delivery test, reboot/persistence test, production load test or courier test has been performed.
- The Worker dry-run bundle succeeded. Read-only production checks returned `200` for `/api/health` and `/api/config`, with M-Pesa Express available. A live charge has not been verified as succeeded.
- Payment initiation initially failed because Cloudflare blocked the Worker’s public `workers.dev` call to a Worker in the same account, and the Torvian SDK’s `redirect: "error"` option required the `fetch_redirect_error` compatibility flag. The service binding and flag are deployed; the authenticated read-only Worker-to-Torvian check now reaches the provider. Existing requests were reconciled with their original idempotency keys.

## Remaining release work

### 1. Product and fulfilment decisions

Confirm real merchandise prices, print methods/regions, size chart, packaging contents/fees, production feasibility and turnaround, supported destinations, courier/pickup arrangements, delivery rates, cancellation/refund terms, customer support contact and any applicable tax presentation. Ensure the full-body design freedom in the mockup editor is not misrepresented as guaranteed manufacturing capability.

Confirm catalogue merchandise prices before accepting real customer orders. Do not describe excluded delivery or packaging as free or included, and do not promise dates until supplier and courier terms are confirmed.

### 2. Review and finish the draft

- Perform browser tests across the complete workflow, including actual front/back design approval, reload/resume, mobile, form validation, quote expiry, disabled provider states, PayPal return/cancel, duplicate clicks and connection loss.
- The current preview is one captured camera view while the design JSON contains the saved front/back surfaces. Add explicit review previews for every printed side before treating customer approval as complete.
- Review asynchronous editor changes while a preview is captured so product/colour/quantity/artwork cannot diverge from the frozen order revision.
- Review stock/supplier acceptance, packaging, taxes and discount validation. Current payment covers the server-calculated merchandise price; confirm catalogue prices before accepting real customer orders.
- Review all money arithmetic, limits, provider error codes and amount/currency matching against the active merchant accounts.
- Validate customer shipping addresses against the PayPal shipping/merchant-protection requirements before enabling physical-goods PayPal checkout. Verify card eligibility for this merchant; do not advertise universal card availability.
- Add operator alerts and exponential retry/backoff for persistent provider/API failures. The current Cron Trigger checks active attempts every minute; an interrupted M-Pesa initiation is retried only with the same persisted idempotency key. Confirm Torvian's idempotency retention policy and monitor Cron execution in production.
- Harden callback storage/validation and concurrent early-callback behavior. Review authenticity controls, replay handling, duplicate receipts and reconciliation failure reporting.
- Add a customer receipt/durable order-access delivery mechanism and an authenticated operator interface. The current customer UI only stores access to the latest order in browser storage.
- Decide retention/backup/encryption policies for customer information and artwork; exercise backup/restore. Review rate limits and Cloudflare proxy trust. Add operational monitoring and audit records.

### 3. Private source and public distribution

The repository is currently **public**. Do not push the draft server code or local configuration to the current public `origin` as part of a routine `git add -A`/deployment.

Prepare a private source repository and a public frontend-only distribution/build process if still desired. Establish a real build boundary (the current `dist/` is directly edited source), exclude backend, secrets, databases, internal docs and source maps from public output, and review required third-party asset licences. Existing public history cannot be made undisclosed retroactively. No repository migration or visibility change has been performed.

### 4. Maintain the serverless API

The Worker is deployed. It runs a Cloudflare Cron Trigger every minute to reconcile active payments without depending on the customer keeping the checkout open. To deploy future API changes:

```sh
cd server
npm run deploy
npx wrangler secret put TORVIAN_API_KEY
npx wrangler secret put PRESSROOM_ADMIN_TOKEN
```

The Worker route uses the existing proxied `pressroomapi` DNS record. The storefront custom domain has an approved GitHub certificate and HTTPS enforcement is enabled.

The Worker stores orders and payment attempts in one SQLite-backed Durable Object. Its usage and storage follow Cloudflare's Durable Objects plan limits and billing. Operator quote/fulfilment commands run locally with `npm run admin -- list`, `npm run admin -- approve ORDER_ID QUOTE.json`, and `npm run admin -- fulfil ORDER_ID UPDATE.json`; they call the authenticated Worker API and do not need an API server on this computer.

Keep the public GitHub Pages artifact static. Do not publish Worker source or secrets into it.

### 5. Payment activation

The Worker config sets `PAYMENTS_ENABLED=true`, and the Torvian secret is configured. A customer can pay the catalogue merchandise total directly from checkout; packaging and delivery are excluded and may be charged separately before dispatch. Confirm catalogue prices before accepting real orders, then verify failure/cancellation/duplicate/reconciliation behavior and complete the remaining product, fulfilment and privacy decisions. Torvian's SDK targets its configured Worker and performs M-Pesa verification there; it is not a sandbox merely because an old Daraja `MPESA_MODE` was set.

Before accepting the first real order, verify one controlled transaction with an agreed phone/amount and settlement result. Do not use the existing Daraja test server's fund-transfer or reversal routes to validate Pressroom checkout. No transaction has been initiated by this work.

## Deployment and operator commands

After Cloudflare login and deployment, use the following from the repository root:

```sh
cd server
npm run deploy
npx wrangler secret put TORVIAN_API_KEY
npx wrangler secret put PRESSROOM_ADMIN_TOKEN
npm run admin -- list
npm run admin -- show ORDER_ID
npm run admin -- approve ORDER_ID /private/path/approved-quote.json
npm run admin -- fulfil ORDER_ID /private/path/fulfilment-update.json
```

Operator quote JSON requires `merchandiseKES`, `packagingKES`, `deliveryKES`, `packagingDescription`, `deliveryDescription`, `turnaround`, `terms`, and `productionApproved: true`. Optional `totalUSDMinor` is an explicitly approved USD total in cents. The backend calculates total KES and supplies the quote version and expiry. Fulfilment update JSON contains `status` and `note`.

Never put secrets in command arguments or quote JSON. Operator `show` output includes customer/design details and should remain private.

## References

- GitHub Pages limits: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- Cloudflare Tunnel token handling: https://developers.cloudflare.com/tunnel/reference/tunnel-tokens/
- Cloudflare hostname routing: https://developers.cloudflare.com/tunnel/get-started/
- Safaricom Daraja: https://developer.safaricom.co.ke/
- PayPal currencies (KES is not listed; this draft uses an approved USD amount): https://developer.paypal.com/api/codes/currency
- PayPal Orders API: https://developer.paypal.com/api/orders/v2
