# Authentication API — Frontend Developer Guide

**Base URL:** `http://localhost:3000/`  
**Content-Type:** `application/json` (all requests and responses)  
**Authorization:** `Bearer <access_token>` header (required on protected routes)

---

## Table of Contents

1. [Overview](#overview)
2. [Authentication Levels](#authentication-levels)
3. [How the Login Flow Works](#how-the-login-flow-works)
4. [Public Routes — Login Flow](#public-routes--login-flow)
   - [POST /auth/login](#post-authlogin)
   - [POST /auth/first-login/change-password](#post-authfirst-loginchange-password)
   - [POST /auth/mfa/email-otp](#post-authmfaemail-otp)
   - [POST /auth/mfa/totp](#post-authmfatotp)
   - [POST /auth/mfa/totp/confirm](#post-authmfatotpconfirm)
   - [GET /auth/mfa/security-question](#get-authmfasecurity-question)
   - [POST /auth/mfa/security-question](#post-authmfasecurity-question)
   - [POST /auth/mfa/security-question/setup](#post-authmfasecurity-questionsetup)
5. [Protected Routes — Requires Token](#protected-routes--requires-token)
   - [POST /auth/logout](#post-authlogout)
   - [GET /auth/sessions](#get-authsessions)
   - [POST /auth/password/change](#post-authpasswordchange)
6. [Admin Routes — IT Admin Only (L4)](#admin-routes--it-admin-only-l4)
   - [POST /auth/admin/accounts](#post-authadminaccounts)
   - [POST /auth/admin/accounts/:id/unlock](#post-authadminaccountsidunlock)
   - [PATCH /auth/admin/accounts/:id/auth-level](#patch-authadminaccountsidauth-level)
   - [POST /auth/admin/accounts/:id/reset-password](#post-authadminaccountsidreset-password)
   - [GET /auth/admin/accounts/:id/audit-log](#get-authadminaccountsidaudit-log)
7. [Error Reference](#error-reference)
8. [Password Policy Rules](#password-policy-rules)
9. [Complete Flow Diagrams](#complete-flow-diagrams)

---

## Overview

This API uses a **stateful JWT** approach. On successful login, the server returns a signed `access_token`. Pass it in every protected request as:

```
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5...
```

Tokens expire after **60 minutes**. When a token expires the user must log in again. There is no refresh token — re-authentication is required.

---

## Authentication Levels

Different user types are assigned different security levels. The login flow adds more steps depending on the level.

| Level | Name | Steps Required | Who Gets It |
|-------|------|---------------|-------------|
| L1 | Basic | Password only | Most students, contractors |
| L2 | Standard | Password → Email OTP | Faculty, admin staff, researchers |
| L3 | High | Password → Email OTP → TOTP app | Department heads, HR/Payroll |
| L4 | Critical | Password → Email OTP → TOTP → Security question | IT admins only |

> **Note:** International exchange students are automatically set to L2.

---

## How the Login Flow Works

The login process is **step-by-step** using a `challenge_id` that you pass between steps. Think of it as a session token for the login process itself — it expires in **10 minutes**.

```
Step 1: POST /auth/login
        ↓ Returns challenge_id (L2/L3/L4) OR session token (L1) OR password_change_required

Step 2: POST /auth/mfa/email-otp   (L2, L3, L4)
        ↓ Returns session token (L2) OR challenge_id for next step (L3, L4)

Step 3: POST /auth/mfa/totp        (L3, L4)
        ↓ Returns session token (L3) OR challenge_id for next step (L4)

Step 4: POST /auth/mfa/security-question  (L4 only)
        ↓ Returns session token
```

Once you receive `status: "session_created"` with a `session` object, login is complete.

---

## Public Routes — Login Flow

> No Authorization header needed for any route in this section.

---

### POST /auth/login

**Step 1 for all users.** Validates username and password.

**Request body:**
```json
{
  "username": "john.doe",
  "password": "MyP@ssw0rd!"
}
```

---

**Response — L1 user (login complete):**
```json
{
  "status": "session_created",
  "session": {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5...",
    "expires_at": "2025-01-15T11:00:00.000Z",
    "identity_id": "STU-2024-00042",
    "username": "john.doe",
    "auth_level": "L1"
  }
}
```
→ Store the `access_token`. Login is done.

---

**Response — L2/L3/L4 user (MFA required):**
```json
{
  "status": "mfa_required",
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "next_step": "email_otp"
}
```
→ Save the `challenge_id`, proceed to [POST /auth/mfa/email-otp](#post-authmfaemail-otp).  
→ An OTP code was automatically sent to the user's registered email.

---

**Response — First-time login (password change required):**
```json
{
  "status": "password_change_required",
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
}
```
→ Redirect to a password change form. Proceed to [POST /auth/first-login/change-password](#post-authfirst-loginchange-password).

---

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 401 | `INVALID_CREDENTIALS` | Wrong username or password |
| 423 | `ACCOUNT_LOCKED` | Account locked after 5 failed attempts |

**Locked account error example:**
```json
{
  "error": "Account locked until 2025-01-15T10:45:00.000Z. Contact your system administrator.",
  "code": "ACCOUNT_LOCKED"
}
```

---

### POST /auth/first-login/change-password

**Only called when login returns `status: "password_change_required"`.**  
Forces the user to set a new password before continuing.

**Request body:**
```json
{
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "new_password": "NewSecure@Pass1!"
}
```

**Response — L1 user (complete after password change):**
```json
{
  "status": "session_created",
  "session": {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5...",
    "expires_at": "2025-01-15T11:00:00.000Z",
    "identity_id": "STU-2024-00042",
    "username": "john.doe",
    "auth_level": "L1"
  }
}
```

**Response — L2/L3/L4 user (MFA continues after password change):**
```json
{
  "status": "next_step",
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "next_step": "email_otp"
}
```
→ An OTP was sent. Proceed to [POST /auth/mfa/email-otp](#post-authmfaemail-otp).

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 400 | `CHALLENGE_EXPIRED` | challenge_id is expired or invalid |
| 422 | `PASSWORD_POLICY_VIOLATION` | New password doesn't meet the policy |
| 422 | `PASSWORD_REUSE` | Password was used in the last 5 passwords |

**Password policy violation example:**
```json
{
  "error": "Password must be at least 8 characters long. Password must contain at least one special character.",
  "code": "PASSWORD_POLICY_VIOLATION"
}
```
→ Display the full `error` string to the user — it contains all violations at once.

---

### POST /auth/mfa/email-otp

**Step 2 (L2, L3, L4).** The user enters the 6-digit code sent to their email.

**Request body:**
```json
{
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "otp": "482910"
}
```

---

**Response — L2 user (login complete):**
```json
{
  "status": "session_created",
  "session": {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5...",
    "expires_at": "2025-01-15T11:00:00.000Z",
    "identity_id": "FAC-2024-00011",
    "username": "prof.smith",
    "auth_level": "L2"
  }
}
```

---

**Response — L3/L4 user, TOTP already configured:**
```json
{
  "status": "next_step",
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "next_step": "totp"
}
```
→ Show the TOTP input screen. Proceed to [POST /auth/mfa/totp](#post-authmfatotp).

---

**Response — L3/L4 user, TOTP not yet configured (first time):**
```json
{
  "status": "setup_required",
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "next_step": "totp",
  "totp_setup": {
    "secret": "JBSWY3DPEHPK3PXP",
    "qr_code_url": "data:image/png;base64,iVBORw0KGgoAAAANS...",
    "backup_codes": [
      "A1B2C3D4",
      "E5F6G7H8",
      "I9J0K1L2",
      "M3N4O5P6",
      "Q7R8S9T0",
      "U1V2W3X4",
      "Y5Z6A7B8",
      "C9D0E1F2"
    ]
  }
}
```
→ **Display the QR code** (`qr_code_url` is a ready-to-use `<img>` src) so the user scans it with Google Authenticator, Authy, etc.  
→ **Show backup codes** — tell the user to save them. They are shown **once only**.  
→ After the user scans and enters their first code, call [POST /auth/mfa/totp/confirm](#post-authmfatotpconfirm).

---

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 400 | `INVALID_OTP` | Wrong code |
| 400 | `OTP_EXPIRED` | Code expired (10 minute window) |
| 400 | `CHALLENGE_EXPIRED` | challenge_id expired |

---

### POST /auth/mfa/totp

**Step 3 (L3, L4).** The user enters the 6-digit code from their authenticator app.  
Also accepts an 8-character backup code if the user has lost their device.

**Request body:**
```json
{
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "totp_token": "847291"
}
```

With a backup code:
```json
{
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "totp_token": "A1B2C3D4"
}
```

---

**Response — L3 user (login complete):**
```json
{
  "status": "session_created",
  "session": {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5...",
    "expires_at": "2025-01-15T11:00:00.000Z",
    "identity_id": "STF-2024-00007",
    "username": "hr.manager",
    "auth_level": "L3"
  }
}
```

---

**Response — L4 user, security question configured:**
```json
{
  "status": "next_step",
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "next_step": "security_question"
}
```
→ Proceed to [GET /auth/mfa/security-question](#get-authmfasecurity-question) to fetch the question text, then [POST /auth/mfa/security-question](#post-authmfasecurity-question).

---

**Response — L4 user, no security question configured yet (first time):**
```json
{
  "status": "setup_required",
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "next_step": "security_question"
}
```
→ Show a form to set up a security question. Proceed to [POST /auth/mfa/security-question/setup](#post-authmfasecurity-questionsetup).

---

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 400 | `INVALID_TOTP` | Wrong code or expired backup code |
| 400 | `MFA_NOT_CONFIGURED` | TOTP not set up for this account |
| 400 | `CHALLENGE_EXPIRED` | challenge_id expired |

---

### POST /auth/mfa/totp/confirm

**Only called during TOTP first-time setup** (when `/mfa/email-otp` returned `status: "setup_required"`).  
Confirms the user's authenticator app is working before proceeding.

**Request body:**
```json
{
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "totp_token": "847291"
}
```

**Response — L3 (complete):**
```json
{
  "status": "session_created",
  "session": { ... }
}
```

**Response — L4 (continue to security question):**
```json
{
  "status": "next_step",
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "next_step": "security_question"
}
```

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 400 | `INVALID_TOTP` | Code is wrong — user should re-check their app |
| 400 | `CHALLENGE_EXPIRED` | challenge_id expired |

---

### GET /auth/mfa/security-question

**Fetches the security question text** to display to the user before they answer.  
Call this before showing the security question input screen.

**Query parameters:**

| Param | Required | Description |
|-------|----------|-------------|
| `challenge_id` | ✅ | The active challenge ID |

**Example:**
```
GET /api/auth/mfa/security-question?challenge_id=a1b2c3d4-e5f6-7890-abcd-ef1234567890
```

**Response:**
```json
{
  "question": "What was the name of your first pet?"
}
```

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 400 | `CHALLENGE_EXPIRED` | challenge_id expired or invalid |
| 400 | `MFA_NOT_CONFIGURED` | No security question set (use setup endpoint instead) |

---

### POST /auth/mfa/security-question

**Step 4 (L4 only).** The user submits their answer to their security question.  
Answers are case-insensitive and whitespace-trimmed.

**Request body:**
```json
{
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "answer": "Fluffy"
}
```

**Response (login complete):**
```json
{
  "status": "session_created",
  "session": {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5...",
    "expires_at": "2025-01-15T11:00:00.000Z",
    "identity_id": "ADM-2024-00001",
    "username": "it.admin",
    "auth_level": "L4"
  }
}
```

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 400 | `INVALID_SECURITY_ANSWER` | Wrong answer |
| 400 | `CHALLENGE_EXPIRED` | challenge_id expired |

---

### POST /auth/mfa/security-question/setup

**Only called during security question first-time setup** (when TOTP step returned `status: "setup_required"` with `next_step: "security_question"`).

**Request body:**
```json
{
  "challenge_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "question": "What was the name of your first pet?",
  "answer": "Fluffy"
}
```

> Suggested questions to show in a dropdown:
> - What was the name of your first pet?
> - What is your mother's maiden name?
> - What city were you born in?
> - What was the name of your primary school?
> - What was the model of your first car?

**Response (login complete):**
```json
{
  "status": "session_created",
  "session": {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5...",
    "expires_at": "2025-01-15T11:00:00.000Z",
    "identity_id": "ADM-2024-00001",
    "username": "it.admin",
    "auth_level": "L4"
  }
}
```

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 400 | `INVALID_CREDENTIALS` | Question or answer is empty / too short |
| 400 | `CHALLENGE_EXPIRED` | challenge_id expired |

---

## Protected Routes — Requires Token

> All routes below require `Authorization: Bearer <access_token>` header.

---

### POST /auth/logout

Revokes the current session server-side. The token becomes invalid immediately.

**Request body:** _(empty)_

**Response:**
```json
{
  "message": "Logged out successfully."
}
```

---

### GET /auth/sessions

Returns all active sessions for the current user. Useful for showing "where you're logged in" security page.

**Response:**
```json
{
  "sessions": [
    {
      "session_id": "uuid",
      "auth_level_used": "L2",
      "ip_address": "197.200.11.43",
      "user_agent": "Mozilla/5.0 ...",
      "expires_at": "2025-01-15T11:00:00.000Z",
      "created_at": "2025-01-15T10:00:00.000Z"
    }
  ]
}
```

---

### POST /auth/password/change

Allows an authenticated user to change their own password.  
All other active sessions are revoked on success — the user must log in again.

**Request body:**
```json
{
  "current_password": "OldP@ssw0rd!",
  "new_password": "NewSecure@Pass1!"
}
```

**Response:**
```json
{
  "message": "Password changed successfully. Please log in again."
}
```

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 401 | `INVALID_CREDENTIALS` | Current password is wrong |
| 422 | `PASSWORD_POLICY_VIOLATION` | New password fails policy |
| 422 | `PASSWORD_REUSE` | Password used in last 5 |

---

## Admin Routes — IT Admin Only (L4)

> All routes below require an `Authorization` token **and** the token must belong to an IT Admin (auth level L4). Any lower level will receive `403 Forbidden`.

---

### POST /auth/admin/accounts

Provisions a new auth account for an existing identity.  
After creation, a temporary password email is sent to the user.

**Request body:**
```json
{
  "identity_id": "STU-2024-00099",
  "username": "new.student",
  "temporary_password": "Temp@Pass123!",
  "auth_level": "L1"
}
```

| Field | Required | Notes |
|-------|----------|-------|
| `identity_id` | ✅ | Must exist in the identities table |
| `username` | ✅ | Must be unique, minimum 3 characters |
| `temporary_password` | ✅ | Must pass password policy |
| `auth_level` | ❌ | If omitted, auto-determined from identity type |

**Response:**
```json
{
  "message": "Account provisioned successfully."
}
```

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 404 | `ACCOUNT_NOT_FOUND` | identity_id doesn't exist |
| 422 | `PASSWORD_POLICY_VIOLATION` | Temporary password too weak |
| 409 | — | Username already taken (PostgreSQL unique constraint) |

---

### POST /auth/admin/accounts/:identity_id/unlock

Unlocks an account that was locked after too many failed attempts.

**URL parameter:** `identity_id` — e.g. `STU-2024-00042`

**Request body:**
```json
{
  "reason": "User called helpdesk to confirm identity"
}
```

`reason` is optional but recommended for the audit trail.

**Response:**
```json
{
  "message": "Account unlocked successfully."
}
```

---

### PATCH /auth/admin/accounts/:identity_id/auth-level

Upgrades a user's authentication level. **Downgrades are not permitted.**

**URL parameter:** `identity_id`

**Request body:**
```json
{
  "new_level": "L3",
  "reason": "User promoted to department head role"
}
```

Valid values for `new_level`: `"L1"`, `"L2"`, `"L3"`, `"L4"`

> ⚠️ All existing sessions for the user are immediately revoked. They must log in again using the new level.

**Response:**
```json
{
  "message": "Auth level updated to L3."
}
```

**Error responses:**

| HTTP | code | When |
|------|------|------|
| 403 | `FORBIDDEN` | Attempting to downgrade the level |

---

### POST /auth/admin/accounts/:identity_id/reset-password

Resets a user's password to a new temporary one and forces a password change on next login.

**URL parameter:** `identity_id`

**Request body:**
```json
{
  "temporary_password": "Reset@Temp456!"
}
```

> ⚠️ All existing sessions are immediately revoked.

**Response:**
```json
{
  "message": "Password reset. User must change password on next login."
}
```

---

### GET /auth/admin/accounts/:identity_id/audit-log

Returns the full authentication event history for a user. Useful for security investigations.

**URL parameter:** `identity_id`

**Query parameters:**

| Param | Default | Max | Description |
|-------|---------|-----|-------------|
| `limit` | 100 | 500 | Number of records to return |
| `offset` | 0 | — | Pagination offset |

**Example:**
```
GET /api/auth/admin/accounts/STU-2024-00042/audit-log?limit=20&offset=0
```

**Response:**
```json
{
  "logs": [
    {
      "log_id": 1042,
      "identity_id": "STU-2024-00042",
      "username": "john.doe",
      "event_type": "login_success",
      "event_detail": null,
      "ip_address": "197.200.11.43",
      "user_agent": "Mozilla/5.0 ...",
      "success": true,
      "created_at": "2025-01-15T10:00:00.000Z"
    },
    {
      "log_id": 1041,
      "identity_id": "STU-2024-00042",
      "username": "john.doe",
      "event_type": "login_failed",
      "event_detail": { "reason": "invalid_password" },
      "ip_address": "197.200.11.43",
      "user_agent": "Mozilla/5.0 ...",
      "success": false,
      "created_at": "2025-01-15T09:58:00.000Z"
    }
  ],
  "limit": 20,
  "offset": 0
}
```

**All possible `event_type` values:**

| Event | Meaning |
|-------|---------|
| `login_success` | Full login completed |
| `login_failed` | Wrong password or MFA step failed |
| `account_locked` | Account locked after 5 failures |
| `account_unlocked` | Admin or auto-unlock after timeout |
| `password_changed` | Password successfully changed |
| `password_policy_violation` | Attempted password failed policy |
| `mfa_email_otp_sent` | OTP email was dispatched |
| `mfa_email_otp_verified` | OTP was correct |
| `mfa_email_otp_failed` | OTP was wrong |
| `mfa_totp_setup` | TOTP configured for the first time |
| `mfa_totp_verified` | TOTP code was correct |
| `mfa_totp_failed` | TOTP code was wrong |
| `mfa_security_question_set` | Security question configured |
| `mfa_security_question_verified` | Answer was correct |
| `mfa_security_question_failed` | Answer was wrong |
| `session_created` | New JWT session issued |
| `session_revoked` | Session revoked (logout / password change) |
| `first_login` | User logged in for the first time |
| `account_provisioned` | Account created by admin |

---

## Error Reference

All error responses follow this shape:

```json
{
  "error": "Human-readable message describing what went wrong.",
  "code": "MACHINE_READABLE_CODE"
}
```

| HTTP | code | Meaning |
|------|------|---------|
| 400 | `CHALLENGE_EXPIRED` | challenge_id not found or older than 10 minutes |
| 400 | `INVALID_OTP` | Wrong OTP code |
| 400 | `OTP_EXPIRED` | OTP code window has passed |
| 400 | `INVALID_TOTP` | Wrong TOTP code or backup code |
| 400 | `INVALID_SECURITY_ANSWER` | Wrong security question answer |
| 400 | `MFA_NOT_CONFIGURED` | User hasn't set up the required MFA method |
| 400 | `INVALID_STEP_ORDER` | Tried to skip a step in the flow |
| 401 | `INVALID_CREDENTIALS` | Wrong username or password |
| 401 | `INVALID_TOKEN` | Malformed or tampered token |
| 401 | `SESSION_EXPIRED` | Token has expired (60 minutes) |
| 401 | `SESSION_REVOKED` | Token was invalidated server-side |
| 403 | `FORBIDDEN` | Authenticated but not authorized for this action |
| 404 | `ACCOUNT_NOT_FOUND` | Identity or account doesn't exist |
| 422 | `PASSWORD_POLICY_VIOLATION` | Password doesn't meet requirements |
| 422 | `PASSWORD_REUSE` | Password was used recently |
| 423 | `ACCOUNT_LOCKED` | Too many failed login attempts |

---

## Password Policy Rules

When displaying password requirements or showing validation errors, these are all the rules enforced:

| Rule | Requirement |
|------|-------------|
| Minimum length | 8 characters |
| Maximum length | 64 characters |
| Letters | At least one (a–z or A–Z) |
| Numbers | At least one (0–9) |
| Special characters | At least one of `!@#$%^&*()-_=+[]{}|;:'",.<>?/` |
| Name check | Cannot contain the user's first or last name |
| Username check | Cannot contain the user's username |
| Date of birth | Cannot contain their date of birth in any common format |
| History | Cannot reuse any of the last 5 passwords |

When a `PASSWORD_POLICY_VIOLATION` error is returned, the `error` string contains **all violations at once**, separated by spaces. Display the full string to the user.

---

## Complete Flow Diagrams

### L1 Login (Students, Contractors)
```
POST /auth/login
  ↓ status: "session_created"
✅ Done — store access_token
```

### L2 Login (Faculty, Admin Staff)
```
POST /auth/login
  ↓ status: "mfa_required", challenge_id, next_step: "email_otp"
POST /auth/mfa/email-otp  { challenge_id, otp }
  ↓ status: "session_created"
✅ Done — store access_token
```

### L3 Login — returning user
```
POST /auth/login
  ↓ status: "mfa_required", challenge_id, next_step: "email_otp"
POST /auth/mfa/email-otp  { challenge_id, otp }
  ↓ status: "next_step", next_step: "totp"
POST /auth/mfa/totp  { challenge_id, totp_token }
  ↓ status: "session_created"
✅ Done
```

### L3 Login — first time (TOTP setup required)
```
POST /auth/login
  ↓ status: "mfa_required", challenge_id, next_step: "email_otp"
POST /auth/mfa/email-otp  { challenge_id, otp }
  ↓ status: "setup_required", totp_setup: { secret, qr_code_url, backup_codes }
  [Show QR code, show backup codes once]
POST /auth/mfa/totp/confirm  { challenge_id, totp_token }
  ↓ status: "session_created"
✅ Done
```

### L4 Login — returning user (all configured)
```
POST /auth/login
  ↓ status: "mfa_required", challenge_id, next_step: "email_otp"
POST /auth/mfa/email-otp  { challenge_id, otp }
  ↓ status: "next_step", next_step: "totp"
POST /auth/mfa/totp  { challenge_id, totp_token }
  ↓ status: "next_step", next_step: "security_question"
GET  /auth/mfa/security-question?challenge_id=...
  ↓ { question: "What was the name of your first pet?" }
POST /auth/mfa/security-question  { challenge_id, answer }
  ↓ status: "session_created"
✅ Done
```

### First-Time Login (any level)
```
POST /auth/login
  ↓ status: "password_change_required", challenge_id
POST /auth/first-login/change-password  { challenge_id, new_password }
  ↓ status: "session_created"  (L1)
  ↓ status: "next_step", next_step: "email_otp"  (L2/L3/L4 → continue MFA flow above)
```
