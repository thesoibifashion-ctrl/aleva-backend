# Aleva access-token authentication

Aleva customer and admin authentication uses stateless Bearer access tokens with a fixed seven-day lifetime. The shared flow is implemented by `src/services/auth.service.ts`, `src/controllers/auth.controller.ts`, and `src/middleware/auth.ts`.

## Sign-in

Email-code sign-in uses:

1. `POST /api/auth/request-code` with `{ "email": "customer@example.com" }`.
2. `POST /api/auth/verify-code` with `{ "email": "customer@example.com", "code": "123456" }`.

The backend returns:

```json
{
  "success": true,
  "message": "Signed in",
  "data": {
    "accessToken": "<JWT>",
    "tokenType": "Bearer",
    "expiresIn": "7d",
    "user": {
      "id": "<profile-id>",
      "email": "customer@example.com",
      "fullName": "<profile-name>",
      "phone": null,
      "avatarUrl": null,
      "preferredContactMethod": null,
      "country": null,
      "state": null,
      "city": null,
      "address": null,
      "role": "customer",
      "isActive": true
    }
  }
}
```

No refresh token is returned or set as a cookie. Google OAuth at `GET /api/auth/google` and `GET /api/auth/google/callback` returns the same session shape. The short-lived signed Google OAuth state cookie remains for callback CSRF protection; it is not an application session.

Customer and admin accounts use these same sign-in methods. Their existing `profiles.role` is preserved and placed into the JWT. Admin accounts must be provisioned with `admin` or `super_admin` role through the existing operational process; the backend does not provide a separate admin login endpoint.

## Authenticated requests

Send the access token on protected requests:

```http
Authorization: Bearer <accessToken>
```

The backend verifies the JWT signature using `JWT_SECRET`, requires the HS256 algorithm and subject, and resolves the current user from the database. Missing, invalid, or expired access tokens return 401. Disabled accounts remain denied. Existing role hierarchy and resource ownership checks are unchanged.

## Logout and expiration

`POST /api/auth/logout` returns the standard signed-out success response and does not revoke a token. Access tokens are stateless; the frontend must discard its token. A token already issued remains valid until its seven-day expiration unless the associated user is disabled or removed. After expiry, the customer or admin signs in again.

## Refresh-token storage

The Aleva authentication routes no longer create, rotate, validate, or revoke refresh tokens. The prior refresh-token repository, migrations, and database table remain in the repository/database as unused legacy storage; they are retained rather than removed as part of this change. They are not imported by the current Aleva authentication service.

Google Calendar separately stores and uses a Google OAuth refresh token. That integration is unrelated and remains unchanged.

## Environment

Required application authentication configuration: `JWT_SECRET`. The seven-day lifetime is fixed in the auth service. `JWT_EXPIRES_IN`, `REFRESH_TOKEN_EXPIRES_IN`, `REFRESH_TOKEN_ROTATION_GRACE_PERIOD_SECONDS`, and `REFRESH_COOKIE_SAME_SITE` are no longer read by application configuration.
