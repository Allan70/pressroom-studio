# Creator storefronts and merch marketplace

## Implementation status

The first foundation slice is implemented in the private Cloudflare Worker and static Pages app. It adds additive Durable Object storage for shops, admin-token-only shop/listing publishing, and public read endpoints for published shops. The storefront UI appears only when the Worker returns `marketplaceEnabled: true`. The Worker flag is currently `false`.

This is not yet an open creator marketplace: creators cannot sign in or manage their own stores, and buyers cannot purchase marketplace listings. Listings require a saved Pressroom design snapshot plus a PNG mockup; the server hashes the design to create an immutable revision and uses the existing server-owned product price. Public APIs return only published stores/listings and omit editable design JSON. The current payment account collects to the platform and has no seller settlement flow, so marketplace checkout remains disabled. Existing platform checkout is unchanged.

For an operator-managed preview, set `PRESSROOM_API_URL` and `PRESSROOM_ADMIN_TOKEN` in the private server environment, then use `node server/worker-admin.mjs shops` or `node server/worker-admin.mjs save-shop path/to/shop.json`. A shop JSON contains `slug`, `name`, optional `description`, `status` (`draft` or `published`) and `listings`. Each listing contains `title`, optional `description`, `productID`, `status`, a matching exported `design` object, and a PNG `preview` data URL. Product price is set by the server from the existing catalog. Keep the Worker flag off until seller ownership and settlement are ready; admin tokens must never be placed in the Pages app.

## Goal

Let a designer publish a shareable storefront containing their approved merchandise designs. Customers can browse one creator's products, choose variants, pay, and track fulfillment. Keep the existing Pressroom editor and platform-owned checkout working throughout the rollout.

## Current baseline

- The public site is a static GitHub Pages app with a 3D editor and a general product collection.
- The creator call-to-action currently loads a sample design into the editor; it does not create or host a real creator store.
- The deployed Worker owns one shared order store and one platform Torvian Payments credential. Marketplace listing storage and admin publishing now exist, but there are no creator accounts/self-service ownership, seller settlements, or courier integrations.
- Current M-PESA collections are made to the platform's payment account. This does not provide automatic marketplace splits or creator payouts.

## Compatibility rules

1. Preserve existing `#studio` and `#collection` navigation, product IDs, editor project files, product-price calculation, checkout UI, and customer order-access tokens.
2. Keep the current `/api/orders`, `/api/orders/:id`, and `/api/orders/:id/payments` contract available for existing platform-owned orders. Do not reinterpret an old order as belonging to a creator.
3. Add marketplace routes and data fields alongside the current paths. Existing orders receive an implicit platform-store owner; new store/seller fields are optional for legacy records.
4. Use additive, repeatable schema migrations. Do not rename/drop current tables or fields while deploying the first marketplace release.
5. Snapshot the listing name, design revision, product/variant, price, seller, and store onto each order item. Later listing edits must not rewrite an accepted order.
6. Keep creator ownership and private order access server-verified. Never trust a submitted seller ID, store owner ID, price, or payout destination from browser data.
7. Keep the marketplace behind a feature flag until authenticated store ownership, order isolation, and a full successful payment/fulfillment path have been verified.

## Proposed MVP

### Creator stores

- A creator has an authenticated account and can create one draft store with a unique, reserved-name-safe slug, display name, profile image, description, and support/contact policy.
- A creator publishes/unpublishes the store and manages listings. Public visitors can read only published stores and active listings.
- First URL format: `https://pressroom.torviantech.com/#/shop/{slug}`. This works on the existing static host without changing DNS or requiring one Worker/site deployment per creator. Custom domains can come later.
- A listing references an existing Pressroom product and an immutable design revision. It supplies seller-approved variants and a price; the API validates the product and calculates the payable total.

### Customer purchase

- The storefront displays the creator identity, product/mockup, available variants, item price, packaging/delivery terms, production estimate, and refund/contact terms before payment.
- Keep the first release to one creator per order. It avoids cart splitting and payment allocation across multiple sellers.
- Add a separate marketplace order-creation path that accepts listing IDs and selections. The server loads prices and design snapshots from storage; it must not accept client totals or altered artwork revisions.
- Reuse the existing customer order token pattern and payment-attempt reconciliation. Store `storeId` and `sellerId` on new marketplace orders while leaving them absent on legacy orders.
- Add creator-only order views that can see only orders assigned to their store. Keep platform operator access separate and audited.

### Fulfillment

- Begin with manual fulfillment tracking in an authenticated creator/operator order view. Capture production, packaging, pickup/dispatch, delivery reference, and status updates.
- Do not claim that a courier, print partner, or nationwide delivery is connected until a real provider integration and coverage/pricing rules exist.
- Make it clear to buyers whether the creator/platform ships the order, whether pickup is available, and whether packaging/delivery are included in the amount paid.

## Payments and seller settlement gate

The current Torvian key is a platform application credential. The current M-PESA flow collects to the platform's merchant account; it does not establish creator identity, split proceeds, or automatically pay creators.

Before enabling marketplace payments, choose and document one settlement model:

1. **Platform merchant of record:** confirm the platform is responsible for collecting customer funds, refunds, disputes, taxes, creator terms, and manual/automated seller settlement. Define commission and payout timing.
2. **Connected seller accounts:** confirm the provider supports creator onboarding/subaccounts and verified split payouts, then integrate and test those provider capabilities.

Do not silently call platform collections “creator payouts.” Do not collect live marketplace payments until the settlement model, refund/chargeback responsibility, seller identity checks, and accounting reconciliation are approved. Keep platform-owned direct checkout available independently.

## Additive data/API design

Suggested records:

- `creatorAccounts`: authentication subject, status, created/updated timestamps.
- `shops`: ID, owner account ID, slug, public profile, status (`draft`, `published`, `suspended`), fulfillment/refund policies.
- `listings`: ID, shop ID, product ID, immutable design JSON/revision, media references, variant availability, server-owned price/currency, status.
- Marketplace orders/items: retain the existing order/payment state model, with nullable `shopId`, `sellerId`, and immutable listing snapshots on marketplace orders only.
- Settlement ledger (later phase): gross collection, fees, refunds, adjustments, seller payable, payout reference/status. Never derive balances only from mutable order JSON.

Suggested new routes; the current platform routes remain intact:

- `GET /api/shops/:slug` — public published shop and active listings.
- `POST /api/creator/shops`, `PATCH /api/creator/shops/:id` — authenticated owner operations.
- `POST/PATCH /api/creator/shops/:id/listings/:listingId` — authenticated listing management.
- `GET /api/creator/shops/:id/orders` — authenticated, store-scoped order list.
- `POST /api/marketplace/orders` — server-priced order from listing IDs and selected variants.
- `GET /api/marketplace/orders/:id` and payment routes — order-token protected buyer access, reusing verified provider reconciliation.

## Delivery plan

1. **Decisions and threat model:** select creator authentication, seller settlement model, commission, refunds/support ownership, product/print capabilities, shipping fees, and platform-vs-creator fulfillment responsibility.
2. **Read-only foundation:** additive shop/listing schema and public published-store API behind a disabled-by-default feature flag. Verify legacy checkout and existing order reads are unchanged.
3. **Private creator preview:** authenticated account/store CRUD and listing management for a small allowlist. Check ownership isolation and immutable design snapshots.
4. **Buyer flow:** one-seller marketplace storefront and checkout. Keep marketplace payments disabled until the settlement gate is complete; test amount tampering, duplicate attempts, cancellation, failure, verified success, and order access separation.
5. **Limited launch:** enable approved stores and settlement model with manual reconciliation and explicit fulfillment terms. Monitor payment/order states before broad onboarding.
6. **Scale:** add multi-seller carts, creator payouts, print/ship integrations, custom domains, tax automation, and seller analytics as separate features after the one-store flow is stable.

## Release acceptance criteria

- The current Pressroom product flow still works without marketplace data or login.
- Legacy order IDs/tokens/statuses continue to read and reconcile.
- A creator cannot edit another creator's store, listing, orders, or payout information by changing an ID.
- Public users cannot read draft/suspended stores or private customer/order details.
- The server calculates each listing price; checkout shows an immutable order snapshot.
- An unverified payment never marks an order paid or triggers fulfillment.
- Marketplace feature flag can be disabled without affecting platform-owned checkout.
- Backup/restore, audit history, abuse reporting, creator suspension, and customer support procedures are documented before onboarding the public.
