# Phase 8 Feature Status

Phase 8 is in progress. This status distinguishes implemented behavior from integrations or workflows that still require work.

## Implemented in this phase

- **Reviews:** completed-booking-only customer reviews; unique review per booking; provider and service ratings; written feedback; verified booking labels; pending/published/rejected/hidden moderation; review reports; permissioned admin queue and audit records.
- **Retention (partial):** save/remove active services and previously booked approved providers; rebook through the existing service booking flow.
- **Maps (partial):** server-side UK Google Places autocomplete and place details; postcode validation; existing postcode geocoding/distance estimation; customer/provider directions links. Location access is user-initiated; continuous provider tracking is not implemented.
- **Job proof:** existing private S3 work-photo uploads, signed access URLs, start/completion timestamps, and customer completion approval are available from the earlier booking/provider work.
- **Support (partial):** existing booking-linked tickets and customer/provider/admin messages, internal notes, assignment, escalation/status handling; secure ticket attachments are not implemented.
- **Security:** catalog mutation audit logging remediation; see `SECURITY_AUDIT.md`.
- **Performance (partial):** admin module routes are lazy-loaded; existing paginated APIs and lazy-loaded images remain. No broad cache or query performance project was completed.

## Not implemented or not production-validated

- Coupon creation/redemption, usage accounting, referral codes, and referral rewards.
- Customer and provider memberships, recurring billing, renewal/cancellation handling, and Stripe Billing webhooks.
- Automated recurring booking creation/requests, provider recommendations, reminder/rebooking campaigns, and complete saved-services/provider management screens.
- Secure support-ticket attachment upload/download and dispute-evidence file attachment workflows.
- Full Google Maps mapping/geocoding/address workflows beyond the autocomplete/place-detail path; no production API configuration was verified.
- Playwright end-to-end journeys for customer, provider, and administrator.
- Responsive visual checks across mobile, tablet, and desktop.
- External-service integration tests for Maps, S3, Stripe Billing, SES, Twilio, and Redis.

## Production caveats

- Phase 8 must not be considered complete until the missing functionality above is implemented and tested.
- Stripe live payments remain subject to the existing technical gate, Stripe approval, and specialist UK regulatory/legal review.
- External credentials and service configuration must be supplied through deployment secrets; no credentials are committed here.
