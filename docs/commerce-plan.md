# Commerce and M-Pesa rollout

Status: **serverless API deployed, storefront HTTPS active, 2026-12-06**. GitHub Pages hosts the static storefront; a Cloudflare Worker and SQLite Durable Object backend provide the API without a user-managed server. No live payments have been initiated. See [payments-integration-status.md](payments-integration-status.md) for current DNS, certificate and deployment details.

## Decide what is sold

Confirm whether the business sells custom printed merchandise, studio access/licences, or both. The current direct-payment flow charges the server-calculated merchandise price from the catalogue; confirm those prices before accepting real customer orders. Packaging and delivery are excluded from that charge and may require separate payment before dispatch.

For merchandise, confirm product specifications, print methods and printable regions, size chart, stock/production availability, packaging options and prices, delivery areas and rates, production lead times, returns/cancellation rules, and the business contact details. For studio access, confirm licence scope, duration, account entitlement, delivery of access, price, and refund terms. Do not describe software access as a physical delivery.

## Repository and deployment structure

- Private source repository: editable application source, backend code, tests, infrastructure and deployment workflows. Store secrets in the runtime secret manager and CI secrets, never committed files.
- Public static distribution repository (optional): only the generated public website files, required asset licences and `.nojekyll`. Exclude backend source, `.env` files, source maps, credentials, internal documents and build caches. Publishing browser files inherently makes those files inspectable.
- Build in private CI and publish only an explicit output directory. Use a narrowly scoped GitHub App token or repository deploy key for a separate distribution repository; the source repository's default Actions token does not automatically authorize writes to a different repository.
- Keep the static storefront on GitHub Pages and deploy the payment API separately as a Cloudflare Worker. The API Worker must not depend on a workstation or tunnel.
- The current `dist/` contains directly editable application JavaScript, rather than the output of a separate source build. Establish a source/build boundary before treating a public `dist` mirror as a compiled distribution.
- Previously public source and Git history may already have been copied. Making a repository private does not undo prior disclosure. Any credential ever exposed requires replacement.

GitHub Pages supports static sites, not a payment API. A private source repository can have a public Pages site on eligible paid GitHub plans, but that does not override Pages' commerce restrictions.

## Merchandise customer journey

1. Design: choose product, colour, size and quantity; save front/back artwork and placement as an immutable order revision.
2. Review: show actual product specifications, selected variations, front/back previews, print method, artwork approval and itemized price. Separate mockup appearance from the printer's supported production dimensions.
3. Packaging: collect the customer's preference; clearly state that packaging is excluded from this payment and may be charged separately before dispatch.
4. Delivery: collect recipient details. Delivery rates are not configured; clearly state that delivery is excluded from this payment and may be charged separately before dispatch.
5. Final review: show the artwork revision, quantity, server-calculated merchandise amount due now, and packaging/delivery exclusions before confirming.
6. Payment: customer enters a Kenyan M-Pesa number and explicitly presses **Make payment** with the exact merchandise amount. The backend creates a Torvian Payments SDK request using whole KES, a reference of at most 12 allowed characters and a persisted attempt UUID as `idempotencyKey`. Show pending, succeeded, failed or cancelled status. Fulfill only after `verifyPayment` reports `succeeded`. Never request an M-Pesa PIN in the website.
7. Receipt and fulfilment: show the verified order reference, payment reference, approved design and selected service details. Track production, quality check, packaging, dispatch/pickup and completion with real updates from the operator.

Do not imply delivery or packaging is included or free until the business confirms its policy. Do not promise delivery dates, package contents or stock availability until supplied by the business. Do not mark an order paid merely because a phone prompt was sent.

## Payment backend

Store products, authoritative prices, service availability, orders, artwork revisions, payment attempts, receipts and fulfilment events in durable storage. The browser sends selections; the server calculates the merchandise total from its catalogue and returns a payment summary. Keep uploaded artwork private and attach it to the order's fixed design revision. Validate ownership/access for every order and private design endpoint.

Suggested endpoints:

- `POST /orders`: validate product and artwork, calculate the merchandise total from server catalogue prices, and create a payment-ready order using an idempotency key. Clearly disclose that packaging/delivery are excluded.
- `POST /orders/:id/payments/mpesa`: validate the order, phone and eligibility; call `createPayment` server-side with amount, short reference and the persisted attempt ID as `idempotencyKey`. Store the returned payment ID against that attempt.
- `GET /orders/:id`: reconcile pending M-Pesa attempts through Torvian `verifyPayment` and return status only to the order owner. Mark the order paid and begin fulfilment only when the verified payment status is `succeeded`.
- `GET /orders/:id`: return status only to its owner or a scoped, unguessable order-access token.
- Authenticated Worker operator endpoints: approve quotes and record production/dispatch/pickup events; keep the operator token server-side.

Persist an attempt before initiating STK. Block simultaneous duplicate attempts. Reconcile uncertain network responses rather than immediately initiating another charge. Store callbacks durably, process idempotently, and query pending transactions when callbacks are missing. Treat provider timeouts and ambiguous results as pending reconciliation, not proof that no charge occurred. Never start production twice after repeated callbacks.

Keep `TORVIAN_API_KEY` in backend environment secrets (the backend temporarily accepts `TORVIAN_PAYMENTS_API_KEY` for compatibility). Do not expose it to the frontend. Use whole KES and references of up to 12 alphanumeric, hyphen or underscore characters. Reuse the same idempotency key when retrying the same payment attempt. Avoid logging secrets, full phone numbers or artwork data.

## Release gates

1. Confirm catalogue prices, commercial terms, and the separate packaging/delivery collection process.
2. Choose the commerce-compatible frontend and backend hosting; provision durable storage.
3. Prepare and validate private-source deployment before changing repository visibility or the live URL.
4. Implement order review and direct merchandise payment; connect M-Pesa sandbox.
5. Exercise success, customer cancellation, insufficient funds, duplicate clicks/callbacks, lost callback, timeout, network interruption and reconciliation. Test that client-side price changes cannot alter charges.
6. Configure production credentials securely and verify a controlled real transaction against the business account before opening checkout.

## Primary references

- GitHub Pages limits, including commercial-use restrictions: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- GitHub Pages hosting and repository visibility: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- Safaricom Daraja portal (confirm current M-Pesa Express configuration in the merchant's account): https://developer.safaricom.co.ke/
- Safaricom integration document describing STK requests and callback delivery limitations: https://www.safaricom.co.ke/images/Downloads/Tender_Documents/EOI_Safaricom_M-PESA_Integration_V1_002.pdf
