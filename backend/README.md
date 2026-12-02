# Layap Backend Guide

Backend documentation for **Website-Layanan-Aplikasi (Layap)**.

This document describes the backend that currently exists in the repository's `backend/` directory, including local setup, environment variables, database configuration, authentication, OTP/password reset, merchant creation and membership, the product/service catalog (with categories), admin category management, buyer-merchant chat, and API usage.

> **Verified against the current `main` branch on 2026-12-02.**

## 1. Backend Overview

The backend is a REST API built with:

| Component | Technology |
|---|---|
| Runtime | Node.js 20+ |
| Language | TypeScript |
| Development runner | `tsx` |
| Framework | Express 5 |
| ORM | Prisma 6 |
| Database | MySQL |
| Authentication | JWT + bcryptjs |
| Email | Nodemailer / SMTP |
| Rate limiting | `express-rate-limit` |
| Containerization | Docker / Docker Compose |
| Database GUI | phpMyAdmin |

The server starts from `src/index.ts` and listens on `PORT` (default: `4000`).

## 2. Backend Directory Structure

```text
backend/
├── prisma/
│   ├── migrations/        # Prisma migration files
│   └── schema.prisma      # Database schema
├── src/
│   ├── generated/prisma/  # Generated Prisma Client (created by prisma generate)
│   ├── lib/
│   │   ├── db.ts          # Prisma client instance
│   │   └── mailer.ts      # SMTP/Nodemailer functions
│   ├── memory/
│   │   └── otp.ts         # In-memory OTP storage and verification
│   ├── middleware/
│   │   ├── auth.ts             # JWT authentication middleware (requireAuth, requireAdminAuth)
│   │   ├── merchantAccess.ts   # Verifies caller is OWNER/STAFF of :merchantId
│   │   └── rateLimiter.ts      # otpRequestLimiter, catalogSearchLimiter, catalogMutationLimiter, chatReadLimiter
│   ├── route/
│   │   ├── auth.ts          # Register, login, OTP verification
│   │   ├── merchant.ts      # Merchant creation, profile, and membership management
│   │   ├── catalog.ts       # Product/service catalog (search, create, update, delete)
│   │   ├── adminCategory.ts # Admin-only category CRUD
│   │   ├── chat.ts          # Buyer <-> merchant conversations and messages
│   │   └── reset.ts         # Password reset flow
│   └── index.ts            # Express application entry point
├── .env.example            # Environment variable template
├── Dockerfile
├── docker-compose.yml
├── package.json
└── tsconfig.json
```

## 3. Requirements

Install the following before starting the backend:

- Node.js (LTS; the Docker image currently uses Node.js 20)
- npm
- Docker and Docker Compose
- A Gmail/SMTP account if email features are required

## 4. Local Environment Setup

### 4.1 Install dependencies

From the `backend/` directory:

```bash
npm install
```

### 4.2 Create the environment file

```bash
cp .env.example .env
```

Update `.env` with real values. Do not commit the real `.env` file or any SMTP/JWT credentials.

### 4.3 Environment variables

| Variable | Required | Purpose |
|---|---:|---|
| `PORT` | Yes | Port used by Express; defaults to `4000` |
| `NODE_ENV` | Yes | `development` / `production`; controls development error details |
| `MYSQL_ROOT_PASSWORD` | Yes | MySQL root password used by Docker |
| `MYSQL_DATABASE` | Yes | MySQL database name |
| `MYSQL_USER` | Yes | Application database user |
| `MYSQL_PASSWORD` | Yes | Application database password |
| `DATABASE_URL` | Yes | Prisma MySQL connection string |
| `JWT_TOKEN` | Yes | JWT signing/verifying secret used by normal login/auth middleware |
| `SMTP_HOST` | Yes for email | SMTP host, normally `smtp.gmail.com` |
| `SMTP_PORT` | Yes for email | SMTP port, normally `587` |
| `SMTP_USER` | Yes for email | SMTP account address |
| `SMTP_PASS` | Yes for email | SMTP password or Gmail App Password |
| `SMTP_FROM` | Optional | Intended sender address for outgoing mail |
| `ALLOWED_ORIGINS` | Yes | Comma-separated CORS origins; the server exits during startup when missing |

Example development configuration:

```env
PORT=4000
NODE_ENV=development

MYSQL_ROOT_PASSWORD=replace_me
MYSQL_DATABASE=my_db
MYSQL_USER=my_user
MYSQL_PASSWORD=replace_me
DATABASE_URL=mysql://my_user:replace_me@localhost:3306/my_db

JWT_TOKEN=replace_with_a_long_random_secret

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-16-character-gmail-app-password
SMTP_FROM=ITS App <your-email@gmail.com>

ALLOWED_ORIGINS=http://localhost:5173
```

## 5. Start MySQL and phpMyAdmin

From the `backend/` directory:

```bash
docker compose up -d
```

The current Compose file defines:

| Service | Container | Host port |
|---|---|---:|
| MySQL | `mysql_server` | `3306` |
| phpMyAdmin | `phpmyadmin_server` | `8080` |
| API container | `api_app` | No host port mapping currently defined |

phpMyAdmin is available at:

```text
http://localhost:8080
```

The application connects to MySQL through `DATABASE_URL`.

## 6. Prisma Setup

The Prisma schema uses MySQL:

```prisma
datasource db {
  provider = "mysql"
  url      = env("DATABASE_URL")
}
```

After the database is running, generate the Prisma Client:

```bash
npx prisma generate
```

Apply/create development migrations with:

```bash
npx prisma migrate dev
```

Useful commands:

```bash
npx prisma generate
npx prisma migrate dev
npx prisma validate
npx prisma studio
```

`prisma/schema.prisma` is the source of truth for the database model.

After migrating, seed the starter categories (including the required `isFallback` one — see [Category](#category) above):

```bash
npx tsx prisma/seed.ts
```

This is idempotent (upserts by `slug`), safe to re-run.

### Prisma data model

```text
User
 ├──< MerchantMember >── Merchant ──< Product >──< ProductTag >── Tag
 │                                │             └── Category
 │                                └──< Service >──< ServiceTag >── Tag
 │                                              └── Category
 │                                └──< Conversation >──< Message
 └──< Conversation (as buyer) / Message (as sender) >

MerchantMember.role:
 ├── OWNER
 └── STAFF

Merchant.status:
 ├── PENDING
 ├── ACTIVE
 └── SUSPENDED
```

### Main models

#### User

- `id`: derived from the part before `@` in the ITS student email (NRP)
- `email`: unique
- `passwordHashed`: bcrypt hash
- `namaLengkap`
- `username`: unique
- `departemen`
- `fakultas`
- `isAdmin`
- `isVerified`
- `createdAt`
- `updatedAt`

#### Merchant

- `id`: CUID
- `namaToko`
- `deskripsi`: optional
- `status`: `PENDING`, `ACTIVE`, or `SUSPENDED`
- `createdAt`

#### MerchantMember

- `id`: CUID
- `userId`
- `merchantId`
- `role`: `OWNER` or `STAFF`
- `joinedAt`
- Unique constraint on `(userId, merchantId)`

#### Product / Service

- `id`: CUID
- `merchantId`
- `categoryId`: **required**, references `Category` (`onDelete: Restrict` — a category in use can't be deleted)
- `name`
- `price`: non-negative integer (whole currency units, no decimals)
- `stock` (Product) / `durationMin` (Service): non-negative integer, defaults to `0`
- `description`: optional text, `null` by default
- Indexed on `merchantId`, `name`, and `categoryId`

#### Category

- `id`: CUID
- `name`: globally unique
- `slug`: globally unique, used for the public `?category=` filter
- `isFallback`: `Boolean`, defaults to `false` — exactly one category should have this set to `true`; it's the category new products/services get when `categoryId` is omitted on create. Seed it with `npx tsx prisma/seed.ts`.
- `createdAt` / `updatedAt`

#### Tag / ProductTag / ServiceTag

- `Tag.name` is globally unique and stored lowercased/trimmed.
- `ProductTag` and `ServiceTag` are join tables (`@@id([productId, tagId])` / `@@id([serviceId, tagId])`) connecting a listing to a `Tag`, created via `connectOrCreate` so existing tags are reused instead of duplicated.

#### Conversation / Message

- One `Conversation` per unique `(buyerId, merchantId)` pair — `@@unique([buyerId, merchantId])`, so starting a conversation with the same merchant twice just returns the existing one instead of creating a duplicate.
- Also unique on `(buyerId, updatedAt, id)` and `(merchantId, updatedAt, id)` — supports efficiently listing a user's or a merchant's conversations ordered by most-recently-active.
- `updatedAt` is bumped on every new `Message`, so conversation lists can sort by recent activity.
- `Message.body` is free text (`@db.Text`), indexed on `(conversationId, createdAt, id)` for paginated message history.

## 7. Running the Backend

Start the backend in development mode:

```bash
npm run dev
```

The `dev` script runs:

```bash
tsx watch src/index.ts
```

By default, the API is available at:

```text
http://localhost:4000
```

Basic checks:

```bash
curl http://localhost:4000/
curl http://localhost:4000/health
```

The root endpoint returns:

```json
{
  "message": "API is running..."
}
```

The health endpoint checks the database connection and returns an `ok` response when MySQL is reachable.

## 8. API Endpoints

### Base URL

```text
http://localhost:4000
```

The backend does **not** mount its routes under `/api`. The frontend development server uses `/api` only as a proxy prefix and rewrites it away before forwarding requests to the backend.

### Endpoint summary

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| GET | `/` | No | API status |
| GET | `/health` | No | Database health check |
| GET | `/test-email` | No | SMTP test email |
| POST | `/auth/register` | No | Register a new ITS student user |
| POST | `/auth/login` | No | Login with email/password |
| POST | `/auth/verify-otp` | No | Verify an OTP for supported purposes |
| POST | `/reset/request` | No | Request password-reset OTP |
| POST | `/reset/result` | No | Verify reset OTP and change password |
| POST | `/create/merchant` | Bearer JWT | Create a merchant and assign caller as owner |
| GET | `/merchants/me` | Bearer JWT | List merchants the caller belongs to, with their role |
| GET | `/merchants/:merchantId` | No | Public merchant profile (only if `status: "ACTIVE"`) |
| PATCH | `/merchants/:merchantId` | Bearer JWT + OWNER | Update `namaToko`/`deskripsi` |
| GET | `/merchants/:merchantId/members` | Bearer JWT + membership | List a merchant's members |
| POST | `/merchants/:merchantId/members` | Bearer JWT + OWNER | Add a member by username or email |
| DELETE | `/merchants/:merchantId/members/:userId` | Bearer JWT + OWNER | Remove a member |
| GET | `/catalog/products` | No | Search/list products from active merchants |
| GET | `/catalog/services` | No | Search/list services from active merchants |
| GET | `/catalog/categories` | No | List all categories |
| POST | `/catalog/merchants/:merchantId/products` | Bearer JWT + membership | Create a product under a merchant |
| POST | `/catalog/merchants/:merchantId/services` | Bearer JWT + membership | Create a service under a merchant |
| PATCH | `/catalog/merchants/:merchantId/products/:productId` | Bearer JWT + membership | Partially update a product |
| PATCH | `/catalog/merchants/:merchantId/services/:serviceId` | Bearer JWT + membership | Partially update a service |
| DELETE | `/catalog/merchants/:merchantId/products/:productId` | Bearer JWT + membership | Delete a product |
| DELETE | `/catalog/merchants/:merchantId/services/:serviceId` | Bearer JWT + membership | Delete a service |
| POST | `/admin/categories` | Bearer JWT + `isAdmin` | Create a category |
| PATCH | `/admin/categories/:id` | Bearer JWT + `isAdmin` | Update a category |
| DELETE | `/admin/categories/:id` | Bearer JWT + `isAdmin` | Delete a category (blocked while in use) |
| POST | `/chat/conversation` | Bearer JWT | Start (or fetch the existing) buyer-merchant conversation |
| GET | `/chat/conversations` | Bearer JWT | Paginated inbox: all of the caller's conversations (as buyer or merchant) |
| POST | `/chat/conversation/:conversationId/messages` | Bearer JWT + participant | Send a message in a conversation |
| GET | `/chat/conversation/:conversationId/messages` | Bearer JWT + participant | Paginated message history |

## 9. Authentication

Normal authentication uses JWT.

The login and registration handlers sign tokens with `JWT_TOKEN` and a seven-day expiration.

Protected requests must include:

```http
Authorization: Bearer <jwt>
```

The `requireAuth` middleware validates the token using `JWT_TOKEN`. A valid token must contain a `sub` claim containing the user ID.

Typical authentication errors:

| Status | Meaning |
|---:|---|
| `401` | Missing or malformed Authorization header |
| `401` | Missing token |
| `401` | Expired token |
| `401` | Invalid token/signature |
| `500` | `JWT_TOKEN` is not configured |

## 10. Registration

### Request

```http
POST /auth/register
Content-Type: application/json
```

```json
{
  "email": "1234567890@student.its.ac.id",
  "password": "secret123",
  "fullname": "Example Student",
  "username": "example",
  "department": "Teknik Komputer",
  "fakultas": "FTEIC"
}
```

Requirements enforced by the current implementation:

- All fields are required.
- Email must end with `@student.its.ac.id`.
- The part before `@` becomes the user's database `id`.
- Password is hashed using bcrypt before storage.
- Email and username are unique.

Successful response (`201`):

```json
{
  "token": "<jwt>",
  "user": {
    "id": "1234567890",
    "email": "1234567890@student.its.ac.id",
    "fullname": "Example Student",
    "username": "example",
    "department": "Teknik Komputer",
    "fakultas": "FTEIC",
    "createdAt": "..."
  }
}
```

## 11. Login

### Request

```http
POST /auth/login
Content-Type: application/json
```

```json
{
  "email": "1234567890@student.its.ac.id",
  "password": "secret123"
}
```

Successful response (`200`):

```json
{
  "token": "<jwt>",
  "user": {
    "id": "1234567890",
    "email": "1234567890@student.its.ac.id",
    "fullname": "Example Student",
    "username": "example",
    "department": "Teknik Komputer",
    "fakultas": "FTEIC",
    "createdAt": "..."
  }
}
```

Invalid or incomplete credentials currently return `400` with an `Invalid Credentials` or validation message.

## 12. OTP and Password Reset

OTP data is stored **in memory**, not in MySQL/Redis. Each OTP record contains a SHA-256 hash, expiry timestamp, and failed-attempt counter.

Current OTP rules:

- OTP is six digits for password reset.
- Password-reset OTP lifetime is 10 minutes.
- OTP is single-use after successful verification.
- An OTP is removed after 5 incorrect attempts.
- Expired OTPs are removed during verification and periodic cleanup.

### Request password reset OTP

```http
POST /reset/request
Content-Type: application/json
```

```json
{
  "email": "1234567890@student.its.ac.id"
}
```

The endpoint intentionally returns a generic response whether the account exists:

```json
{
  "message": "If that email exist in our system, an OTP has been sent."
}
```

The request endpoint is rate-limited to **5 requests per 15 minutes per IP**.

### Complete password reset

```http
POST /reset/result
Content-Type: application/json
```

```json
{
  "email": "1234567890@student.its.ac.id",
  "otp": "123456",
  "newPassword": "newSecret123"
}
```

The new password must contain at least 8 characters.

Successful response:

```json
{
  "message": "Password succesfully changed"
}
```

Incorrect, expired, missing, or exhausted OTPs produce an error response. The client should check both the HTTP status and the `message` field returned by the backend.

## 13. OTP Verification Endpoint

General OTP verification is exposed through:

```http
POST /auth/verify-otp
Content-Type: application/json
```

Body:

```json
{
  "email": "1234567890@student.its.ac.id",
  "otp": "123456",
  "purpose": "REGISTRATION"
}
```

Supported purposes in the backend are:

```text
REGISTRATION
PASSWORD_RESET
LOGIN_2FA
```

The current route handles `REGISTRATION` and `LOGIN_2FA`; password-reset verification is handled by `/reset/result`.

## 14. Merchant Creation

Creating a merchant requires a valid JWT.

### Request

```http
POST /create/merchant
Authorization: Bearer <jwt>
Content-Type: application/json
```

```json
{
  "namaToko": "Warung Test",
  "deskripsi": "A test store"
}
```

`deskripsi` is optional.

The authenticated user is automatically inserted into `MerchantMember` with the `OWNER` role.

Successful response (`201`):

```json
{
  "message": "Merchant successfully created",
  "data": {
    "id": "...",
    "namaToko": "Warung Test",
    "deskripsi": "A test store",
    "status": "PENDING",
    "createdAt": "...",
    "members": [
      {
        "id": "...",
        "userId": "1234567890",
        "merchantId": "...",
        "role": "OWNER",
        "joinedAt": "...",
        "user": {
          "id": "1234567890",
          "namaLengkap": "Example Student",
          "email": "1234567890@student.its.ac.id"
        }
      }
    ]
  }
}
```

## 15. Merchant Profile & Members

### View / update a merchant profile

```http
GET /merchants/me
Authorization: Bearer <jwt>
```

Returns every merchant the caller belongs to, with their `role` and `productCount`/`serviceCount`:

```json
{
  "data": [
    {
      "id": "...",
      "namaToko": "Warung Test",
      "deskripsi": null,
      "status": "ACTIVE",
      "createdAt": "...",
      "productCount": 3,
      "serviceCount": 1,
      "role": "OWNER"
    }
  ]
}
```

```http
GET /merchants/:merchantId
```

Public — same shape as one row above (minus `role`), but only returns a merchant with `status: "ACTIVE"` (`404` otherwise, same "don't leak existence" pattern as catalog/chat).

```http
PATCH /merchants/:merchantId
Authorization: Bearer <jwt>
Content-Type: application/json
```

```json
{ "namaToko": "New Name", "deskripsi": "Updated description" }
```

Only the `OWNER` of a merchant can update it (`requireMerchantAccess` lets `STAFF` through to read-only routes, but the update path separately re-checks for `OWNER` specifically, with the merchant row locked `FOR UPDATE` for the duration of the check). `namaToko` is 1–100 characters; `deskripsi` is a string ≤1000 characters or `null`. At least one field is required.

### Members

```http
GET /merchants/:merchantId/members
Authorization: Bearer <jwt>
```

Lists all members (`OWNER` and `STAFF`), available to any member of the merchant.

```http
POST /merchants/:merchantId/members
Authorization: Bearer <jwt>
Content-Type: application/json
```

```json
{ "identifier": "someusername" }
```

`identifier` can be a `username` or `email`. `OWNER`-only. New members are always added as `STAFF`. Returns `409` if the identifier matches more than one user (possible since `username` and `email` are independently unique columns — the same string could be one user's username and a different user's email) or if the user is already a member.

```http
DELETE /merchants/:merchantId/members/:userId
Authorization: Bearer <jwt>
```

`OWNER`-only. Returns `409` if this would remove the merchant's last remaining `OWNER`.

## 16. Product & Service Catalog

Products and services share the same patterns, just with `stock` (Product) swapped for `durationMin` (Service). All mutation routes require `Authorization: Bearer <jwt>` **and** that the caller is an `OWNER` or `STAFF` member of `:merchantId` (enforced by `requireMerchantAccess`); a merchant with `status: "SUSPENDED"` blocks all mutations even for its own members. `PENDING`/`ACTIVE` merchants can both be managed — only public search (below) filters by `status: "ACTIVE"`.

### Search / list (public)

```http
GET /catalog/products
GET /catalog/services
```

Query parameters (all optional):

| Param | Type | Limit | Notes |
|---|---|---|---|
| `q` | string | ≤100 chars | Matches listing `name` or any tag `name` (substring, LIKE-escaped) |
| `tags` | comma-separated string | ≤10 tags, each 1–20 chars | Matches listings that have **all** given tags |
| `category` | string (single slug) | ≤191 chars | Restrict to one category by `slug`. A slug that doesn't match any category returns zero results, not "filter ignored" — verified directly, this was previously a real bug. Bracket notation (`category[x]=y`), repeated params, and comma-separated values are all rejected with `400` |
| `merchantId` | string | ≤191 chars | Restrict to one merchant |
| `minPrice` | integer | 0–2,147,483,647 | Inclusive lower bound on `price` |
| `maxPrice` | integer | 0–2,147,483,647 | Inclusive upper bound on `price`; rejected with `400` if less than `minPrice` |
| `sort` | `default` \| `price_asc` \| `price_desc` | — | Default `default` (sorted by `id`). Both price sorts use `id` as a secondary tie-breaker, so pagination stays stable even with duplicate prices |
| `page` | integer | 1–10000 | Default `1` |
| `limit` | integer | 1–50 | Default `20` |

Only listings belonging to a merchant with `status: "ACTIVE"` are returned.

Sorting and pagination were load-tested together with 1000 seeded rows (duplicate prices included): fetching every page with `sort=price_asc` / `price_desc` produced a globally monotonic, duplicate-free, gap-free result set — the `[{price: ...}, {id: ...}]` tie-break holds up across page boundaries.

Response (`200`):

```json
{
  "data": [
    {
      "id": "...",
      "merchantId": "...",
      "name": "Kopi Susu",
      "price": 15000,
      "stock": 10,
      "description": null,
      "categoryId": "...",
      "merchant": { "id": "...", "namaToko": "Merchant A" },
      "productTags": [
        { "productId": "...", "tagId": "...", "tag": { "id": "...", "name": "kopi" } }
      ],
      "category": { "id": "...", "name": "Makanan & Minuman", "slug": "makanan-minuman", "isFallback": false }
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

### List categories (public)

```http
GET /catalog/categories
```

```json
{
  "data": [
    { "id": "...", "name": "Makanan & Minuman", "slug": "makanan-minuman", "isFallback": false },
    { "id": "...", "name": "Lainnya", "slug": "lainnya", "isFallback": true }
  ]
}
```

Ordered with the `isFallback` category last, then alphabetically by `name`. Useful for building the `category` filter / create-form dropdown.

### Create a product or service

```http
POST /catalog/merchants/:merchantId/products
POST /catalog/merchants/:merchantId/services
Authorization: Bearer <jwt>
Content-Type: application/json
```

```json
{
  "name": "Kopi Susu",
  "price": 15000,
  "stock": 10,
  "tags": ["minuman", "kopi"],
  "categoryId": "..."
}
```

(For `/services`, use `"durationMin"` instead of `"stock"`.)

| Field | Required | Rules |
|---|---:|---|
| `name` | Yes | 1–100 characters |
| `price` | Yes | Non-negative integer |
| `stock` / `durationMin` | No | Non-negative integer, defaults to `0` |
| `tags` | No | Array of ≤10 strings, each 1–20 chars; lowercased, trimmed, deduplicated |
| `categoryId` | No | Must reference an existing `Category` (`400 "Unknown categoryId"` otherwise). **Omit it entirely** to fall back to whichever category has `isFallback: true` — requires the seed script to have been run; if no fallback category exists, this is a server misconfiguration (`500`), not a client error |

> **Known gap**: this endpoint does not currently accept `description` — a listing can only get a description afterward, via `PATCH`.

Response (`201`): the created record with `merchant` and tags included, same shape as the search results above, under `{ "message": "...", "data": { ... } }`.

### Update a product or service

```http
PATCH /catalog/merchants/:merchantId/products/:productId
PATCH /catalog/merchants/:merchantId/services/:serviceId
Authorization: Bearer <jwt>
Content-Type: application/json
```

Send only the fields you want to change — at least one is required:

```json
{
  "price": 20000,
  "description": "Enak banget"
}
```

| Field | Rules |
|---|---|
| `name` | 1–100 characters |
| `description` | String ≤5000 chars, or `null` to clear it |
| `price` | Non-negative integer |
| `stock` / `durationMin` | Non-negative integer |
| `categoryId` | Must reference an existing `Category` |

Tags cannot be changed through this endpoint. Any field not in the list above is rejected with `400 "Cannot update field: <name>"`.

Response (`200`): the updated record, same shape as create.

### Delete a product or service

```http
DELETE /catalog/merchants/:merchantId/products/:productId
DELETE /catalog/merchants/:merchantId/services/:serviceId
Authorization: Bearer <jwt>
```

Response (`200`):

```json
{ "message": "Product succesfully deleted" }
```

### Catalog error responses

| Status | When |
|---:|---|
| `400` | Validation failure (bad field type, unsupported field, body not an object, etc.) — message describes the specific problem |
| `401` | Missing/invalid JWT (from `requireAuth`) |
| `403` | Caller is not an `OWNER`/`STAFF` member of `:merchantId`, or the merchant is `SUSPENDED` |
| `404` | `:productId`/`:serviceId` doesn't exist **or belongs to a different merchant than `:merchantId`** — the two cases are deliberately indistinguishable to avoid leaking cross-merchant data |
| `409` | A tag with the same name was created by a concurrent request; retry the request |
| `500` | Unexpected server error |

The `404` behavior above was verified directly: a user who legitimately owns two merchants cannot `PATCH`/`DELETE` merchant A's product by passing merchant B's id in the URL — the Prisma `where: { id, merchantId }` compound filter returns "not found" instead of operating on the wrong merchant's row.

## 17. Category Management (Admin)

Managing categories requires the caller's `User.isAdmin` to be `true` — there is currently no API for promoting a user to admin; it must be set directly in the database. All routes under `/admin/categories` require `Authorization: Bearer <jwt>` and admin status.

```http
POST /admin/categories
Authorization: Bearer <jwt>
Content-Type: application/json
```

```json
{ "name": "Makanan", "slug": "makanan", "isFallback": false }
```

`name` and `slug` are required (≤191 characters each, measured by Unicode code point so multi-byte characters count correctly against the DB column limit). `isFallback` is optional, default `false`.

```http
PATCH /admin/categories/:id
Authorization: Bearer <jwt>
Content-Type: application/json
```

Send any of `name`, `slug`, `isFallback` to update.

```http
DELETE /admin/categories/:id
Authorization: Bearer <jwt>
```

### Admin category error responses

| Status | When |
|---:|---|
| `400` | Invalid body, or missing `name`/`slug` on create |
| `403` | Not authenticated, or authenticated but not an admin |
| `404` | Category not found (patch/delete) |
| `409` | `slug` already in use (create), or deleting/renaming would conflict |
| `400` | Deleting a category still referenced by a `Product`/`Service` (`P2003`, foreign key restrict) — re-categorize them first |

The delete-restrict behavior is enforced at the database level (`onDelete: Restrict` on `Product.categoryId` / `Service.categoryId`) — it only works if migrations have actually been applied; on a database missing that constraint, a delete can silently succeed and later break any catalog query that includes the now-dangling `category` relation.

## 18. Chat (Buyer <-> Merchant Messaging)

A buyer can open one conversation per merchant and exchange messages with that merchant's `OWNER`/`STAFF` members. All routes require `Authorization: Bearer <jwt>`.

### Start a conversation

```http
POST /chat/conversation
Authorization: Bearer <jwt>
Content-Type: application/json
```

```json
{ "merchantId": "..." }
```

Rules:
- The merchant must exist and have `status: "ACTIVE"` (`403` otherwise).
- The caller cannot be an `OWNER`/`STAFF` member of that merchant — a merchant can't open a buyer conversation with itself (`400`).
- Idempotent: if a conversation between this buyer and merchant already exists, it's returned as-is with `200` instead of creating a duplicate (enforced by `@@unique([buyerId, merchantId])`; a `P2002` race from two near-simultaneous first requests is caught and resolved the same way).

Response (`201` new, or `200` existing):

```json
{
  "message": "Conversation created",
  "data": {
    "id": "...",
    "buyerId": "...",
    "merchantId": "...",
    "createdAt": "...",
    "updatedAt": "..."
  }
}
```

### Send a message

```http
POST /chat/conversation/:conversationId/messages
Authorization: Bearer <jwt>
Content-Type: application/json
```

```json
{ "body": "Halo, ini masih ready?" }
```

| Field | Rules |
|---|---|
| `body` | String, 1–2000 characters after trimming |

Rules:
- The caller must be either the conversation's buyer, or an `OWNER`/`STAFF` member of its merchant — anyone else gets `404` (not `403`), so a stranger can't even confirm the conversation exists.
- The merchant must still be `status: "ACTIVE"` (`403` otherwise).
- Sending a message bumps the conversation's `updatedAt` in the same transaction as the insert, for sorting conversation lists by recent activity.

Response (`201`):

```json
{
  "message": "Message sent",
  "data": {
    "id": "...",
    "conversationId": "...",
    "senderId": "...",
    "body": "Halo, ini masih ready?",
    "createdAt": "...",
    "sender": { "id": "...", "namaLengkap": "..." }
  }
}
```

### Inbox: list conversations

```http
GET /chat/conversations
Authorization: Bearer <jwt>
```

Returns the caller's conversations — both as a buyer and (if they're an `OWNER`/`STAFF` of any merchant) as the merchant side — merged and sorted by most recent activity.

| Param | Type | Rules |
|---|---|---|
| `limit` | integer | 1–100, default `20` |
| `cursor` | string | Opaque, from a previous response's `nextCursor` — not meant to be constructed by hand |

```json
{
  "data": [
    {
      "id": "...",
      "buyerId": "...",
      "merchantId": "...",
      "updatedAt": "...",
      "buyer": { "id": "...", "namaLengkap": "..." },
      "merchant": { "id": "...", "namaToko": "..." },
      "role": "buyer",
      "lastMessage": { "id": "...", "body": "...", "createdAt": "...", "senderId": "..." }
    }
  ],
  "nextCursor": "2026-12-02T04:08:35.197Z~cmx5lvtww0001i0u29i4i9d5d"
}
```

`role` is computed per-row (`"buyer"` or `"merchant"`) depending on which side the caller is on for that conversation. `lastMessage.body` is truncated to 100 characters. Rate-limited by `chatReadLimiter` (120 requests/minute).

### Message history

```http
GET /chat/conversation/:conversationId/messages
Authorization: Bearer <jwt>
```

| Param | Type | Rules |
|---|---|---|
| `limit` | integer | 1–100, default `30` |
| `before` | string (message id) | Page backward (older messages) from this id. Mutually exclusive with `after` |
| `after` | string (message id) | Page forward (newer messages) from this id. Mutually exclusive with `before` |

Access rules mirror sending a message: `403 "You are not a participant"` if the conversation exists but the caller isn't in it, `404` if it doesn't exist at all — these are intentionally distinguishable here (unlike elsewhere in this API), since by the time someone has a real conversation id they're not fishing for existence. `before`/`after` must reference a real message in that same conversation, or `400`. Rate-limited by `chatReadLimiter`.

```json
{
  "data": [
    { "id": "...", "body": "...", "senderId": "...", "createdAt": "..." }
  ],
  "hasMore": true,
  "nextBefore": "..."
}
```

(With `after` instead, the response has `nextAfter` instead of `nextBefore`, and `data` is ordered oldest-first instead of newest-first.)

### Chat error responses

| Status | When |
|---:|---|
| `400` | Missing/invalid `merchantId`/`conversationId`, empty/too-long message body, invalid `limit`/cursor, both `before` and `after` given, or caller is a member of their own merchant trying to start a buyer conversation with it |
| `401` | Missing/invalid JWT |
| `403` | Merchant isn't `ACTIVE`, or (message history only) the conversation exists but the caller isn't a participant |
| `404` | Merchant not found; or for `/conversation` and sending a message, conversation doesn't exist / caller isn't a participant (deliberately indistinguishable); or for message history, conversation doesn't exist at all |
| `429` | `chatReadLimiter` exceeded (120 reads/minute) |
| `500` | Unexpected server error |

Verified directly: buyer and merchant owner can both message each other and both see the conversation in their respective inbox with the correct `role`; a third, unrelated user gets `404` trying to message, and `403` trying to read history (the conversation exists, they're just not in it); pagination works correctly in both `before` and `after` directions; an empty/whitespace-only body is rejected with `400`.

## 19. Rate Limiting

All limiters are built on `express-rate-limit`, keyed by the authenticated `req.userId` when available (falling back to IP via the library's own `ipKeyGenerator` helper, which correctly normalizes IPv6 addresses — a raw `req.ip` fallback was tried first and rejected by the library for being unsafe there).

| Limiter | Window | Limit | Keyed by | Applied to |
|---|---|---|---|---|
| `otpRequestLimiter` | 15 min | 5 | IP | `POST /reset/request` |
| `catalogSearchLimiter` | 1 min | 60 | IP (unauthenticated) | `GET /catalog/products`, `GET /catalog/services` |
| `catalogMutationLimiter` | 1 min | 20 | User id | All `POST`/`PATCH`/`DELETE` under `/catalog/merchants/:merchantId/...` |
| `chatReadLimiter` | 1 min | 120 | User id | `GET /chat/conversations`, `GET /chat/conversation/:conversationId/messages` |

Exceeding any limit returns `429` with a `message` describing which limiter was hit. `catalogSearchLimiter` is keyed by IP since those routes are public (no `req.userId` to key by) — this was load-tested directly: 100 simultaneous requests from one IP returned exactly 60 successes and 40 `429`s, with the search query itself completing in well under 150ms even under that burst.

## 20. Email / SMTP

Nodemailer is used for:

- Welcome email after registration
- Password-reset OTP email
- Manual `/test-email` verification

For Gmail, use a Google **App Password** rather than the normal account password.

Test SMTP configuration with:

```text
GET /test-email
```

A successful response contains a message ID:

```json
{
  "status": "success",
  "messageId": "..."
}
```

Email failures are logged by the server. The welcome-email helper is deliberately non-blocking so a registration can still complete if email sending fails.

## 21. CORS

The server reads `ALLOWED_ORIGINS` from `.env` and splits it by commas.

Example:

```env
ALLOWED_ORIGINS=http://localhost:5173,https://example.com
```

For temporary local development, the project also supports:

```env
ALLOWED_ORIGINS=*
```

Do not use a wildcard in a production deployment unless that is an intentional security decision.

## 22. Testing and Linting

The available npm scripts are:

```bash
npm run dev
npm test
npm run lint
```

`npm test` runs Vitest in non-watch mode.

## 23. Running Frontend + Backend Together

The repository contains a root-level `dev.sh` helper.

From the repository root:

```bash
./dev.sh
```

Current development ports:

```text
Frontend: http://localhost:5173
Backend:  http://localhost:4000
```

The script can also show status or stop the development services:

```bash
./dev.sh --status
./dev.sh --stop
```

The script checks the backend health endpoint and uses port/process detection to avoid accidentally talking to an old backend process.

Logs are written to:

```text
.dev-logs/backend.log
.dev-logs/frontend.log
```

On a fresh clone, `dev.sh` also generates the Prisma Client when `src/generated/prisma/client.ts` does not exist.

## 24. Docker Notes

`Dockerfile` currently uses:

```dockerfile
FROM node:20-alpine
```

and runs:

```bash
npm run dev
```

The Dockerfile declares `EXPOSE 8000`, while the Express application defaults to port `4000`. The current `docker-compose.yml` also does not publish an `api_app` host port. Therefore, the Docker setup currently functions primarily as a database/email-enabled application container definition rather than a ready-to-access host-published API container.

For normal local development, use `npm run dev` on the host or `./dev.sh`.

## 25. Important Implementation Notes

### JWT secret naming inconsistency

There are currently two JWT environment variable names in the code:

- `JWT_TOKEN` is used by registration/login and `requireAuth`.
- `JWT_SECRET` is used by the `LOGIN_2FA` branch of `/auth/verify-otp`.

The `.env.example` only defines `JWT_TOKEN`.

Before relying on the 2FA login flow, the JWT configuration should be unified so all generated tokens use the same secret and compatible payload fields expected by `requireAuth`.

### JWT payload inconsistency

Normal login/registration tokens contain:

```json
{
  "sub": "<user-id>",
  "email": "<email>"
}
```

The `LOGIN_2FA` branch currently signs:

```json
{
  "userId": "<user-id>",
  "email": "<email>"
}
```

Since `requireAuth` reads `payload.sub`, the two token formats are not currently interchangeable.

### Registration OTP flow

The OTP module supports a `REGISTRATION` purpose and `/auth/verify-otp` contains registration-verification logic. However, the currently exposed registration route does not itself create a registration OTP. The registration flow therefore should be reviewed before documenting it as a complete email-verification workflow.

### In-memory OTP storage

Because OTP records are stored in a JavaScript `Map`, they disappear whenever the backend restarts and are not shared between multiple backend instances. This is suitable for a simple single-instance development setup, but a persistent/shared store such as Redis would be needed for a multi-instance production deployment.

### Health status code

`GET /health` returns HTTP `201` when the database is available in the current implementation. The response body is still:

```json
{
  "status": "ok",
  "db": "up"
}
```

A conventional health-check endpoint would normally use `200`; changing this is optional but should be coordinated with frontend/monitoring checks.

## 26. Development Workflow

A typical backend development workflow is:

```bash
cd backend
npm install
cp .env.example .env
# Edit .env

docker compose up -d
npx prisma generate
npx prisma migrate dev
npm run dev
```

Then verify:

```bash
curl http://localhost:4000/
curl http://localhost:4000/health
```

For changes to the Prisma schema:

```bash
# edit prisma/schema.prisma
npx prisma migrate dev --name describe_your_change
npx prisma generate
```

For backend code changes, `tsx watch` automatically restarts the development server.

## 27. API Flow Summary

```text
                    ┌──────────────────┐
                    │     Frontend     │
                    └────────┬─────────┘
                             │ HTTP/JSON
                             ▼
                    ┌──────────────────┐
                    │ Express Backend  │
                    │   src/index.ts   │
                    └────────┬─────────┘
                             │
   /auth/*         -> JWT + bcrypt
   /create/*       -> requireAuth
   /merchants/*    -> requireAuth (+ OWNER check on mutations)
   /catalog/*      -> requireAuth + requireMerchantAccess on mutations (rate-limited)
   /admin/*        -> requireAdminAuth + isAdmin check
   /reset/*        -> OTP + bcrypt (rate-limited)
   /chat/*         -> requireAuth (reads rate-limited)
                             │
                             ▼
                     ┌────────────────┐
                     │     Prisma     │
                     └───────┬────────┘
                             ▼
                      ┌──────────────┐
                      │    MySQL     │
                      └──────────────┘

                      ┌──────────────┐
                      │  Nodemailer  │
                      │     SMTP     │
                      └──────────────┘
```

## 28. Related Files

- [`backend/src/index.ts`](./src/index.ts) — Express application and route registration
- [`backend/src/route/auth.ts`](./src/route/auth.ts) — Authentication and OTP verification
- [`backend/src/route/merchant.ts`](./src/route/merchant.ts) — Merchant creation, profile, and membership management
- [`backend/src/route/catalog.ts`](./src/route/catalog.ts) — Product/service search (price filter, category filter, sort), create, update, delete
- [`backend/src/route/adminCategory.ts`](./src/route/adminCategory.ts) — Admin-only category CRUD
- [`backend/src/route/chat.ts`](./src/route/chat.ts) — Buyer-merchant conversations, messages, inbox, and message history
- [`backend/src/route/reset.ts`](./src/route/reset.ts) — Password reset
- [`backend/src/middleware/auth.ts`](./src/middleware/auth.ts) — JWT authentication middleware (`requireAuth`, `requireAdminAuth`)
- [`backend/src/middleware/merchantAccess.ts`](./src/middleware/merchantAccess.ts) — Verifies OWNER/STAFF membership for catalog mutations
- [`backend/src/middleware/rateLimiter.ts`](./src/middleware/rateLimiter.ts) — All rate limiters (see [§19](#19-rate-limiting))
- [`backend/src/memory/otp.ts`](./src/memory/otp.ts) — OTP storage/verification
- [`backend/src/lib/db.ts`](./src/lib/db.ts) — Prisma client
- [`backend/src/lib/mailer.ts`](./src/lib/mailer.ts) — Nodemailer helpers
- [`backend/prisma/schema.prisma`](./prisma/schema.prisma) — Database schema
- [`backend/prisma/seed.ts`](./prisma/seed.ts) — Seeds starter categories (including the required `isFallback` one)
- [`backend/scripts/catalog-load-test/seed-and-test.ts`](./scripts/catalog-load-test/seed-and-test.ts) — Inserts/deletes bulk dummy catalog data and verifies sort correctness + concurrent load
- [`backend/docker-compose.yml`](./docker-compose.yml) — MySQL/phpMyAdmin/API containers
- [`backend/.env.example`](./.env.example) — Environment template