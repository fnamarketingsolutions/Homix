# Development setup

## Prerequisites

- Node.js 20+ and npm 10+
- MongoDB 7+ for database-connected development

## Install

From the monorepo root, copy `.env.example` to `.env`, configure a local MongoDB URI if desired, then run:

```powershell
npm install
```

Frontend environment examples are in each `apps/<application>/.env.example`. Copy one to that app's `.env` only when overriding the API URL.

## Run applications

Run each command in its own terminal from the repository root:

```powershell
npm run dev:server
npm run dev:customer
npm run dev:provider
npm run dev:admin
```

URLs:

- Customer: http://localhost:5173
- Provider: http://localhost:5174
- Admin: http://localhost:5175
- API health: http://localhost:4000/api/v1/health

The API starts without a configured MongoDB URI for UI-only development and reports its disconnected state in the health response. If `MONGODB_URI` is configured, MongoDB must be reachable for API startup to succeed.

## Build and test

```powershell
npm run build
npm test --workspace @homix/server
```

The production frontend output is generated under each application's `dist/` folder. Start the API with `npm start --workspace @homix/server`.

For authentication endpoints, flows and the one-time super-admin bootstrap, see [Authentication](AUTHENTICATION.md).

## Booking development

Phase 4 booking routes require authenticated customer, provider or admin sessions. After publishing a service with its pricing and service area configured, a customer can request a server-priced estimate and continue through address, postcode availability, date/time selection and booking creation. Providers configure weekly availability in the provider app; the schedule uses `Europe/London` and stores booking instants in UTC.

The default booking policy is `before_confirmation`, so the API creates `pending_payment` bookings until payment is confirmed by Stripe webhooks. For local booking-flow testing without Stripe, an administrator can set the booking policy to `none`; this confirms a booking without payment. Keep cancellation rules on manual review unless your product/legal team has configured them with appropriate UK consumer-law advice.

Run the booking integration and state/DST tests, along with all other backend tests, using `npm test --workspace @homix/server`. The test suite uses an isolated in-memory MongoDB instance.

## Provider operations

Provider applications remain pending until email and phone verification, profile completion, document review and admin approval are complete. To exercise matching locally, create an approved provider profile, mark current identity and (when applicable) right-to-work/qualification documents approved, set service areas and availability, and configure the booking policy to `none`. The provider app exposes offers, assigned jobs, availability, private work-photo links, extension requests and estimated earnings.

Use Redis for offer expiry/retries and payment/payout/notification jobs in deployed or production-like environments; `NODE_ENV=production` requires `REDIS_URL`. If Redis is omitted in development, overdue offers are expired on the provider's next offer-list request and notification delivery runs inline. Configure `MATCHING_OFFER_TTL_SECONDS` to set the response period. Set `GOOGLE_MAPS_API_KEY` in the server environment to enable Places address autocomplete; without it, customers can enter the full address manually, and matching uses other ranking factors when coordinates are unavailable.

Provider compliance documents and job photos require a private S3 bucket. Keep the bucket private and use server-side IAM permissions; presigned URLs expire quickly. Catalog images can use a separate public CDN/base URL. Stripe Connect onboarding and payouts are described in [Stripe payments](PAYMENTS.md).

## Admin operations

Start the admin app with `npm run dev:admin` and sign in using a bootstrapped super-admin or an invited administrator. Admin invitations are available only to super-admins; select `operations`, `finance` or `support` to provision the corresponding permissions. The API enforces the permission matrix independently of the React navigation.

Admin analytics and finance reports use database aggregates and accept optional `from` and `to` query parameters in `YYYY-MM-DD` form. Finance administrators can view Stripe records and initiate audited refunds through the admin finance screen. Support uses the admin support desk and requester-facing pages in customer/provider apps. CMS exposes published plain-text content via `/api/v1/content`; do not store executable HTML.

Dispute text evidence is currently limited to notes. File evidence, provider/customer review workflows, CMS image uploads and automatic Stripe dispute adjustments are not implemented. Do not use booking totals as evidence that money was collected.

## Service catalog

With `MONGODB_URI` configured and MongoDB running, seed the initial editable catalog:

```powershell
npm run seed:catalog --workspace @homix/server
```

This idempotently creates three active categories and 15 unpublished services with configurable intake questions. It does not invent service prices or postcodes. Sign in to the admin app, add a pricing rule and supported postcode areas, then publish the service; services cannot be published without those prerequisites.

Service and category image uploads use server-side S3 storage. Configure `AWS_REGION` and `AWS_S3_BUCKET`, and set `AWS_S3_PUBLIC_BASE_URL` to a public CDN/base URL for customer-visible images. In production, use an appropriately secured bucket/CDN and the server's AWS instance role rather than static access keys. Customer-uploaded service photos are restricted to JPEG, PNG or WebP and 10 MB per image.

### Complete local demo dataset

For local development only, the full demo seeder adds detailed category/service descriptions, dynamic questions, add-ons, illustrative GBP pricing and commission rules, example Greater Manchester postcodes, demo accounts and availability, three operational bookings, a review, a dispute, support tickets and CMS content. The policy pages are saved as unpublished drafts.

The demo data is synthetic. Seed prices and postcode coverage are examples only, provider verification records are fictional, and the sample bookings do not represent collected money. The seeder creates no Stripe transactions, ledger entries, refunds or payouts. It initializes a no-payment local booking policy only when no default policy exists; existing policy settings are preserved.

Run this from PowerShell after configuring `MONGODB_URI` to point to a MongoDB instance on `localhost`, `127.0.0.1` or `::1`:

```powershell
$env:ALLOW_LOCAL_DEMO_SEED = "YES"
$env:SEED_DEMO_PASSWORD = Read-Host "Enter a local-only password (12+ characters, upper/lowercase and number)"
npm run seed:demo:local --workspace @homix/server
Remove-Item Env:ALLOW_LOCAL_DEMO_SEED
Remove-Item Env:SEED_DEMO_PASSWORD
```

The command refuses to run unless `NODE_ENV=development`, the explicit confirmation is set, and the MongoDB URI uses a loopback host. Demo accounts use the password entered above:

- Customer: `demo.customer@homix.test`
- Providers: `demo.provider.cleaning@homix.test`, `demo.provider.handyman@homix.test`, `demo.provider.assembly@homix.test`
- Operations admin: `demo.admin@homix.test`

The seed is idempotent and preserves unrelated records. It updates only the dedicated demo accounts and seeded catalog/content records. Never use these accounts, sample prices, verification fixtures or postcode coverage in production.

### Staging demo dataset

Use the staging seeder only for a dedicated staging MongoDB database that is never used for live customer or payment operations.

Run it with production-shaped environment variables but without starting the API locally:

```powershell
$env:ALLOW_STAGING_DEMO_SEED = "YES"
$env:SEED_DEMO_PASSWORD = Read-Host "Enter staging-only password"
npm run seed:demo:staging --workspace @homix/server
Remove-Item Env:ALLOW_STAGING_DEMO_SEED
Remove-Item Env:SEED_DEMO_PASSWORD
```

The staging guard refuses loopback MongoDB targets and requires explicit confirmation. It creates the five dedicated demo accounts, full catalog, availability, provider identity fixtures, operational records and CMS content. Rotate any database credential before using an existing URI that has appeared in logs or source files.

## Production environment

Set `NODE_ENV=production`, `MONGODB_URI`, and two distinct random JWT secrets of at least 32 characters before starting the API. Configure real external service credentials only in the server environment or a managed secret store. Review [Environment variables](ENVIRONMENT_VARIABLES.md) before deployment.
