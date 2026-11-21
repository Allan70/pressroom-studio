# Payments integration — paused

Paused at the owner's request on 2026-11-03. This document is the handoff for resuming work. Do not continue implementation, install services, enable payments, change repository visibility, push, or deploy without a new instruction.

## Current release and working tree

The live GitHub Pages release remains commit `a1e36a6` (matching rotation icon/cursor). The payment integration exists only as uncommitted local changes. No checkout/backend changes have been pushed or deployed. No source repository has been made private or created, and no public distribution repository has been created.

The draft backend is not production-ready. The frontend checkout is also uncommitted. Starting the existing static preview does not start the payment API; use the separate server only when work is resumed.

## Work completed locally

| File | Change |
| --- | --- |
| `dist/checkout.js` | New order-review dialog: saved design preview and variations, packaging preference, customer contact/address, quote submission, final quote, payment selection, receipt/status and fulfilment events. Retains access to the latest order in browser storage. |
| `dist/app.js` | Replaces the demo bag handler with a PNG mockup plus immutable saved-design snapshot for each order item. Connects order review to the existing bag/add controls. |
| `dist/index.html` | Updates order-button text and explains that packaging and delivery must be confirmed before payment. |
| `dist/readable-ui.css` | Adds responsive styles for the order-review dialog, item previews, forms and quote summary. |
| `server/package.json` | Separate private Node.js backend package; no third-party dependencies. Requires Node 22.13+ for the selected built-in SQLite API. |
| `server/providers.mjs` | Server-only Daraja M-Pesa Express initiation/query and PayPal Orders create/capture/query adapters. Reads selected existing credential variables from runtime secrets or referenced local environment files. M-Pesa uses KES; PayPal uses an independently approved USD amount. |
| `server/store.mjs` | SQLite persistence for orders, hashed order access tokens, payment attempts, unique receipts and transactional updates. |
| `server/commerce.mjs` | Input validation, server catalogue estimates, idempotent order creation, operator-approved quotes, payment attempt state, reconciliation, callback matching and sequential fulfilment states. |
| `server/server.mjs` | Loopback HTTP API plus static storefront hosting. Includes origin checks/CORS for the configured domains, request limits, private order authorization and periodic payment reconciliation. |
| `server/manage.mjs` | Local operator CLI for listing/reviewing orders, approving a quote, and updating fulfilment. No public administration endpoint. |
| `server/commerce.test.mjs` | Ten mocked-provider and local HTTP tests covering the draft order/payment implementation. |
| `server/.env.example` | Non-secret runtime configuration template; payments disabled by default. |
| `.gitignore` | Excludes database files, local data and the server secrets directory. Existing rules already exclude local environment files. |
| `docs/commerce-plan.md` | Original architecture and commerce rollout plan. |

The provider adapters follow the existing integration patterns and call the provider APIs directly. They do not start the Daraja test server or import Torvian's portfolio-specific sales/fulfilment service.

## Credentials and provider inspection

- Daraja reference: `../../APIs/API-Tests/daraja-package-tests/`. This test app uses **live production**, not sandbox. Some existing test routes send payment prompts, move money, register merchant configuration or reverse transactions. Do not run its test routes as health checks.
- M-Pesa library reference: `../../APIs/Mpesa-daraja-api/`.
- PayPal reference: `../torvian-portfolios/torvian-portfolios-api/src/payments.js` and `src/commerce.js`.
- Torvian's configured PayPal mode is live. Its card path uses PayPal checkout and card eligibility, not a guaranteed standalone card processor. Dodo test configuration also exists there but was not integrated into Pressroom.
- Authentication-only requests to live Daraja and live PayPal succeeded. No STK prompt, payment, capture, reversal, registration, refund or funds transfer was initiated by this work.
- A local, ignored `server/.env` was created with mode 0600. It references existing credential files by path; credential values were not copied into frontend/source files. It has `PAYMENTS_ENABLED=false`, live provider modes, and the merchant configuration from the Daraja reference. Its file paths are specific to this machine and must be reviewed before another deployment.
- `server/secrets/` exists with mode 0700 and is empty. The Cloudflare tunnel token supplied in conversation was not written into a file or used to start a connector. Do not copy it into documentation, CI or source. Rotate the conversation-shared token before a future production installation.

## Agreed domain direction

- Storefront: `https://pressroom.torviantech.com`
- Payment API and Daraja callbacks: `https://pressroomapi.torviantech.com`
- Proposed local service: `http://127.0.0.1:4180` for both, with `/api` routes handled by the backend.
- The local environment template/configuration and frontend API selection were prepared for these hostnames. The frontend uses the API hostname when accessed at the exact production storefront hostname; local preview uses same-origin `/api`.
- `cloudflared` is already installed on this Linux host. The supplied Windows `cloudflared.exe service install` command was not run.
- Dedicated `pressroom-api.service` and `pressroom-tunnel.service` do not exist. No Pressroom service was installed or started. No DNS, ingress route or Cloudflare account setting was changed.

A custom domain pointing to GitHub Pages does not change GitHub Pages' restrictions on e-commerce/commercial SaaS. The proposed production direction is to serve the commerce storefront and API through a commerce-compatible host/tunnel, retaining Pages only as a noncommercial prototype if desired.

## Draft customer and operator workflow

1. Customer selects merchandise, colour, size, quantity and artwork.
2. Adding to the order freezes a design JSON revision and mockup preview, rather than charging for a mutable editor state.
3. Customer reviews the order and requests standard/gift/custom packaging. These are preferences, not promised package contents or guaranteed availability.
4. Customer submits contact details, town/city and delivery address to request a final quote. Last-mile delivery has no courier integration yet.
5. Operator checks production feasibility and obtains packaging/delivery pricing, then approves a time-limited quote containing merchandise, packaging, delivery, total KES, optional explicit USD total, turnaround and purchase terms.
6. Customer reviews and accepts the final quote. Only then may an enabled method initiate a payment. No automatic exchange rate is invented.
7. M-Pesa sends an STK request; PayPal redirects to hosted approval and subsequently requires server-verified capture. The browser never collects an M-Pesa PIN or card details.
8. Reconciliation confirms payment before production. Repeated clicks reuse active payment attempts; ambiguous initiation results block a new charge pending reconciliation.
9. Operator records production → quality check → packed → dispatched → delivered. These are manual events, not real courier integrations.

Current fallback is **delivery quoted before payment**. Pickup availability, courier selection, coverage, prices and service commitments have not been confirmed by the owner.

## Validation completed

- `node --test server/commerce.test.mjs`: **10 tests passed**.
- Tests cover: client price manipulation, design approval, token authorization, idempotent creation, changed-payload rejection, quote acceptance/version/expiry, duplicate STK requests, uncertain-response blocking, callback/request/amount matching, independent provider confirmation, duplicate payment events, PayPal capture verification, fulfilment ordering, HTTP origin checks and private-file routing.
- `node verify-project-autosave.mjs`: passed.
- `node verify-edit-history.mjs`: passed.
- Syntax checks for the new backend modules and checkout/editor changes passed at the checked stages; `git diff --check` passed.
- Live authentication succeeded for both providers as described above. This proves credential authentication only, not that a real transaction or merchant settlement works.
- No end-to-end browser checkout test has been completed. No controlled live payment test, live callback delivery test, reboot/persistence test, production load test or courier test has been performed.
- SQLite emits Node's experimental-feature warning on this installed Node release. Pin and assess the production runtime before deployment.

## Required next work when resumed

### 1. Product and fulfilment decisions

Confirm real merchandise prices, print methods/regions, size chart, packaging contents/fees, production feasibility and turnaround, supported destinations, courier/pickup arrangements, delivery rates, cancellation/refund terms, customer support contact and any applicable tax presentation. Ensure the full-body design freedom in the mockup editor is not misrepresented as guaranteed manufacturing capability.

Keep quoting before payment until delivery can be priced reliably. Do not silently describe an estimate as a guaranteed delivery date.

### 2. Review and finish the draft

- Perform browser tests across the complete workflow, including actual front/back design approval, reload/resume, mobile, form validation, quote expiry, disabled provider states, PayPal return/cancel, duplicate clicks and connection loss.
- The current preview is one captured camera view while the design JSON contains the saved front/back surfaces. Add explicit review previews for every printed side before treating customer approval as complete.
- Review asynchronous editor changes while a preview is captured so product/colour/quantity/artwork cannot diverge from the frozen order revision.
- Review stock/supplier acceptance, packaging, taxes and discount validation. The initial server catalogue prices are still illustrative; only an operator-approved final quote is payable.
- Review all money arithmetic, limits, provider error codes and amount/currency matching against the active merchant accounts.
- Validate customer shipping addresses against the PayPal shipping/merchant-protection requirements before enabling physical-goods PayPal checkout. Verify card eligibility for this merchant; do not advertise universal card availability.
- Improve pending/uncertain payment handling with operator alerts, a durable reconciliation job queue/backoff, and a procedure for matching an initiated payment when the provider request ID was lost. Do not retry an ambiguous STK initiation blindly.
- Harden callback storage/validation and concurrent early-callback behavior. Review authenticity controls, replay handling, duplicate receipts and reconciliation failure reporting.
- Add a customer receipt/durable order-access delivery mechanism and an authenticated operator interface. The current customer UI only stores access to the latest order in browser storage.
- Decide retention/backup/encryption policies for customer information and artwork; exercise backup/restore. Review rate limits and Cloudflare proxy trust. Add operational monitoring and audit records.

### 3. Private source and public distribution

The repository is currently **public**. Do not push the draft server code or local configuration to the current public `origin` as part of a routine `git add -A`/deployment.

Prepare a private source repository and a public frontend-only distribution/build process if still desired. Establish a real build boundary (the current `dist/` is directly edited source), exclude backend, secrets, databases, internal docs and source maps from public output, and review required third-party asset licences. Existing public history cannot be made undisclosed retroactively. No repository migration or visibility change has been performed.

### 4. Cloudflare and runtime deployment

When authorized to resume, securely install a rotated tunnel token through a private token file; use the Linux `cloudflared` binary and dedicated Pressroom service rather than overwriting another application's connector.

Create and test the two hostname routes to the chosen local service, configure the API callback URL, HTTPS, exact-origin CORS, firewall/loopback binding and service restart behavior. Verify the service can read referenced secret files after restart and that the selected machine remains online. A tunnel does not provide an independent always-on host.

Do not point the commercial storefront at GitHub Pages. If Pages remains a prototype, clearly separate it from the commerce deployment and do not turn its mock prices into active checkout.

### 5. Payment activation

Keep `PAYMENTS_ENABLED=false` until the preceding steps are complete. Use independent sandbox credentials for sandbox tests; live credentials must never be sent to sandbox endpoints just because the mode was changed. Exercise the failure/cancellation/duplicate/reconciliation scenarios before activation.

After explicit authorization, verify one controlled live transaction with an agreed phone/amount and business settlement/callback result. Then enable the reviewed production flow and monitor it. Do not use the existing Daraja test server's fund-transfer or reversal routes to validate Pressroom checkout.

## Local commands for future use

These commands describe the current draft; they are not instructions to resume now. Keep payment configuration disabled during local evaluation.

```sh
node --test server/commerce.test.mjs
node --env-file=server/.env server/server.mjs
node server/manage.mjs list
node server/manage.mjs show ORDER_ID
node server/manage.mjs approve ORDER_ID /private/path/approved-quote.json
node server/manage.mjs fulfil ORDER_ID /private/path/fulfilment-update.json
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
