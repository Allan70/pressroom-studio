# Commerce and M-Pesa rollout

Status: **paused at the owner’s request, 2026-11-03**. A local draft checkout/backend has since been implemented and tested with mocked payments. Nothing has been pushed or deployed. See [payments-integration-status.md](payments-integration-status.md) for the exact changes, completed checks, limitations and remaining implementation plan. No live payments, repository visibility changes, or hosting changes have been made.

## Decide what is sold

Confirm whether the business sells custom printed merchandise, studio access/licences, or both. The existing catalogue, prices, shopping bag and fulfilment are illustrative. Do not enable charges against those prices until the business confirms the offer.

For merchandise, confirm product specifications, print methods and printable regions, size chart, stock/production availability, packaging options and prices, delivery areas and rates, production lead times, returns/cancellation rules, and the business contact details. For studio access, confirm licence scope, duration, account entitlement, delivery of access, price, and refund terms. Do not describe software access as a physical delivery.

## Repository and deployment structure

- Private source repository: editable application source, backend code, tests, infrastructure and deployment workflows. Store secrets in the runtime secret manager and CI secrets, never committed files.
- Public static distribution repository (optional): only the generated public website files, required asset licences and `.nojekyll`. Exclude backend source, `.env` files, source maps, credentials, internal documents and build caches. Publishing browser files inherently makes those files inspectable.
- Build in private CI and publish only an explicit output directory. Use a narrowly scoped GitHub App token or repository deploy key for a separate distribution repository; the source repository's default Actions token does not automatically authorize writes to a different repository.
- Deploy the commercial storefront to a host whose terms support commerce. Retain GitHub Pages only as a noncommercial prototype if desired. Do not switch the existing public repository to private until the replacement deployment has been verified.
- The current `dist/` contains directly editable application JavaScript, rather than the output of a separate source build. Establish a source/build boundary before treating a public `dist` mirror as a compiled distribution.
- Previously public source and Git history may already have been copied. Making a repository private does not undo prior disclosure. Any credential ever exposed requires replacement.

GitHub Pages supports static sites, not a payment API. A private source repository can have a public Pages site on eligible paid GitHub plans, but that does not override Pages' commerce restrictions.

## Merchandise customer journey

1. Design: choose product, colour, size and quantity; save front/back artwork and placement as an immutable order revision.
2. Review: show actual product specifications, selected variations, front/back previews, print method, artwork approval and itemized price. Separate mockup appearance from the printer's supported production dimensions.
3. Packaging: show available packaging with descriptions, contents, preview where available, and any additional cost. Show only confirmed options.
4. Delivery: select supported pickup or delivery, enter the required recipient details, show service area eligibility, delivery charge and the production plus transit estimate.
5. Final review: show merchandise, artwork revision, quantities, packaging, delivery details, subtotal, discounts, taxes if applicable, fees and total KES; show the business's cancellation/refund terms before confirming.
6. Payment: customer enters a Kenyan M-Pesa number and explicitly presses a button labelled with the payable amount. Send one STK request, then show pending, paid, cancelled, failed or timed-out status. Never request an M-Pesa PIN in the website.
7. Receipt and fulfilment: show the verified order reference, payment reference, approved design and selected service details. Track production, quality check, packaging, dispatch/pickup and completion with real updates from the operator.

Do not promise delivery dates, package contents or stock availability until supplied by the business. Do not mark an order paid merely because a phone prompt was sent.

## Payment backend

Store products, authoritative prices, service availability, orders, artwork revisions, payment attempts, receipts and fulfilment events in durable storage. The browser sends selections; the server calculates totals and returns an expiring quote. Keep uploaded artwork private and attach it to the order's fixed design revision. Validate ownership/access for every order and private design endpoint.

Suggested endpoints:

- `POST /quotes`: validate product, quantity, packaging and destination; calculate payable KES and expiry.
- `POST /orders`: accept a valid quote and approved artwork revision; create a pending order using an idempotency key.
- `POST /orders/:id/payments/mpesa`: validate the order, phone and eligibility; obtain the Daraja OAuth token and initiate M-Pesa Express server-side. Associate the returned request IDs with exactly one payment attempt.
- `POST /payments/mpesa/callback/:opaqueToken`: durably record and deduplicate results. Do not assume the callback body is authenticated merely because it resembles Safaricom data. Use provider-supported verification and reconciliation, request-ID matching, expected amount/account checks, and unique receipt constraints before confirming payment.
- `GET /orders/:id`: return status only to its owner or a scoped, unguessable order-access token.
- Operator-only fulfilment endpoints: record real production/dispatch/pickup events with access control and an audit trail.

Persist an attempt before initiating STK. Block simultaneous duplicate attempts. Reconcile uncertain network responses rather than immediately initiating another charge. Store callbacks durably, process idempotently, and query pending transactions when callbacks are missing. Treat provider timeouts and ambiguous results as pending reconciliation, not proof that no charge occurred. Never start production twice after repeated callbacks.

Keep Daraja consumer key/secret, shortcode passkey and other credentials in backend environment secrets. Use sandbox credentials first. Configure a public HTTPS callback and rate limits; avoid logging secrets, full phone numbers or artwork data. Determine the Till/Paybill transaction configuration from the actual Safaricom business setup.

## Release gates

1. Confirm the offer, commercial terms and fulfilment details.
2. Choose the commerce-compatible frontend and backend hosting; provision durable storage.
3. Prepare and validate private-source deployment before changing repository visibility or the live URL.
4. Implement order review and quote validation; connect M-Pesa sandbox.
5. Exercise success, customer cancellation, insufficient funds, duplicate clicks/callbacks, lost callback, timeout, network interruption and reconciliation. Test that client-side price changes cannot alter charges.
6. Configure production credentials securely and verify a controlled real transaction against the business account before opening checkout.

## Primary references

- GitHub Pages limits, including commercial-use restrictions: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- GitHub Pages hosting and repository visibility: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- Safaricom Daraja portal (confirm current M-Pesa Express configuration in the merchant's account): https://developer.safaricom.co.ke/
- Safaricom integration document describing STK requests and callback delivery limitations: https://www.safaricom.co.ke/images/Downloads/Tender_Documents/EOI_Safaricom_M-PESA_Integration_V1_002.pdf
