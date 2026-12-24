# Vercel frontend deployment

Deploy the customer, provider and admin React applications as three separate Vercel projects.
The Express API, Socket.IO server and BullMQ workers must run on a persistent Node.js host; they should not be deployed as Vercel serverless functions.

## Recommended domains

- Customer: `customer.example.co.uk`
- Provider: `provider.example.co.uk`
- Admin: `admin.example.co.uk`
- API and Socket.IO: `api.example.co.uk`

Do not use the demo seed or sample accounts outside local development.

## Deploy the API

Use a persistent Node.js service such as Railway, Render, Fly.io or AWS EC2.

Set `NODE_ENV=production` and configure:

- `MONGODB_URI` to a MongoDB Atlas or managed MongoDB replica-set deployment
- `REDIS_URL` is optional now; configure it later for BullMQ offer expiry, notification retries, payouts and webhook recovery
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` as two distinct secrets of at least 32 characters
- `CLIENT_URL=https://customer.example.co.uk`
- `PROVIDER_URL=https://provider.example.co.uk`
- `ADMIN_URL=https://admin.example.co.uk`
- AWS SES/S3 credentials and bucket settings
- Google Maps server key
- Twilio credentials
- Stripe test credentials and webhook signing secret
- `UK_MARKETPLACE_PAYMENTS_APPROVED=false` until independent UK legal, regulatory and Stripe approvals are complete

Start the service with:

```sh
npm start --workspace @homix/server
```

Configure DNS for `api.example.co.uk`, expose HTTPS, and verify:

```text
https://api.example.co.uk/api/v1/health
```

Because the API uses a long-lived HTTP server for Socket.IO and in-process queue workers, configure the host to keep the service running and to send health-check traffic to `/api/v1/health`.

Configure Stripe with:

```text
https://api.example.co.uk/api/v1/webhooks/stripe
```

Keep the raw-body webhook handler unchanged and use the Stripe dashboard's production signing secret.

## Deploy the customer app

In Vercel:

1. Import the Homix Git repository.
2. Create a project with root directory `apps/customer`.
3. Vercel will read `vercel.json` from this directory.
4. Set `VITE_API_URL=https://api.example.co.uk/api/v1`.
5. Add `customer.example.co.uk` as the custom domain.
6. Deploy.

## Deploy the provider app

In Vercel:

1. Create another project from the same repository.
2. Set root directory `apps/provider`.
3. Set `VITE_API_URL=https://api.example.co.uk/api/v1`.
4. Add `provider.example.co.uk` as the custom domain.
5. Deploy.

## Deploy the admin app

In Vercel:

1. Create another project from the same repository.
2. Set root directory `apps/admin`.
3. Set `VITE_API_URL=https://api.example.co.uk/api/v1`.
4. Add `admin.example.co.uk` as the custom domain.
5. Deploy.

The frontend environment variables are public. Never place JWT, Stripe, AWS, Twilio or Google secret keys in a `VITE_` variable.

## Authentication and cookies

Production authentication cookies are configured as `Secure` and `SameSite=None` by the server. HTTPS is therefore required on both the frontend domains and API domain.

For the most reliable setup, place all three applications and the API on subdomains of the same registrable domain. The API CORS allow-list is controlled by:

- `CLIENT_URL`
- `PROVIDER_URL`
- `ADMIN_URL`

Use exact HTTPS origins, without a trailing path.

## First production account setup

Create the super-admin locally using the server bootstrap command only after configuring production database credentials:

```sh
npm run bootstrap:super-admin --workspace @homix/server
```

The command reads `SUPER_ADMIN_*` values from the server environment. Do not commit the bootstrap password or run the local demo seed against production.

## Required post-deployment checks

1. Open each frontend over HTTPS.
2. Confirm `/api/v1/health` reports `application: ok` and `database: connected`.
3. Register and log in through the customer app.
4. Verify CSRF and HTTP-only cookies in browser developer tools.
5. Verify provider and admin login through their separate domains.
6. Test Stripe in test mode and replay a Stripe webhook event.
7. Verify Socket.IO notifications connect with credentials.
8. Verify private S3 document downloads.
9. Run the frontend builds and server tests before publishing live traffic.

Do not enable live Stripe payments until the live Stripe account, UK regulatory/legal review and reconciliation procedures are complete.
