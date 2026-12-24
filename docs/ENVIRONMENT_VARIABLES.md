# Environment variables

The root `.env.example` documents API and integration settings. Do not commit `.env` files or real credentials. The frontend `.env.example` files contain only the public API base URL; never put server secrets in a `VITE_` variable.

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | No | `development`, `test` or `production`; defaults to development. |
| `PORT` | No | API port; defaults to `4000`. |
| `MONGODB_URI` | Production | Mongoose connection URI. Optional for UI-only local development. |
| `JWT_ACCESS_SECRET` | Production | Private access-token signing secret; production minimum 32 characters. |
| `JWT_REFRESH_SECRET` | Production | Separate private refresh-token signing secret; production minimum 32 characters. |
| `BCRYPT_ROUNDS` | No | Password hash cost; defaults to `12` and must be at least `10` in production. |
| `ACCESS_TOKEN_TTL_SECONDS` | No | Access-token lifetime; defaults to `600` seconds. |
| `REFRESH_TOKEN_DAYS` | No | Rotating refresh-session lifetime; defaults to `30` days. |
| `EMAIL_VERIFICATION_HOURS` | No | Email verification link lifetime; defaults to `24` hours. |
| `PASSWORD_RESET_HOURS` | No | Password reset/invitation link lifetime; defaults to `1` hour. |
| `CLIENT_URL` | No | Customer app origin; defaults to `http://localhost:5173`. |
| `PROVIDER_URL` | No | Provider app origin; defaults to `http://localhost:5174`. |
| `ADMIN_URL` | No | Admin app origin; defaults to `http://localhost:5175`. |
| `AWS_REGION` | Optional | AWS region for server-side AWS services. Required only when SES/S3 is configured. |
| `AWS_S3_BUCKET` | Integration | S3 bucket name for catalog images, provider verification documents and private job photos. |
| `AWS_S3_PUBLIC_BASE_URL` | Integration | Public CDN/base URL used to render uploaded catalog images. |
| `AWS_ACCESS_KEY_ID` | Integration | AWS access key; prefer an EC2 instance role in deployed environments. |
| `AWS_SECRET_ACCESS_KEY` | Integration | AWS secret; store in a secret manager, never in the frontend. |
| `AWS_SES_FROM_EMAIL` | Optional | Verified SES sender email address. Production email is skipped until this and AWS credentials are configured. |
| `STRIPE_SECRET_KEY` | Integration | Private Stripe API key. |
| `STRIPE_WEBHOOK_SECRET` | Integration | Stripe webhook signature secret. |
| `UK_MARKETPLACE_PAYMENTS_APPROVED` | Production gate | Must be `true` before the API will use live Stripe credentials; set only after legal/compliance approval of the marketplace funds flow. |
| `CONNECT_PAYOUT_RELEASE_DELAY_HOURS` | No | Delay after verified booking completion before attempting provider payout; defaults to `24`, bounded to 0–720 hours. |
| `GOOGLE_MAPS_API_KEY` | Integration | Server-side Maps/Geocoding key with API restrictions. |
| `TWILIO_ACCOUNT_SID` | Optional | Twilio account identifier. |
| `TWILIO_AUTH_TOKEN` | Optional | Private Twilio token. |
| `TWILIO_FROM_NUMBER` | Optional | Twilio-owned E.164 sender number for SMS verification. SMS is skipped until all three values are configured. |
| `REDIS_URL` | Optional | Redis connection URL used by BullMQ for provider offers, notification delivery, payout release and webhook recovery. When omitted, notifications use inline delivery and Redis-dependent offer/payout/webhook queues are unavailable. |
| `MATCHING_OFFER_TTL_SECONDS` | No | Provider job-offer response window; defaults to `1800` seconds and is bounded to 60–86400 seconds. |
| `JSON_BODY_LIMIT` | No | JSON and form request size limit; defaults to `1mb`. |
| `RATE_LIMIT_WINDOW_MS` | No | Rate-limit window duration; defaults to `900000`. |
| `RATE_LIMIT_MAX` | No | Requests allowed per IP within the window; defaults to `100`. |
| `VITE_API_URL` | Frontend | Public API base URL; defaults to `http://localhost:4000/api/v1`. |
| `SUPER_ADMIN_EMAIL` | Bootstrap only | Initial super-admin email for the one-time bootstrap command. |
| `SUPER_ADMIN_PASSWORD` | Bootstrap only | Strong one-time bootstrap password; do not commit or log it. |
| `SUPER_ADMIN_NAME` | Bootstrap only | Initial super-admin display name. |

Integration credentials are placeholders only in `.env.example`. No production credentials are included. Catalog image uploads require S3 configuration; use an EC2 instance role in deployed environments and configure an appropriate public CDN/base URL for displayed images. Payment setup and mandatory live-processing caveats are documented in [Stripe payments](PAYMENTS.md).
