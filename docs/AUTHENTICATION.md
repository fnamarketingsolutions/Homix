# Authentication and user management

## Cookie authentication

The API uses short-lived JWT access cookies and rotating refresh cookies. CSRF is required for state-changing requests. Separate application cookie names prevent customer, provider and admin sessions on different apps from overriding each other.

Both access and refresh cookies are `HttpOnly`; the CSRF cookie is readable by the JavaScript app and paired with the `X-CSRF-Token` header. Cookies use `Secure` in production and `SameSite=Lax`.

All registration and recovery state-changing endpoints require a CSRF token obtained from `GET /api/v1/auth/csrf`.

## Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/auth/csrf` | Get a CSRF token and cookie |
| `POST` | `/api/v1/auth/register/customer` | Register a customer |
| `POST` | `/api/v1/auth/register/provider` | Register a pending provider |
| `POST` | `/api/v1/auth/login` | Customer/provider login |
| `POST` | `/api/v1/auth/admin/login` | Admin/super-admin login |
| `POST` | `/api/v1/auth/logout` | Revoke the current session |
| `POST` | `/api/v1/auth/refresh` | Rotate the refresh session |
| `POST` | `/api/v1/auth/verify-email` | Verify an email token |
| `POST` | `/api/v1/auth/resend-verification` | Resend email verification |
| `POST` | `/api/v1/auth/verify-phone` | Verify a provider OTP |
| `POST` | `/api/v1/auth/resend-phone-verification` | Resend a provider OTP |
| `POST` | `/api/v1/auth/forgot-password` | Request password reset |
| `POST` | `/api/v1/auth/reset-password` | Reset a password or activate an invited admin |
| `GET` | `/api/v1/auth/me` | Return the current user |
| `GET/PATCH` | `/api/v1/customers/me` | Read or update customer profile |
| `POST` | `/api/v1/customers/me/addresses` | Create a saved address |
| `PATCH` | `/api/v1/customers/me/addresses/:addressId` | Update an address |
| `PATCH` | `/api/v1/customers/me/addresses/:addressId/default` | Select a default address |
| `DELETE` | `/api/v1/customers/me/addresses/:addressId` | Delete an address |
| `GET/PATCH` | `/api/v1/providers/me` | Read or update provider onboarding |
| `POST` | `/api/v1/providers/me/onboarding/submit` | Submit the provider application for review |
| `GET` | `/api/v1/admin/users` | Paginated, filterable user directory |
| `POST` | `/api/v1/admin/users/admins` | Invite an admin as super admin |
| `PATCH` | `/api/v1/admin/users/:userId/status` | Change account status |
| `GET` | `/api/v1/admin/audit-logs` | Paginated administrator audit trail |

## Provider approval

Provider registration creates a `pending` provider. Email and phone verification do not activate the account. Completion of provider onboarding creates a review submission, but provider activation requires a platform administrator to set the account status to `active`.

## Development-safe adapters

In development and test environments, email and SMS deliveries use local logging or an in-memory test delivery list instead of live AWS SES or Twilio credentials. Production requires AWS SES and Twilio configuration. Public registration always creates customer or provider roles; admin accounts require a super-admin bootstrap or a super-admin invitation.

## Super-admin bootstrap

Set `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, and `SUPER_ADMIN_NAME`, then run:

```powershell
npm run bootstrap:super-admin --workspace @homix/server
```

This command creates the initial super-admin only if the email is not already registered. Do not retain bootstrap credentials in source control or application environments after the initial setup.
