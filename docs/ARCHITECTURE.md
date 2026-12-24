# Architecture

## Monorepo

```text
apps/
  customer/       Customer-facing React + Vite application
  provider/       Independent service-provider React + Vite application
  admin/          Marketplace-operations React + Vite application
packages/
  shared/         Cross-application constants and API response conventions
server/
  src/
    config/       Validated environment and MongoDB connection
    middleware/   API error handling
    routes/       Versioned HTTP routes
    app.js        Express middleware and route composition
    realtime.js   Socket.IO server attachment
    server.js     HTTP server lifecycle and startup
docs/
```

The repository root is an npm-workspaces project. Each frontend is independently runnable and buildable. The applications use React Router, Redux Toolkit and a credential-aware Axios client; Tailwind CSS and shared brand colour conventions provide the initial design system. Each app owns its UI and Redux store; cross-app API conventions and service category constants live in `@homix/shared`.

The API is a single Express application served over Node's HTTP server with a Socket.IO endpoint attached. Request flow passes through Helmet, CORS, request logging, JSON/url-encoded parsers, cookie parsing and rate limiting before versioned routes. Not-found and centralized error handlers terminate the request pipeline.

Mongoose connection state is exposed by the health route. MongoDB can be omitted for UI-only local work; if a URI is configured, connection failures stop startup rather than being hidden. Production startup requires a MongoDB URI and distinct, sufficiently long JWT secrets.

## API convention

Successful responses use `{ "success": true, "message": "...", "data": ... }`. Errors use `{ "success": false, "message": "...", "details": ... }`, where `details` is included for validation issues. The initial health route is `GET /api/v1/health`.

## Security foundation

HTTP security headers, origin allow-listing with credentials, HTTP-only-cookie parsing, request-size limits, configurable rate limiting and centralized error responses are configured in the API. Secrets are read from environment variables, never from frontend bundles.

Phase 2 adds bcrypt password hashing, short-lived JWT access cookies, rotating refresh sessions, role/account-status authorization, CSRF validation, Zod request validation, login lockout, password-reset verification, and an admin audit log. Provider approval remains an explicit administrator status transition: registration does not activate a provider automatically.

Phase 3 adds Mongoose-backed categories, services, dynamic questions, add-ons, pricing rules, postcode service areas and persisted estimates. The customer catalog exposes active services only. Admin APIs manage the catalog; estimate totals are calculated and stored by the server in pence with a pricing-rule version and breakdown. Publishing requires an active category, pricing rule and service area. Catalog image uploads use bounded multipart handling, JPEG/PNG/WebP content detection and S3 storage.

## Booking and scheduling

Phase 4 adds booking, immutable estimate/address snapshots, schedule locks, status history, cancellation/reschedule requests, support requests, booking policy and provider weekly availability models. Booking creation accepts a customer-owned, unexpired server estimate rather than a client-supplied price. The snapshot records the GBP total in pence, the pricing-rule version and the estimate breakdown.

The customer API is mounted at `/api/v1/bookings` and supports slot lookup, booking creation with an `Idempotency-Key`, paginated history/details, support requests, and cancellation/reschedule requests. `/api/v1/providers/me/availability` manages weekly windows; `/api/v1/providers/me/bookings` lists the provider's assigned bookings. Admin booking policy, request review, status transitions and provider assignment are under `/api/v1/admin/bookings`.

Scheduling uses `Europe/London` to interpret local windows and dates, including GMT/BST transitions. Provider eligibility checks active status, service category, postcode, weekly availability and existing locks. Unique provider/15-minute bucket records provide atomic conflict prevention, including when a MongoDB standalone deployment cannot use transactions. Booking and status-history writes use transactions when supported. Idempotency keys prevent duplicate booking creation.

The default `before_confirmation` payment policy leaves bookings pending until a verified Stripe Checkout payment webhook confirms the charge. An administrator may set `paymentRequirement` to `none` for booking-flow testing or deployments that intentionally do not require payment. Cancellation policies are configurable and default to manual review; configuration does not determine legal entitlement and should be reviewed for UK consumer-law compliance.

## Provider onboarding and job matching

Phase 5 adds provider profile verification and an explicit admin review process. Provider identity and compliance documents are stored as private S3 objects; metadata is held in `ProviderDocument`, and short-lived download URLs are issued only to the owner or an authorised admin. Matching ignores suspended or unapproved accounts and requires current approved identity/right-to-work/qualification documents where applicable. Insurance-required services are matched only to providers with approved, unexpired insurance.

Provider availability supports recurring Europe/London windows, breaks, date overrides, holidays and an online/offline flag. Date overrides can create an availability window even when a provider has no weekly window for that weekday. Job matching ranks eligible providers by travel distance (when the Maps service can resolve it), preferred availability, experience, rating, completed-job history and offer-response reliability. It issues one offer at a time; MongoDB conditional updates and unique offer/schedule indexes prevent duplicate claims. BullMQ/Redis expires offers and advances the candidate list. Production requires `REDIS_URL`; local development without Redis expires pending offers when the provider fetches offers.

Provider actions are restricted to assigned jobs and validated booking-state transitions. Before/after photos use private S3 storage. Extension requests do not alter price or duration until the customer approves; approval also checks provider working hours and atomically claims added schedule buckets. Earnings are calculated from completed booking snapshots and explicitly separated from payout records. Review/rating workflows and provider support-ticket management are also not implemented in this phase.

## Admin operations (Phase 6)

The admin React app uses API permissions as the enforcement boundary. `operations`, `finance` and `support` roles receive distinct permission sets; `super_admin` bypasses those sets. User and provider detail routes, booking searches/details, analytics, finance, support, dispute and CMS routes are mounted under `/api/v1/admin`. Admin permission checks remain required even where a parent admin router has authenticated the request.

`/api/v1/admin/analytics` aggregates bookings, provider/customer counts, payout entries and category/provider performance with optional inclusive `from`/`to` dates. Trend dates use `Europe/London`. `/api/v1/admin/finance` exposes payout records, pending cancellation refund requests and failed-payment booking states; `/api/v1/payments/admin/records` provides transaction, refund and ledger records to finance-authorised administrators.

Support tickets are mounted at `/api/v1/support/tickets` for customers/providers and `/api/v1/admin/support/tickets` for administrators. Requester responses remove internal notes. Disputes are mounted at `/api/v1/disputes` and `/api/v1/admin/disputes`; participants can open/respond to one dispute per booking, and an administrator records an immutable resolution with an audit event. Any adjustment amount is metadata only and requires a separate financial action. Evidence is currently stored as bounded text notes, not uploaded files.

CMS admin CRUD is under `/api/v1/admin/cms`; public readers can only see published records under `/api/v1/content`. Content is plain text and metadata; clients must not interpret body strings as trusted HTML. Mutations write admin audit entries. Image upload and rich-content rendering are not part of this implementation.

## Payments, Connect and notifications (Phase 7)

Stripe Connect uses Accounts v2 hosted Express onboarding with recipient transfer capability. Customer Checkout charges the platform and groups charges by booking; provider transfers are delayed until confirmed job completion because the assigned provider can change during matching. Transfers and connected-account payouts are recorded separately. Refunds can span multiple Stripe charges and reverse prior provider transfers where applicable. Stripe webhooks are signature-verified against raw request bodies and deduplicated by event ID. The admin finance screen reads Stripe transactions, refunds, ledger entries and payout records; refund actions are audited and permission-gated.

BullMQ/Redis handles payout release and notification delivery. Email/SMS delivery respects per-user notification preferences, and Socket.IO delivers authenticated in-app events. Provider onboarding, Checkout redirects, refund processing and payout status require Stripe test-mode configuration for end-to-end testing. Live operations are gated on explicit configuration but still require independent UK legal/regulatory review, Stripe approval and operational reconciliation; see [Stripe payments](PAYMENTS.md).
