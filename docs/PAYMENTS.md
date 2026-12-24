# Stripe payments and Connect

## Architecture and responsibilities

The current implementation uses Stripe Connect Accounts v2 with hosted Express onboarding and recipient/transfer capability. Customer payment uses Stripe Checkout and a platform PaymentIntent with a booking `transfer_group`. The platform does not create a destination charge at checkout because job matching may still change the assigned provider.

The charge is initially made to the platform. After job completion and `CONNECT_PAYOUT_RELEASE_DELAY_HOURS`, a BullMQ worker transfers the provider share to the currently assigned connected account, then requests a payout from that account. Stripe webhook events, rather than a local assumption, determine whether the payout is paid. Refunds debit the platform charge; when a provider transfer already exists, the platform separately requests a proportional transfer reversal. Refunds, chargebacks, Stripe fees and interim funds therefore expose the platform to financial and operational responsibility.

This technical architecture is **not** a conclusion that the platform is permitted to receive, control, safeguard or transmit customer funds. Obtain specialist UK payments-regulatory, consumer-law, tax and Stripe approval for the specific business model and funds flow before enabling live charges. The environment flag is an operator-controlled safety gate only; setting it is not legal approval or authorization from Stripe.

## Local test-mode setup

1. Use Stripe test-mode credentials only. Configure the root `.env` with:
   - `STRIPE_SECRET_KEY=sk_test_...`
   - `STRIPE_WEBHOOK_SECRET=whsec_...`
   - `REDIS_URL=redis://localhost:6379` for queued notification and payout work
   - `CONNECT_PAYOUT_RELEASE_DELAY_HOURS=0` only for isolated development testing
2. Start MongoDB, Redis, the API, and all required frontend apps using the commands in [Development setup](DEVELOPMENT_SETUP.md).
3. Forward Stripe test events to the raw-body webhook route:

   ```powershell
   stripe listen --forward-to http://localhost:4000/api/v1/webhooks/stripe
   ```

   Set `STRIPE_WEBHOOK_SECRET` to the webhook signing secret printed by Stripe CLI, then restart the API.
4. Create or approve a provider in the application and open **Earnings and payouts**. Complete Stripe's hosted test onboarding. A provider must have active transfer capability and the platform must have configured manual payouts before customer checkout is enabled.
5. Create a booking as a customer. Checkout redirects to Stripe; test card numbers and authentication scenarios should come from Stripe's current test documentation. The booking only confirms after a verified webhook reports the successful payment.
6. To test payout release, complete the booking through the customer/provider workflow and allow the worker to process it. `0` delay does not make funds immediately available; Stripe balance availability and webhook outcomes remain authoritative.

Enable customer email receipts in Stripe settings if you want Stripe to email receipts; Checkout completion alone does not guarantee receipt delivery.

Do not use production account details or live keys for local tests. Tests run without calling Stripe and must use injected/mock clients.

## Webhook configuration

Register `POST /api/v1/webhooks/stripe` with Stripe and keep the signing secret private. The endpoint validates Stripe's signature against the raw request body, stores event IDs for idempotent processing, and returns a retryable failure if processing fails. Replayed events can be retried from Stripe after investigating the stored failure.

Subscribe to the event types used by the implementation:

- Checkout and PaymentIntent: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `payment_intent.processing`, `payment_intent.payment_failed`, `payment_intent.succeeded`
- Refunds and disputes: `refund.created`, `refund.updated`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`
- Connect accounts and funds: `account.updated`, `v2.core.account.updated`, `v2.core.account[configuration.recipient].capability_status_updated`, `transfer.created`, `balance.available`
- Payouts: `payout.created`, `payout.updated`, `payout.paid`, `payout.failed`

Enable the relevant Connect account events for the platform/connected-account context Stripe requires. Confirm event names and API-version compatibility in the Stripe dashboard before deployment.

## API routes

- `POST /api/v1/payments/customer/bookings/:bookingId/checkout` — authenticated customer; requires CSRF and `Idempotency-Key`.
- `GET /api/v1/payments/customer/bookings/:bookingId` — authenticated booking owner payment status.
- `POST /api/v1/payments/provider/connect/onboarding-link` and `GET /api/v1/payments/provider/connect/status` — authenticated provider.
- `GET /api/v1/payments/admin/records` — admin with `finance:read`.
- `POST /api/v1/payments/admin/bookings/:bookingId/refunds` — finance admin with `finance:manage`; requires CSRF and `Idempotency-Key`.
- `POST /api/v1/payments/admin/payouts/:payoutId/retry` — finance admin with `finance:manage`; retries only a failed payout after provider Connect eligibility is verified.
- `POST /api/v1/webhooks/stripe` — public Stripe endpoint; signature verification is mandatory.

## Idempotency and recovery

Checkout and Stripe-side transfers, payouts and refunds use stable idempotency keys. Webhook event IDs are persisted; failed deliveries can be replayed by Stripe and recovered from Stripe's Events API through BullMQ when Redis is available. BullMQ retries payout and notification jobs with backoff. Payout records become `paid` only after a Stripe payout webhook. Finance admins can retry failed payout records; each new Stripe payout attempt has a distinct idempotency key and the prior Stripe payout ID is retained. A refund may have multiple records when its amount spans multiple customer charges; inspect each refund status and transfer-recovery status in the admin Finance screen.

Review failed webhook event records, payout states and transfer-recovery errors as part of operational reconciliation. Do not edit immutable ledger entries to force a balance match; investigate and record corrections as separate audited adjustments. Stripe's balance and transaction reports remain authoritative for settlement reconciliation.

## Live-processing gate

The API rejects live Stripe operations unless `STRIPE_SECRET_KEY` is a live key and `UK_MARKETPLACE_PAYMENTS_APPROVED=true`. Production additionally requires live credentials and this flag. Do not set the flag until the business has documented and approved the funds flow, Stripe has approved the integration/account, the necessary UK regulatory/legal assessment is complete, webhook subscriptions are configured, and refund/dispute/payout reconciliation procedures are operational. Test-mode success is not evidence that live payment processing is ready.
