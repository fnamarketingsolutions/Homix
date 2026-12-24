# Homix Marketplace

Phases 1–7 of a Greater Manchester home services marketplace: project foundation, authentication, configurable service catalog and pricing, customer bookings, provider operations and matching, admin operations, and a Stripe Connect payment foundation. The npm-workspaces monorepo contains independent customer, provider and admin React applications, a shared conventions package, and an Express/Mongoose API.

## Requirements

- Node.js 20 or later
- npm 10 or later
- MongoDB for database-backed local development

## Quick start

1. Copy the root `.env.example` to `.env` and adjust local settings.
2. Install dependencies from the repository root:

   ```powershell
   npm install
   ```

3. Start the server and each application in separate terminals:

   ```powershell
   npm run dev:server
   npm run dev:customer
   npm run dev:provider
   npm run dev:admin
   ```

The customer, provider and admin apps are available at ports 5173, 5174 and 5175. The API listens on port 4000; `GET /api/v1/health` reports API and MongoDB connectivity. If `MONGODB_URI` is unset, the API can start for UI work and reports the database as disconnected. A configured but unreachable MongoDB instance causes startup to fail explicitly.

Each frontend can also be started in its own workspace using `npm run dev --workspace @homix/customer` (or `@homix/provider` / `@homix/admin`). See [Development setup](docs/DEVELOPMENT_SETUP.md) for build and test commands and [Environment variables](docs/ENVIRONMENT_VARIABLES.md) for configuration details.

## Implemented foundations

Phase 1 provides the application shells, navigation, shared response conventions, security middleware, environment validation, MongoDB connection setup and health reporting.

Phase 2 provides role-based customer, provider and admin authentication; email and phone verification adapters; password reset; rotating refresh sessions; CSRF protection; saved customer addresses; provider onboarding; and protected admin user/audit management.

Phase 3 provides an admin-managed service catalog, configurable service questions and add-ons, postcode-based availability, and server-calculated pricing estimates. Seed the initial three categories and 15 unpublished services after configuring MongoDB:

```powershell
npm run seed:catalog --workspace @homix/server
```

For a complete, local-only demo dataset with illustrative pricing, questions, postcodes, demo accounts, bookings, operations and CMS content, see [Development setup](docs/DEVELOPMENT_SETUP.md). Do not use demo seed data in production.

In the admin app, configure pricing and service areas before publishing services created by the basic catalog seeder. See [Development setup](docs/DEVELOPMENT_SETUP.md) for setup details.

Phase 4 adds customer booking and booking-management flows, provider weekly availability, UK-timezone slot matching, booking status history, customer support and cancellation/reschedule requests. Booking estimates and pricing-rule versions are snapshotted at booking time. The server uses unique provider/time-slot locks to prevent conflicts and uses MongoDB transactions when the deployment supports them.

The default booking policy requires payment before confirmation; Phase 7 connects this state to Stripe Checkout and verified payment webhooks. Configuring the admin policy to `none` allows local booking-flow testing without payment. Cancellation outcomes default to manual review; operators must configure policies with appropriate UK consumer-law advice.

Phase 5 adds provider onboarding, private compliance documents, admin verification, weekly and date-specific availability, offer expiry through BullMQ, ranked sequential job offers, provider job status/photo actions, customer-approved extensions, and estimated earnings/payout history. Providers stay restricted until verified; matching checks active account status, valid documents, service qualifications, insurance requirements, service area and schedule. Redis is optional; without it, expired offers are processed when a provider requests their offer list and notification delivery runs inline. Configure private S3 access for compliance documents and work photos.

Phase 7 adds Stripe-hosted provider onboarding, customer Checkout sessions, signed/idempotent webhook processing, refund tracking and transfer reversals, payout release jobs, financial ledger entries, notification delivery, and admin payment/refund views. The selected separate-charges-and-transfers flow means the platform initially receives charges and bears associated refund/dispute responsibilities; it is not legal approval to hold or transmit funds. Live processing remains blocked unless `UK_MARKETPLACE_PAYMENTS_APPROVED=true` is explicitly configured alongside live Stripe credentials. See [Stripe payments](docs/PAYMENTS.md) before attempting test-mode or production setup. Provider review/ratings are not complete.

## Phase 6: admin operations foundation

The admin app now includes permission-gated analytics, customer/provider detail views, booking search and detail/timeline views, eligible-provider reassignment, a finance report, support-ticket management, dispute review/decisions, and CMS content CRUD. Customer and provider apps can open support requests and participate in booking disputes. Admin CMS mutations, support changes and dispute decisions are audited; internal support notes are hidden from requesters.

Admin roles are `super_admin`, `operations`, `finance` and `support`. API permission checks are authoritative; navigation and controls also reflect the current administrator's permissions. Analytics and finance totals come from stored MongoDB records and are date-filterable.

**Important limitations:** Dispute adjustments are not automatically settled; dispute evidence currently supports text notes, not file uploads. Provider customer-review/rating workflows and dedicated review screens are not implemented. CMS content is plain text/metadata and does not provide banner image uploads or rich HTML rendering. Payment processing is not production-ready until Stripe test flows, operational reconciliation, required account approvals, and independent UK legal/compliance review have been completed.

Admin account setup is covered in [Authentication](docs/AUTHENTICATION.md). For admin API scopes and data limitations, see [Architecture](docs/ARCHITECTURE.md).

Run the backend tests and production builds with:

```powershell
npm test --workspace @homix/server
npm run build
```

See [Development setup](docs/DEVELOPMENT_SETUP.md) and [Architecture](docs/ARCHITECTURE.md) for booking workflow details.

For public deployments, see [Vercel frontend deployment](docs/VERCEL_DEPLOYMENT.md).
