# Phase 8 QA Report

## Result

Phase 8 is **not complete**. The implemented Phase 8 work is documented here; unimplemented requirements remain explicitly tracked in `FEATURE_STATUS.md`.

## Automated checks

- Backend: `npm test --workspace @homix/server` — 32 tests passed, 0 failed.
- Frontend production build: `npm run build` — customer, provider, and admin builds passed.
- The admin main JavaScript chunk is approximately 412 KB after route-level lazy loading. Customer and provider main chunks are below 500 KB.
- Vite reports dependency annotation warnings from Zod; they do not fail the build.
- Browser smoke checks at 390 px, 768 px, and 1366 px found no horizontal overflow on the customer homepage or provider/admin sign-in pages. This is not a full responsive review of every screen.
- Fixed the React Hook Form input ref warning in the provider and admin sign-in forms; browser reload checks no longer reported it.

## Implemented and exercised

- Booking reviews are restricted to the owning customer and completed bookings; the unique booking index prevents duplicates.
- Reviews remain private until moderation. Publishing and hiding reviews recalculates provider and service ratings.
- Customers and providers can report published reviews; duplicate reports are rejected and admin decisions are permission-checked and audited.
- Catalog administrator mutations now write audit events with actor, request context, and bounded before/after snapshots.
- Favorite services/providers are customer-owned. Providers can only be favorited after a completed booking and approval.
- UK Places autocomplete/detail API routes keep the Maps API key server-side; the booking form consumes suggestions and directions are opened only after an explicit click. The test covered invalid input and the missing-key response; a configured Google success path was not exercised in this environment.
- Existing private job-photo storage and authenticated booking access remain in place.

## Not validated

- No Playwright end-to-end suite is configured or was run. The three requested full cross-role journeys are not covered end to end.
- Responsive layouts were not manually exercised across every screen at mobile, tablet, and desktop sizes.
- Google Places, S3, Stripe Billing, SES, Twilio, Redis, and production MongoDB were not externally exercised in this QA run.
- No live or test-mode Stripe calls were made. Existing Stripe Checkout/webhook coverage uses injected mocks.
- No credentials from the root `.env` were inspected or included in this report.

## Release blockers

Do not treat this phase as production-ready. Coupons/referrals, memberships, recurring booking requests, support attachments, and several retention features remain unimplemented. Complete the items in `FEATURE_STATUS.md`, configure the required external services, run real integration checks, and obtain the relevant UK compliance/security reviews before launch.
