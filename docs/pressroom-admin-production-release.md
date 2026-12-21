# Pressroom Admin production release

The Cloudflare Worker `pressroom-admin` builds only from `release/pressroom-admin` in this repository. Changes to the editor or storefront on `main` are not an admin release. The initial build uses `admin/wrangler.production-check.jsonc`: no public or preview URL, routes, live data binding, background jobs, or writes. Do not present this closed build as available to staff.

Before connecting `pressroomadmin.torvian.work`, verify the exact owner-only Cloudflare Access policy and separate staff Firebase allowlist, then deploy the tested read-only configuration. The admin must use a dedicated credential for its commerce reads, never the existing credential that authorizes payments or order writes. Put runtime secrets in Cloudflare, not the repository or build logs. Keep previews disabled. Don't copy staging credentials or configure the storefront, payments, or fulfillment here.

Smoke test from a signed-out browser and an approved staff session. Verify that writes remain disabled and report exactly which live reads were tested. If Access or authorization is wrong, detach the admin hostname and keep alternate URLs disabled.
