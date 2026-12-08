# Command Center authentication

The Command Center uses one shared password and an HMAC-signed `cc_session` cookie. There are no user accounts or third-party authentication providers. Sessions last 30 days and include a hash of the current password, so rotating the password invalidates all existing sessions. Rotating `COMMAND_CENTER_SESSION_SECRET` also invalidates all sessions.

## Environment variables

| Name | Purpose | Required? |
| --- | --- | --- |
| `COMMAND_CENTER_PASSWORD` | Shared sign-in password; any non-empty value is accepted. | Yes |
| `COMMAND_CENTER_SESSION_SECRET` | HMAC key for sessions; must be at least 32 characters. | Yes |
| `CRON_SECRET` | Bearer token for scheduled and machine sync routes. | For those machine calls |
| `ADMIN_RECOVERY_KEY` | Bearer token for `POST /api/recovery`. | For recovery |
| `COMMAND_CENTER_API_TOKEN` | Optional bearer token for read-only `GET`, `HEAD`, and `OPTIONS` requests to any `/api/*` route. | No |

If either required Command Center variable is missing or invalid, protected requests fail closed with HTTP 503. The login page remains public and explains which variable names need configuration. Secret values are never displayed by the application.

## Public and bearer exemptions

The proxy intentionally exempts the following:

- `/login`, `/api/auth/login`, and `/api/auth/logout` — the sign-in flow itself.
- `/legal/*` — public privacy policy and EULA pages required by Intuit/QuickBooks app registration.
- `POST /api/qbo/webhook` — Intuit calls this endpoint; the route verifies Intuit's HMAC signature and rejects requests when `QBO_WEBHOOK_VERIFIER_TOKEN` is unset.
- `GET /api/qbo/callback` — Intuit's OAuth redirect; the route validates a signed state cookie.
- A matching `CRON_SECRET` bearer or `x-cron-secret` header on `/api/qbo/cron`, `/api/qbo/sheet-sync`, `/api/snapshots/generate`, `/api/sync`, and `GET /api/loop-health`. The route handlers retain their own checks.
- A matching `ADMIN_RECOVERY_KEY` bearer on `POST /api/recovery`.
- A matching `COMMAND_CENTER_API_TOKEN` bearer for `GET`, `HEAD`, or `OPTIONS` on any `/api/*` route. It never authorizes mutations.

All other pages and API routes require `cc_session`. Cookie-authenticated mutating API requests also require a same-origin `Origin` header. Vercel Deployment Protection (SSO) is a separate control; preview deployments may still be behind it.

## Sign-in and bots

The browser signs in at `/login` and receives an HttpOnly, SameSite=Lax cookie. For a read-only bot request, use a placeholder token stored in the bot's environment:

```bash
curl -H "Authorization: Bearer $COMMAND_CENTER_API_TOKEN" \
  "https://maverick-command-center.vercel.app/api/campaigns"
```

Scheduled or machine routes use the cron token:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" \
  "https://maverick-command-center.vercel.app/api/loop-health"
```

Do not put real secret values in source control, documentation, shell history, or issue reports.
