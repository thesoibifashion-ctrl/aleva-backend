# Aleva Backend API

## Overview

Aleva Backend API powers Aleva ecommerce platform. It provides product discovery and management, quotes, customer carts and favorites, contact and academy forms, gallery and blog content, and role-protected administration endpoints.

The application is built with:

- Node.js and Express
- TypeScript with strict type checking
- PostgreSQL hosted by Pxxl Managed PostgreSQL
- Passwordless email-code authentication and signed JWTs
- A layered REST API architecture: routes, controllers, services, repositories, validators, and middleware
- Resend for transactional email notifications

All API responses use a consistent JSON envelope with `success`, `message`, and `data` fields.

---

## Features

- Backend-owned customer, admin, and super-admin accounts and profiles
- Google OAuth sign-in alongside passwordless email-code authentication
- Customer, admin, and super-admin roles
- Public product, collection, material, color, carousel, and customization catalog APIs
- Admin product management, images, variants, and collection assignments
- Public gallery with admin gallery management
- Guest andz authenticated quote submission with contact preference and email notifications - Contact submissions and admin review
- Aleva Academy registrations and admin review
- Authenticated customer carts with price snapshots, submission lifecycle, and cart history
- One-time guest cart submissions, stored alongside customer cart orders
- Authenticated product favorites
- Internal email notifications to Aleva on every quote and cart submission

---

## Setup

### Requirements

- Node.js 18 or later
- A Pxxl Managed PostgreSQL database (or another standard PostgreSQL instance for local development)
- A Resend account for email notifications

### Installation

```bash
npm install
```

Create a `.env` file with the variables described below, then start the development server:

```bash
npm run dev
```

### Build

```bash
npm run build
```

### Database migrations

Apply every SQL file in `src/database/migrations` in numeric order to a new PostgreSQL database with:

```bash
npm run db:migrate
```

The command uses the existing `DATABASE_URL`, runs migrations from `001` through the latest file in numeric filename order, and stops immediately if any migration fails. It creates and maintains a `schema_migrations` table, so re-running it skips migrations that have already completed. The initial migration creates the backend-owned `profiles` account table; later migrations extend the ecommerce schema. A pre-existing database created from the former external-auth schema needs a separately planned account/data migration before using these revised files:

- `008_one_pending_draft_per_customer.sql` — adds the partial unique index that enforces one active draft per authenticated customer at the database level.
- `009_cart_overhaul.sql` — replaces the guest-session cart design with a status-based authenticated cart. Adds `status` (`active`, `submitted`, `abandoned`) to `carts`, a partial unique index enforcing one active cart per profile, snapshot columns on `cart_items` (`product_name_snapshot`, `image_url_snapshot`, `selected_color`, `selected_material`, `selected_size`), makes `cart_items.product_id` nullable, and creates the `cart_history` table.
- `010_quote_contact_method.sql` — adds `contact_method` (`email`, `whatsapp`) to `quote_requests` so the customer's preferred contact channel is stored alongside the quote.
- `016_google_oauth_profiles.sql` — allows passwordless Google-only accounts and stores Google’s immutable subject identifier.
- `019_guest_cart_submissions.sql` — permits cart-history records without a profile and adds guest name, email, phone, and guest-order indexing fields for one-time guest cart submissions.
- `020_cart_order_currency.sql` — stores the selected currency code with cart-item and submitted-order price snapshots.
- `021_email_login_codes.sql` — stores hashed, expiring, single-use email sign-in codes.
- `022_cart_currency_snapshots.sql` — adds cart and order `selected_currency` plus item `prices_snapshot` fields.
- `023_product_gender_free_form.sql` — removes the fixed product gender database constraint.
- `024_blog_posts.sql` — creates the blog-post content table.

### Production

```bash
npm start
```

`npm start` runs the compiled server at `dist/server.js`.

---

## Environment Variables

All variables below are required by the current runtime configuration unless a default is noted.

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No (defaults to `5000`) | HTTP port used by Express. Development is currently configured to use `5001`. |
| `NODE_ENV` | No (defaults to `development`) | Application environment; enables production database SSL behavior when set to `production`. |
| `STUDIO_TIME_ZONE` | No (defaults to `Africa/Lagos`) | IANA timezone used to decide whether Studio dates and same-day slots are still in the future. |
| `DATABASE_URL` | Yes | PostgreSQL connection string. |
| `JWT_SECRET` | Yes | Application JWT configuration value. |
| `GOOGLE_CLIENT_ID` | Yes | OAuth 2.0 web-client ID from Google Cloud. |
| `GOOGLE_CLIENT_SECRET` | Yes | OAuth 2.0 web-client secret from Google Cloud. Keep secret. |
| `GOOGLE_OAUTH_REDIRECT_URI` | Yes | Exact Google callback URL, for example `http://localhost:5001/api/auth/google/callback`. |
| `GOOGLE_OAUTH_STATE_SECRET` | Yes | A separate random secret used to sign the short-lived OAuth state cookie. |
| `FRONTEND_URL` | Yes | Customer storefront origin allowed by CORS and base URL for customer tracking links. Set this to the live storefront URL in production. |
| `ADMIN_URL` | Yes | Admin dashboard origin allowed by CORS and base URL used for admin dashboard links in notification emails. Set this to the live admin URL in production. |
| `LIVE_URL` | Yes | Live customer storefront URL used as the base for all customer tracking links; also allowed by CORS. Set this to the production storefront URL. |
| `RESEND_API_KEY` | Yes | Resend API key used to send transactional notifications. |
| `RESEND_FROM_EMAIL` | Yes | A `Display Name <address@verified-domain>` sender accepted by Resend. |
| `NOTIFICATION_EMAIL` | No (defaults to empty) | Recipient address for all internal order and quote notifications. |

Example:

```env
PORT=5001
NODE_ENV=development
STUDIO_TIME_ZONE=Africa/Lagos
DATABASE_URL=postgresql://...
JWT_SECRET=...
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_OAUTH_REDIRECT_URI=http://localhost:5001/api/auth/google/callback
GOOGLE_OAUTH_STATE_SECRET=...
FRONTEND_URL=http://localhost:3000
ADMIN_URL=http://localhost:3001
LIVE_URL=http://localhost:3000
RESEND_API_KEY=re_...
RESEND_FROM_EMAIL="Aleva <orders@example.com>"
NOTIFICATION_EMAIL=
```

---

## Authentication

Authentication is owned by this backend. A six-digit email sign-in code is bcrypt-hashed before storage, expires after 10 minutes, and can be used only once. The API signs HS256 JWT access tokens using `JWT_SECRET`. The token subject is the `profiles.id`; every protected request resolves that profile from PostgreSQL, so role and active-account checks are current.

Protected requests must include:

```http
Authorization: Bearer <access_token>
```

Roles are:

| Role | Access |
| --- | --- |
| `customer` | Own profile, cart, favorites, and quote history. |
| `admin` | Customer access plus all `/api/admin/*` endpoints. |
| `super_admin` | Same administrative endpoint access as `admin`. |

Call `POST /api/auth/request-code` with `{ "email": "customer@example.com" }`, then submit the received code to `POST /api/auth/verify-code` with `{ "email": "customer@example.com", "code": "123456" }`. Verification returns a seven-day Bearer access token and user profile; no refresh token or refresh cookie is issued. A profile is created with the `customer` role only after successful verification; existing profiles are matched by email, and an existing admin role is preserved. Requests are limited to one code per email every 60 seconds. `GET /api/auth/me` returns the authenticated profile. Provision the first administrator directly in PostgreSQL through an approved operational process.

### Google OAuth setup

Google Sign-In is an additional authentication method. Start the browser flow at `GET /api/auth/google`. Google redirects to `GET /api/auth/google/callback`, which returns the same seven-day JWT session response as `POST /api/auth/verify-code`. The frontend must retain that Bearer token. There is no server-side application session to revoke: logout means the client discards its JWT. The Google OAuth state cookie is only for securing the OAuth callback and is unrelated to application authentication.

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project, configure the OAuth consent screen, then create an **OAuth 2.0 Client ID** for a **Web application**.
2. Copy its client ID and client secret to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; never commit either value.
3. Add the exact `GOOGLE_OAUTH_REDIRECT_URI` to that client’s **Authorized redirect URIs**. Google requires an exact match, including protocol, host, port, path, and trailing slash behavior. For local development use `http://localhost:5001/api/auth/google/callback`. For Pxxl use the public HTTPS API URL, for example `https://api.example.com/api/auth/google/callback`.
4. Generate a separate high-entropy value for `GOOGLE_OAUTH_STATE_SECRET`. The backend uses it only to sign a ten-minute, HTTP-only OAuth state cookie and clears that cookie at the callback.
5. Apply `016_google_oauth_profiles.sql` once through the Pxxl SQL console or your normal migration process before using Google Sign-In. Do not rerun migrations `001`–`015` on an already-migrated database.

The implementation uses Google’s authorization-code flow with `openid email profile` scopes and accepts only Google accounts whose email is verified. A profile is found by Google subject first, then an existing matching Aleva email account is linked; otherwise a new customer profile is created. See Google’s [web-server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) and [OpenID Connect reference](https://developers.google.com/identity/openid-connect/reference) for Cloud configuration details.

---

## Email Notifications

After every successful quote submission and cart submission, the backend sends settings-controlled HTML notifications to Aleva and to the customer when the respective notification setting is enabled. The customer email is sent to `guestEmail` for guest quotes, to the authenticated account email for customer quotes, and to the authenticated account email for cart submissions.

Customer emails include the customer name, order/reference number, status, item details, available total, and a tracking link built from `LIVE_URL`: `/tracking/quote/:orderNumber` for quotes and `/tracking/cart/:orderNumber` for cart orders. Internal emails retain the customer/contact details, order details, and exact admin dashboard link built from `ADMIN_URL`.

Emails are sent through Resend using `RESEND_API_KEY` and a verified `RESEND_FROM_EMAIL` sender. Resend API rejections are logged with recipient and error details. Delivery failures do not affect the API response or roll back an already committed submission.

The branded email template is defined in `src/utils/emailBrand.ts` (shared constants and layout helpers), `src/utils/cartSubmissionEmail.ts` (cart-specific template), and `src/utils/quoteSubmissionEmail.ts` (quote-specific template).

To replace the logo, update the `logoUrl` constant in `src/utils/emailBrand.ts`.

---

# API Documentation

Base URL examples below assume `http://localhost:5001`.

Authentication labels:

- **Public** — no token required.
- **Customer token** — any valid authenticated Aleva user token.
- **Admin/Super Admin token** — valid authenticated token with `admin` or `super_admin` role.

## Health

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Simple server availability response. |
| `GET` | `/api/health` | Public | Health check for local tooling and deployment platforms. |

## Authentication

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `POST` | `/api/auth/request-code` | Public | Sends a six-digit, single-use sign-in code to `email`; one request per email per 60 seconds. |
| `POST` | `/api/auth/verify-code` | Public | Verifies `email` and `code`, creates a customer profile if needed, and returns a Bearer access token. |
| `GET` | `/api/auth/google` | Public | Starts the Google OAuth authorization-code flow. |
| `GET` | `/api/auth/google/callback` | Public | Validates the OAuth callback and returns the standard Bearer JWT session response. |
| `GET` | `/api/auth/me` | Customer token | Returns the authenticated Aleva profile, including role. |
| `PATCH` | `/api/auth/me` | Customer token | Updates one or more profile contact fields (`fullName`, `phone`, `preferredContactMethod`, `country`, `state`, `city`, `address`). Email and account identifiers are not editable here. |

## Products

### Public catalog

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/products` | Public | Lists published, non-deleted products. Supports `collection`, `color`, `category`, `gender`, `size`, `material`, and `sort` filters. |
| `GET` | `/api/products/featured` | Public | Lists published featured products. |
| `GET` | `/api/products/hero` | Public | Lists published hero products. |
| `GET` | `/api/products/:slug` | Public | Returns one published product with `colors`, `materials`, and `sizes` catalog arrays. |

### Admin product management

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/admin/products` | Admin/Super Admin token | Lists every non-deleted product for administration, including draft, published, and archived products. It does not apply public published-only visibility restrictions. Each product includes images, collections, materials, colors, and sizes. |
| `POST` | `/api/admin/products` | Admin/Super Admin token | Creates a product. |
| `PATCH` | `/api/admin/products/:id` | Admin/Super Admin token | Partially updates an active product. |
| `DELETE` | `/api/admin/products/:id` | Admin/Super Admin token | Soft-deletes a product by setting `deleted_at`. |
| `POST` | `/api/admin/products/:id/images` | Admin/Super Admin token | Stores image metadata; does not upload a file. |
| `DELETE` | `/api/admin/products/:id/images/:imageId` | Admin/Super Admin token | Removes one image metadata record. |
| `POST` | `/api/admin/products/:id/collections` | Admin/Super Admin token | Assigns a product to a collection. Duplicate assignments are rejected. |
| `DELETE` | `/api/admin/products/:id/collections/:collectionId` | Admin/Super Admin token | Removes only the product-to-collection relationship. |
| `POST` | `/api/admin/products/:id/variants` | Admin/Super Admin token | Adds a product variant. |
| `PATCH` | `/api/admin/products/:id/variants/:variantId` | Admin/Super Admin token | Partially updates a product variant. |
| `DELETE` | `/api/admin/products/:id/variants/:variantId` | Admin/Super Admin token | Removes a product variant. |

`GET /api/products` remains public and returns only published, non-deleted products. `GET /api/admin/products` is protected for `admin` and `super_admin` and returns all non-deleted catalogue records. Its response is `{ "success": true, "message": "Products retrieved", "data": [...] }`; every product record includes its administrative fields plus `images`, `collections`, `materials`, `colors`, and `sizes` arrays.

Create a product:

```json
{
  "name": "Classic Leather Loafer",
  "slug": "classic-leather-loafer",
  "description": "Handcrafted leather loafer.",
  "category": "Shoes",
  "basePrice": 85000,
  "isCustomizable": true,
  "status": "draft",
  "isFeatured": false,
  "isHero": false,
  "colors": [
    { "name": "Brown", "hex": "#8B4513" },
    { "name": "Black", "hex": "#000000" }
  ],
  "materials": [
    { "name": "Full Grain Leather" }
  ],
  "sizes": [40, 41, 42]
}
```

`category` is an optional free-form label (for example, `Shoes`, `Bags`, `Belts`, `Wallets`, or `Accessories`) and is separate from collections. `status` is one of `draft`, `published`, or `archived`. Product updates accept any non-empty subset of the same fields, including `category`.

`gender` is optional and accepts any non-empty free-form string. Valid product sort values are `newest`, `price_asc`, `price_desc`, `size_asc`, `size_desc`, and `collection_sort`. `size_asc` and `size_desc` order products by their minimum and maximum assigned size respectively; products with no sizes sort last. `collection_sort` orders products by their `sort_order` within the filtered collection. Color filtering uses an exact hex code (for example `%23111111`); `collection` and `material` use their slugs (for example `mens-shoes` and `full-grain-leather`); `size` uses the numeric size value. Material objects in product and material responses include `id`, `name`, and `slug`.

`colors`, `materials`, and `sizes` are optional create/update fields. Supplying one replaces that product's corresponding availability list in the same transaction. The API creates or reuses the necessary catalog records; no prior catalog request is needed. Sizes are stored through `sizes` and `product_sizes`, independently of legacy product variants. All product list and detail responses include `colors`, `materials`, and `sizes`; color objects expose both `hex` and `hexCode`.

Add image metadata:

```json
{
  "imageUrl": "https://images.example.com/loafer.jpg",
  "imagePublicId": "products/loafer-main",
  "altText": "Classic leather loafer",
  "sortOrder": 0,
  "isPrimary": true
}
```

Assign a collection:

```json
{ "collectionId": "00000000-0000-0000-0000-000000000000" }
```

Create or update a variant. All fields are optional for creation because database defaults apply; update requests must include at least one field.

```json
{
  "sizeLabel": "42",
  "sizeValue": 42,
  "sku": "Aleva-LOAFER-42-BROWN",
  "priceAdjustment": 5000,
  "colorId": "00000000-0000-0000-0000-000000000000",
  "isAvailable": true,
  "sortOrder": 0
}
```

## Collections

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/collections` | Public | Lists published collections; use `?featured=true` for homepage collections. |
| `GET` | `/api/collections/:slug` | Public | Returns a published collection and its published products. |
| `GET` | `/api/admin/collections` | Admin/Super Admin token | Lists all collections, including drafts and archived collections. |
| `POST` | `/api/admin/collections` | Admin/Super Admin token | Creates a collection. |
| `PATCH` | `/api/admin/collections/:id` | Admin/Super Admin token | Partially updates a collection. |
| `DELETE` | `/api/admin/collections/:id` | Admin/Super Admin token | Deletes a collection. |

Create a collection:

```json
{
  "name": "Men's Shoes",
  "slug": "mens-shoes",
  "description": "Handcrafted shoes for men.",
  "imageUrl": "https://images.example.com/mens-shoes.jpg",
  "imagePublicId": "collections/mens-shoes",
  "status": "draft",
  "isFeatured": false,
  "sortOrder": 0
}
```

Updates accept any non-empty subset of these fields.

## Homepage carousel

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/home/carousel` | Public | Lists active carousel slides by `sortOrder`. |
| `GET` | `/api/admin/home/carousel` | Admin/Super Admin token | Lists all carousel slides, including inactive ones. |
| `POST` | `/api/admin/home/carousel` | Admin/Super Admin token | Creates a carousel slide. |
| `PATCH` | `/api/admin/home/carousel/:id` | Admin/Super Admin token | Updates a carousel slide. |
| `DELETE` | `/api/admin/home/carousel/:id` | Admin/Super Admin token | Deletes a carousel slide. |

Carousel create body:

```json
{
  "imageUrl": "https://images.example.com/home-slide.jpg",
  "imagePublicId": "homepage/slide-01",
  "sortOrder": 0,
  "isActive": true
}
```

## Custom order builder

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/customizations` | Public | Returns active customization categories with active options. |
| `GET` | `/api/admin/customizations` | Admin/Super Admin token | Returns all categories and options, including inactive items. |
| `POST` | `/api/admin/customizations/categories` | Admin/Super Admin token | Creates a category. |
| `PATCH` | `/api/admin/customizations/categories/:id` | Admin/Super Admin token | Updates a category. |
| `DELETE` | `/api/admin/customizations/categories/:id` | Admin/Super Admin token | Deletes a category and its options. |
| `POST` | `/api/admin/customizations/options` | Admin/Super Admin token | Creates an option. |
| `PATCH` | `/api/admin/customizations/options/:id` | Admin/Super Admin token | Updates an option. |
| `DELETE` | `/api/admin/customizations/options/:id` | Admin/Super Admin token | Deletes an option. |

Categories and options use a reusable `active`/`inactive` status and `sortOrder`. The migration seeds Shoe Types with the requested styles and creates empty Materials, Soles, and Colours categories for the admin to populate.

## Materials and Colors

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/materials` | Public | Lists active materials. |
| `GET` | `/api/colors` | Public | Lists active colors. |

Material responses include `id`, `name`, `slug`, `description`, and `imageUrl`. The stable `slug` is the value accepted by `GET /api/products?material=...`.

## Gallery

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/gallery` | Public | Lists published gallery images. |
| `POST` | `/api/admin/gallery` | Admin/Super Admin token | Stores gallery image metadata; does not upload a file. |
| `DELETE` | `/api/admin/gallery/:id` | Admin/Super Admin token | Deletes a gallery image record. |

Create gallery metadata:

```json
{
  "title": "Workshop craftsmanship",
  "imageUrl": "https://images.example.com/workshop.jpg",
  "imagePublicId": "gallery/workshop-01",
  "category": "workshop",
  "sortOrder": 0,
  "isPublished": true
}
```

`category` is a required free-form string, trimmed to 1–100 characters. Existing values such as `workshop`, `craftsmanship`, and `completed_work` remain valid.

## Blog

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/blog` | Public | Lists published posts, newest first. |
| `GET` | `/api/blog/:slug` | Public | Returns one published post by slug. |
| `GET` | `/api/admin/blog` | Admin/Super Admin token | Lists all posts, including drafts. |
| `POST` | `/api/admin/blog` | Admin/Super Admin token | Creates a post. |
| `PATCH` | `/api/admin/blog/:id` | Admin/Super Admin token | Partially updates a post. |
| `DELETE` | `/api/admin/blog/:id` | Admin/Super Admin token | Deletes a post. |

Create a blog post:

```json
{
  "title": "The Art of the Perfect Fit",
  "slug": "the-art-of-the-perfect-fit",
  "excerpt": "How thoughtful details shape a lasting wardrobe.",
  "content": "Full post body...",
  "coverImageUrl": "https://images.example.com/blog/perfect-fit.jpg",
  "status": "published"
}
```

`title`, `slug`, and `content` are required. `excerpt`, `coverImageUrl`, and `publishedAt` are optional. `status` is `draft` or `published`; publishing without a `publishedAt` value timestamps the post automatically. Cover images are uploaded by the frontend and stored as URL strings only.

## Makeup services

Makeup services are independent bookable services. Each service has one optional `startingPrice`; `images` is an array of portfolio image URLs stored directly on the service and carries no per-image prices. Slugs are generated from names using lowercase hyphen-separated words. Public routes return active services only. Admin routes require an authenticated admin or super-admin token and include inactive services.

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/makeup` | Public | Lists active makeup services. |
| `GET` | `/api/makeup/:slug` | Public | Retrieves one active makeup service by slug. |
| `GET` | `/api/admin/makeup` | Admin/Super Admin token | Lists all makeup services, including inactive records. |
| `GET` | `/api/admin/makeup/:id` | Admin/Super Admin token | Retrieves one makeup service by UUID. |
| `POST` | `/api/admin/makeup` | Admin/Super Admin token | Creates a makeup service. |
| `PATCH` | `/api/admin/makeup/:id` | Admin/Super Admin token | Partially updates a makeup service. |
| `DELETE` | `/api/admin/makeup/:id` | Admin/Super Admin token | Deletes a makeup service. |

Create request example:

```json
{
  "name": "Bridal Makeup",
  "description": "Professional bridal makeup services",
  "startingPrice": 80000,
  "durationMinutes": 120,
  "images": [
    "https://example.com/bridal-1.jpg",
    "https://example.com/bridal-2.jpg",
    "https://example.com/bridal-3.jpg"
  ],
  "isActive": true,
  "sortOrder": 0
}
```

`name` is required. `description`, `startingPrice`, and `durationMinutes` may be omitted or set to `null`; prices cannot be negative and durations must be positive integers. Each supplied image must be a valid URL. On PATCH, supplying `images` replaces the entire array, `images: []` clears it, and omitting `images` preserves existing images. Renaming regenerates the slug. Successful responses use the standard success envelope and include `id`, `name`, generated `slug`, `description`, `startingPrice`, `durationMinutes`, `images`, `isActive`, `sortOrder`, `createdAt`, and `updatedAt`. Defaults are `images: []`, `isActive: true`, and `sortOrder: 0`. Apply migration `041_makeup_services.sql` after migration 040.

## Contact

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `POST` | `/api/contact` | Public | Submits a contact-form message. |
| `GET` | `/api/admin/contact` | Admin/Super Admin token | Returns all contact submissions, newest first. |
| `GET` | `/api/admin/contact/:id` | Admin/Super Admin token | Returns one contact submission. |

Submit a contact form:

```json
{
  "name": "Ada Okafor",
  "email": "ada@example.com",
  "phone": "+2348012345678",
  "subject": "Custom shoes enquiry",
  "message": "I would like to discuss a custom order."
}
```

`name`, `email`, and `message` are required. `phone` and `subject` are optional.

## Academy Applications

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `POST` | `/api/academy/register` | Public | Submits a Aleva Academy application. |
| `GET` | `/api/admin/academy/applications` | Admin/Super Admin token | Returns all applications, newest first. |
| `GET` | `/api/admin/academy/applications/:id` | Admin/Super Admin token | Returns one application. |

Submit an application:

```json
{
  "fullName": "Ada Okafor",
  "email": "ada@example.com",
  "phone": "+2348012345678",
  "country": "Nigeria",
  "experienceLevel": "beginner",
  "motivation": "I want to learn leather craftsmanship."
}
```

`fullName`, `email`, and `phone` are required. `experienceLevel` may be `beginner`, `intermediate`, or `advanced`.

## Quotes

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `POST` | `/api/quotes` | Public; customer token optional | Submits a guest or authenticated quote. Guests must provide `guestName` and `guestEmail`. |
| `GET` | `/api/quotes/my` | Customer token | Lists only the authenticated customer's quote history. |
| `GET` | `/api/quotes/:id` | Customer token | Returns one quote owned by the authenticated customer, including items and status history. |
| `PATCH` | `/api/quotes/:id` | Customer token | Updates an owned, still-pending customer quote. |
| `GET` | `/api/admin/quotes` | Admin/Super Admin token | Lists all quotes. An optional `?status=` filter is supported. |
| `GET` | `/api/admin/quotes/:id` | Admin/Super Admin token | Returns one quote with customer details, items, and status history. |
| `PATCH` | `/api/admin/quotes/:id/status` | Admin/Super Admin token | Updates quote status and writes a history entry. |

### Contact preference

Every quote submission — guest or authenticated — records how the customer wants to be contacted. The frontend collects this choice and sends it with the request.

Authenticated quote with email contact:

```json
{
  "contactMethod": "email",
  "customerNotes": "Please contact me with available options.",
  "items": []
}
```

Authenticated quote with WhatsApp contact:

```json
{
  "contactMethod": "whatsapp",
  "phoneNumber": "+2348012345678",
  "customerNotes": "Please contact me with available options.",
  "items": []
}
```

`contactMethod` is `email` or `whatsapp`. When `whatsapp` is selected:

- If `phoneNumber` is provided, it is saved to the authenticated customer's profile for future use.
- If `phoneNumber` is omitted, the phone number already saved on the profile is used.
- If `whatsapp` is selected and no phone number exists anywhere, the request is rejected with a `400` error.

For guest quotes, `contactMethod` is not required. The guest's phone is taken from `guestPhone`.

### Submit a guest quote

```json
{
  "guestName": "Ada Okafor",
  "guestEmail": "ada@example.com",
  "guestPhone": "+2348012345678",
  "customerNotes": "Please contact me with available options.",
  "items": [
    {
      "productId": "00000000-0000-0000-0000-000000000000",
      "productName": "Classic Leather Loafer",
      "imageUrlSnapshot": "https://images.example.com/loafer.jpg",
      "shoeNameSnapshot": "Classic Loafer",
      "toeStyleSnapshot": "Round toe",
      "size": 42,
      "material": "Full Grain Leather",
      "color": "Brown",
      "quantity": 1,
      "unitPriceSnapshot": 85000,
      "customMeasurements": { "footLength": 27 },
      "customNotes": "Slightly wider fit."
    }
  ]
}
```

`guestName`, `guestEmail`, and `guestPhone` are used as the contact details in the internal notification email sent to Aleva.

### Quote item fields

All snapshot and customisation fields are optional and nullable: `productNameSnapshot`, `variantLabelSnapshot`, `materialNameSnapshot`, `colorNameSnapshot`, `imageUrlSnapshot`, `shoeNameSnapshot`, `toeStyleSnapshot`, `size`, `customMeasurements`, `customNotes`, and `unitPriceSnapshot`. This allows a customer to save a partially configured item. When a value is supplied it is stored as an immutable snapshot; omitted or `null` values are stored as `null`, not placeholder strings. `productId` is also nullable — a fully custom shoe that does not correspond to any product record can be quoted by omitting or setting `productId` to `null`. Legacy `productName`, `material`, and `color` input aliases remain supported for compatibility.

### Quote lifecycle fields

Quotes have two independent lifecycle fields:

| Field | Controlled by | Values | Purpose |
| --- | --- | --- | --- |
| `customerStatus` | Customer | `pending`, `completed` | Tracks whether the customer has finished building and submitted their draft. |
| `status` | Admin | `pending`, `reviewing`, `approved`, `completed`, `cancelled` | Admin review workflow. Independent of `customerStatus`. |

Setting `customerStatus = completed` does not change the admin `status`. The admin workflow begins after the customer submits.

### Active quote draft lifecycle

Authenticated customers have one active draft at a time:

```
Customer calls POST /api/quotes
  ↓
If a pending draft exists → merge items/notes into it (no new record)
If no pending draft exists → create a new quote with customerStatus = pending
  ↓
Customer calls PATCH /api/quotes/:id to add, remove, or update items
  ↓
Customer sets customerStatus = completed to submit the draft
  ↓
Completed quote enters history — cannot be edited
  ↓
Customer may now create a new pending draft
```

This is enforced at both the application layer and the database layer via a partial unique index on `(profile_id) WHERE customer_status = 'pending'`.

### Nullable productId

`productId` on a quote item is optional and nullable. A customer building a fully custom shoe — with custom measurements, materials, and notes but no matching product in the catalogue — can submit a quote item with `productId: null`. The snapshot fields capture all relevant details.

### Update a customer quote

```json
{
  "customerNotes": "Please use the darker leather.",
  "customerStatus": "completed",
  "items": [
    {
      "productId": "00000000-0000-0000-0000-000000000000",
      "productNameSnapshot": "Classic Leather Loafer",
      "imageUrlSnapshot": "https://images.example.com/loafer.jpg",
      "shoeNameSnapshot": "Classic Loafer",
      "toeStyleSnapshot": "Round toe",
      "quantity": 2,
      "unitPriceSnapshot": 85000
    }
  ]
}
```

All fields are optional, but at least one must be supplied. When `items` is supplied it replaces the quote's item list. Admin-only fields, including admin notes and the admin workflow status, are not accepted.

A draft item can be created or updated before customisation is complete:

```json
{
  "items": [
    {
      "productId": "00000000-0000-0000-0000-000000000000",
      "quantity": 1,
      "productNameSnapshot": null,
      "imageUrlSnapshot": null,
      "unitPriceSnapshot": null
    }
  ]
}
```

### Update quote status (admin)

```json
{
  "status": "reviewing",
  "note": "Measurements are being reviewed."
}
```

Valid admin status transitions:

| From | To |
| --- | --- |
| `pending` | `reviewing`, `cancelled` |
| `reviewing` | `approved`, `cancelled` |
| `approved` | `completed`, `cancelled` |
| `completed` | — |
| `cancelled` | — |

### Quote email notification

After every quote submission — guest or authenticated — the existing internal notification email is sent to Aleva, and the customer confirmation email is sent when `notify_customer_on_quote` is enabled. The customer email includes the quote reference, current status, submitted items, available estimated total, and a `LIVE_URL/tracking/quote/:orderNumber` link. The internal email includes:

- Customer name, email, phone, and preferred contact method
- Quote reference number and status
- Submission date
- Customer notes
- All quote items with snapshots
- Estimated total (when prices are available)
- A link to the admin quotes panel

The email is fire-and-forget. If it fails, the quote submission is unaffected.

## Mobile receipt upload sessions

The checkout page can create a short-lived session for a mobile receipt upload. The mobile page submits the uploaded receipt URL and public ID, and checkout can poll the session. Sessions expire after 30 minutes.

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `POST` | `/api/checkout/mobile-sessions` | Public | Creates a session from `{ "sessionId": "..." }`, or returns the current status when the session is still active. |
| `GET` | `/api/checkout/mobile-sessions/:sessionId` | Public | Returns `status`, `receiptUrl`, and `receiptPublicId`; returns 404 for missing or expired sessions. |
| `PATCH` | `/api/checkout/mobile-sessions/:sessionId` | Public | Stores required `receiptUrl` and `receiptPublicId` and marks the session uploaded; returns 404 for missing or expired sessions. |

## Cart

Cart management is authenticated-only: each authenticated profile has one active cart at a time. `POST /api/cart/submit` additionally supports a one-time guest checkout without a token. Cart items store complete snapshots of the product name, image, price, size, color, material, and optional custom measurements at the time of adding or guest submission — cart and order displays never depend on live product data. When the same product and configuration combination is added again to an authenticated cart, the quantity increases instead of creating a duplicate row.

### Cart status lifecycle

The `carts` table has a `status` field that tracks where the cart is in its lifecycle:

| Status | Meaning |
| --- | --- |
| `active` | The cart the customer is currently building. Only one active cart per profile is allowed at a time, enforced by a partial unique index at the database level. |
| `submitted` | The cart has been submitted by the customer. It is read-only and preserved for history. |
| `abandoned` | Reserved for future use (for example, carts that expire without being submitted). |

### Cart item snapshots

Each `cart_items` row stores the complete state of the item at the time it was added:

- `product_name_snapshot` — the product name as it appeared when added
- `image_url_snapshot` — the product image URL at time of adding
- `unit_price_snapshot` — the price at time of adding
- `currency` — the flattened three-letter code selected when the item was added, from the active admin-managed currency catalogue (for example `NGN`, `USD`, `GBP`, or `EUR`)
- `prices_snapshot` — the complete active product `prices` array at the time of adding, retaining every available currency price
- `selected_color`, `selected_material`, `selected_size` — the customer's chosen options
- `custom_measurements` — an optional JSONB object of product-defined measurement values

These snapshots are the source of truth for displaying the cart. If a product is later renamed, repriced, or deleted, the cart item still shows what the customer originally selected. `product_id` is nullable to support fully custom items with no catalogue record. `unitPriceSnapshot` and `totalSnapshot` remain JSON numbers; currency is returned separately as a code. The cart itself also returns nullable `selectedCurrency`, which the frontend may use with each item's `pricesSnapshot` to resolve display prices without backend conversion or enforcement.

### Endpoints

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/cart` | Customer token | Returns the active cart with all items. Creates an empty active cart if none exists. |
| `POST` | `/api/cart/items` | Customer token | Adds an item to the active cart, or increases quantity if the same combination already exists. |
| `PATCH` | `/api/cart/items/:id` | Customer token | Updates quantity, size, color, or material on an owned active cart item. At least one field required. |
| `DELETE` | `/api/cart/items/:id` | Customer token | Removes one item from the active cart. |
| `DELETE` | `/api/cart` | Customer token | Clears all items from the active cart. |
| `POST` | `/api/cart/submit` | Public; customer token optional | Submits an authenticated user's active cart, or creates a one-time guest order from the supplied item snapshots. |
| `GET` | `/api/cart/history` | Customer token | Returns all previously submitted cart snapshots for the authenticated profile, newest first. |

### Add an item

The frontend sends the complete item snapshot. The backend does not look up product details to populate the cart.

```json
{
  "productId": "00000000-0000-0000-0000-000000000000",
  "productNameSnapshot": "Classic Leather Loafer",
  "imageUrlSnapshot": "https://images.example.com/loafer.jpg",
  "quantity": 1,
  "selectedSize": 42,
  "selectedColor": "Brown",
  "selectedMaterial": "Full Grain Leather",
  "unitPriceSnapshot": 85000,
  "currency": "NGN",
  "pricesSnapshot": [
    { "currencyId": "00000000-0000-0000-0000-000000000001", "currency": "NGN", "name": "Nigerian Naira", "symbol": "₦", "amount": 85000 },
    { "currencyId": "00000000-0000-0000-0000-000000000002", "currency": "USD", "name": "US Dollar", "symbol": "$", "amount": 55 }
  ],
  "customMeasurements": {
    "footLength": "10.5",
    "footWidth": "4.2"
  }
}
```

`productId` is optional and nullable. All snapshot fields except `quantity`, `unitPriceSnapshot`, and `currency` are optional. `currency` must be an active code from the existing admin-managed currency catalogue. `pricesSnapshot` may contain the full product price objects (`currencyId`, `currency`, `name`, `symbol`, `amount`) and is preserved unchanged. `customMeasurements` accepts a dynamic JSON object or `null`; its keys are not hard-coded. Duplicate detection matches on `productId`, `selectedSize`, `selectedColor`, `selectedMaterial`, `customMeasurements`, and `currency`; a match increases quantity instead of inserting a new row. A cart may contain items in different currencies.

### Update a cart item

At least one field must be provided.

```json
{
  "quantity": 2,
  "selectedSize": 43,
  "selectedColor": "Black",
  "selectedMaterial": "Suede",
  "customMeasurements": {
    "footLength": "10.7",
    "footWidth": "4.3"
  }
}
```

Set `customMeasurements` to `null` to remove saved measurements from an item.

### Select a cart currency

`PATCH /api/cart` accepts `selectedCurrency` alongside delivery and payment fields. It is optional and nullable; the backend stores it on the cart but does not require every item to have a price in that currency.

```json
{ "selectedCurrency": "NGN" }
```

### Submit the cart

The frontend sends the customer's contact preference with the submission request. With a customer token, the API submits that user's active cart. Without a token, it creates a guest order from the supplied `items` array; guest orders do not create an account or an active cart.

Submit with email contact:

```json
{
  "contactMethod": "email"
}
```

Submit with WhatsApp contact and a new phone number:

```json
{
  "contactMethod": "whatsapp",
  "phoneNumber": "+2348012345678"
}
```

Submit with WhatsApp using the phone number already saved on the profile:

```json
{
  "contactMethod": "whatsapp"
}
```

`contactMethod` is required. `phoneNumber` is optional. For authenticated submissions, when `whatsapp` is selected and `phoneNumber` is provided, the number is saved to the customer's profile for future submissions. When `whatsapp` is selected and no `phoneNumber` is provided, the phone already saved on the profile is used. If no phone exists anywhere, the request is rejected with a `400` error.

For a guest submission, include `items` (at least one item), plus any available guest and delivery details. `guestName`, `guestEmail`, `guestPhone`, `state`, `city`, `address`, `paymentUrl`, `receiptUrl`, and `selectedCurrency` are accepted. Include `pricesSnapshot` per item when available; both it and `selectedCurrency` are retained in the resulting order history. `guestEmail` enables the customer confirmation email when `notify_customer_on_cart` is enabled.

```json
{
  "contactMethod": "whatsapp",
  "guestName": "Ada Okafor",
  "guestEmail": "ada@example.com",
  "guestPhone": "+2348012345678",
  "state": "Lagos",
  "city": "Victoria Island",
  "address": "12 Example Street",
  "items": [
    {
      "productId": "00000000-0000-0000-0000-000000000000",
      "productNameSnapshot": "Classic Leather Loafer",
      "imageUrlSnapshot": "https://images.example.com/loafer.jpg",
      "quantity": 1,
      "selectedSize": 42,
      "selectedColor": "Brown",
      "selectedMaterial": "Full Grain Leather",
      "unitPriceSnapshot": 85000,
      "currency": "NGN"
    }
  ]
}
```

Response:

```json
{
  "success": true,
  "message": "Cart submitted successfully",
  "data": {
    "submittedCartId": "00000000-0000-0000-0000-000000000000",
    "historyId": "00000000-0000-0000-0000-000000000001",
    "orderNumber": "Aleva-2026-C00001",
    "newActiveCartId": "00000000-0000-0000-0000-000000000002"
  }
}
```

For a guest submission, `submittedCartId` and `newActiveCartId` are `null`; `historyId` and `orderNumber` identify the submitted order.

Possible errors:

| Status | Condition |
| --- | --- |
| `400 Bad Request` | `contactMethod` missing or invalid; guest submission has no `items`; or an authenticated WhatsApp submission has no available phone number. |
| `404 Not Found` | The authenticated profile has no active cart. |

Each submission runs in a single database transaction. Authenticated submissions lock the active cart row at the start to prevent concurrent submission; guest submissions write a standalone order-history record. Both flows preserve each selected item currency. If any step fails, the transaction rolls back. For authenticated submissions, the cart remains active and unchanged.

### Cart submission lifecycle

```
Customer adds items → POST /api/cart/items
        ↓
Backend finds or creates active cart
        ↓
Customer updates items → PATCH /api/cart/items/:id
        ↓
Customer submits → POST /api/cart/submit
        ↓
Transaction begins:
  1. Active cart row locked
  2. Profile phone updated if new number provided
  3. All cart items read
  4. Snapshot written to cart_history (items JSONB + total_snapshot)
  5. Cart status: active → submitted
  6. New empty active cart created
Transaction committed
        ↓
Internal notification email sent to Aleva (fire-and-forget)
        ↓
Customer immediately has a new empty active cart
```

### Cart history

`GET /api/cart/history` returns all submitted carts for the authenticated profile. Each record contains the complete item snapshot as it existed at submission time, the calculated total, and the submission timestamp. This is the foundation for a future "My Orders" view.

```json
[
  {
    "id": "00000000-0000-0000-0000-000000000001",
    "originalCartId": "00000000-0000-0000-0000-000000000000",
    "profileId": "00000000-0000-0000-0000-000000000003",
    "items": [
      {
        "productId": "00000000-0000-0000-0000-000000000000",
        "productNameSnapshot": "Classic Leather Loafer",
        "imageUrlSnapshot": "https://images.example.com/loafer.jpg",
        "quantity": 1,
        "selectedSize": 42,
        "selectedColor": "Brown",
        "selectedMaterial": "Full Grain Leather",
        "unitPriceSnapshot": 85000,
        "currency": "NGN"
      }
    ],
    "totalSnapshot": 85000,
    "currency": "NGN",
    "completedAt": "2025-01-01T12:00:00.000Z",
    "createdAt": "2025-01-01T12:00:00.000Z"
  }
]
```

### Cart email notification

After every successful cart submission, the existing internal notification email is sent to Aleva and the customer confirmation email is sent when `notify_customer_on_cart` is enabled. For authenticated orders, the customer email goes to the account email; for guest orders, it goes to `guestEmail` when supplied. The customer email includes the order number, current status, cart item snapshots, total, and a `LIVE_URL/tracking/cart/:orderNumber` link. The internal email includes the customer's name, email, phone, preferred contact method, all cart items with snapshots, the order total, and an `ADMIN_URL` dashboard link. Delivery is non-blocking and cannot undo the submitted cart.

## Order administration, tracking, payments, and notifications

### Admin cart orders

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/admin/cart/history?customerId=&productId=&status=` | Lists submitted cart orders, with optional filters. |
| `GET` | `/api/admin/cart/history/:id` | Returns one order, including customer details, item snapshot, payment/receipt fields, and status history. |
| `PATCH` | `/api/admin/cart/history/:id/status` | Updates flexible status. Body: `{ "status": "shipped", "note": null }`. |
| `PATCH` | `/api/admin/cart/history/:id/payment` | Updates payment/receipt fields. Body may include `paymentUrl`, `receiptUrl`, and `receiptPublicId`. |
| `PATCH` | `/api/admin/cart/history/:id/fulfillment` | Updates optional `shippingTrackingNumber`, `shippingTrackingUrl`, and `shippingDetails`. |

### Quote and cart payment/receipt endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `PATCH` | `/api/admin/quotes/:id/payment` | Admin updates quote payment/receipt fields. |
| `PATCH` | `/api/admin/quotes/:id/fulfillment` | Admin updates quote shipping/tracking data. |
| `PATCH` | `/api/quotes/:id/receipt` | Quote owner stores Cloudinary `receiptUrl` and optional `receiptPublicId`. |
| `GET` | `/api/cart/history/:id` | Cart owner retrieves one submitted order with its status history. |
| `PATCH` | `/api/cart/history/:id/receipt` | Cart owner stores Cloudinary `receiptUrl` and optional `receiptPublicId`. |

Customers never upload files through this backend; receipt URLs/public IDs are supplied after frontend Cloudinary upload.

### Customer tracking

Cart tracking is public and uses the cart order number as the customer-facing tracking reference, so it supports both authenticated and guest orders. It returns only safe tracking data: order number/type, status history without internal notes, submission dates, item snapshots, numeric total, its `currency`, and shipping tracking number/URL. It never exposes customer, contact, address, payment, receipt, shipping-detail, or admin-note data. Quote tracking likewise uses the customer-facing quote reference and returns only its safe tracking response.

| Method | Endpoint | Auth |
| --- | --- | --- |
| `GET` | `/api/tracking/quote/:orderNumber` | Public |
| `GET` | `/api/tracking/cart/:orderNumber` | Public |

Tracking responses include the order number/type, flexible current status, safe status history, dates, complete snapshots, total, and shipping tracking data. They deliberately omit admin notes, customer profile data, contact and address details, payment/receipt fields, shipping details, and status-change actor data.

### Contact and academy administration

| Method | Endpoint |
| --- | --- |
| `PATCH` | `/api/admin/contact/:id/is-read` |
| `PATCH` | `/api/admin/academy/applications/:id/is-read` |

Both accept `{ "isRead": true }` or `{ "isRead": false }`.

### Settings

Admin and super-admin users can use `GET /api/admin/settings` and `PATCH /api/admin/settings/:key`. `PATCH` accepts `value` (a string, boolean, or `null`) and/or `valueJson`. Notification keys validate booleans; `notification_email` validates email; keys ending in `_url` validate URLs.

Quote, cart, contact, and academy notifications read the existing notification settings. Database writes complete first; Resend failures are logged and do not roll back a submission or status update. Customer emails link to configured `LIVE_URL` tracking pages (`/tracking/quote/:orderNumber` and `/tracking/cart/:orderNumber`), and admin emails use configured `ADMIN_URL` dashboard links.

## Favorites

Favorites belong to authenticated profiles. Each profile can favorite a product only once.

| Method | Route | Auth | Purpose / usage |
| --- | --- | --- | --- |
| `GET` | `/api/favorites` | Customer token | Lists the authenticated profile's favorite products with image metadata. |
| `POST` | `/api/favorites/:productId` | Customer token | Adds an active product to favorites. |
| `DELETE` | `/api/favorites/:productId` | Customer token | Removes an owned favorite by product ID. |

Example usage:

```http
POST /api/favorites/00000000-0000-0000-0000-000000000000
Authorization: Bearer <access_token>
```

---

## Quote, cart addresses, receipts, and analytics

Guest quotes remain at `POST /api/quotes`; authenticated customers use `/api/cart`. Cloudinary uploads are performed by the frontend—the API only stores the submitted URLs. `state`, `city`, `address`, `paymentUrl`, and `receiptUrl` are nullable and may be explicitly set to `null`.

```http
POST /api/quotes
Content-Type: application/json

{
  "guestName": "Ada", "guestEmail": "ada@example.com", "items": [],
  "state": "Lagos", "city": "Victoria Island", "address": "12 Example Street",
  "receiptUrl": "https://res.cloudinary.com/example/image/upload/receipt.jpg"
}
```

```http
PATCH /api/cart
Authorization: Bearer <access_token>
Content-Type: application/json

{ "state": "Lagos", "city": "Ikeja", "address": "10 Allen Avenue", "paymentUrl": null, "receiptUrl": null }
```

`PATCH /api/quotes/:id` accepts the address and URL fields for an owned customer quote. Admin quote payment updates use `PATCH /api/admin/quotes/:id/payment`; submitted cart-order payment/address updates use `PATCH /api/admin/cart/history/:id/payment`. Existing receipt routes remain available. All quote statuses are flexible non-empty strings; the established values are `pending`, `reviewing`, `approved`, `completed`, and `cancelled`. Update a status with:

```http
PATCH /api/admin/quotes/:id/status
Authorization: Bearer <admin_access_token>
Content-Type: application/json

{ "status": "reviewing" }
```

`GET /api/admin/analytics?from=2026-01-01&to=2026-08-01` is restricted to `admin` and `super_admin`. It returns product lifecycle and daily-view totals/top products, quote and submitted-cart status/value/recent activity, user totals, contact totals/unread/recent data, and academy status/experience breakdowns. Cart values are returned as `carts.totalValueByCurrency`, an array of numeric `totalSnapshot` values paired with their `currency`; totals are never combined across currencies. Both dates are optional and use inclusive calendar dates.

Apply `src/database/migrations/015_addresses_analytics_and_product_views.sql` after migrations 001–014. It adds only nullable address/payment columns and the daily product-view aggregate table; no new environment variables are required.

## Deployment

## Multi-currency product pricing

Migration `018_a_and_product_prices.sql` adds an admin-managed `currencies` catalogue and a `product_prices` relationship. A currency has `id`, three-letter uppercase `code`, `name`, `symbol`, `isDefault`, and `isActive`. The database permits at most one default currency and prevents duplicate product/currency assignments.

Prices are manually maintained by admins. `basePrice` and existing variant `priceAdjustment` fields are unchanged for backward compatibility. Currency prices are independent, stored amounts; this backend has no exchange-rate API and never performs automatic conversion. The frontend must likewise only select a stored product price, never calculate one.

Active currencies are available to storefront clients at `GET /api/currencies`. Admin currency management requires an admin or super-admin bearer token:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/admin/currencies` | List active and inactive currencies. |
| `POST` | `/api/admin/currencies` | Create a currency. |
| `PATCH` | `/api/admin/currencies/:id` | Edit code, name, symbol, or active state. |
| `PATCH` | `/api/admin/currencies/:id/default` | Make a currency the default (and active). |
| `DELETE` | `/api/admin/currencies/:id` | Deactivate a non-default currency without removing pricing history. |

Set another default before deactivating or deleting the current default. Currency codes and symbols are supplied by the admin—none are hardcoded by the API.

Product creation and update accept an optional `prices` list. When supplied on an update it transactionally replaces that product's currency-specific prices; every referenced currency must be active, and duplicate `currencyId` values are rejected.

```json
{
  "name": "Classic Shirt",
  "basePrice": 85000,
  "prices": [
    { "currencyId": "00000000-0000-0000-0000-000000000001", "amount": 85000 },
    { "currencyId": "00000000-0000-0000-0000-000000000002", "amount": 55 }
  ]
}
```

Dedicated admin product-price endpoints are also available:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/admin/products/:id/prices` | List a product's stored prices. |
| `PUT` | `/api/admin/products/:id/prices` | Transactionally replace prices with `{ "prices": [...] }`. |
| `POST` | `/api/admin/products/:id/prices` | Add or upsert `{ "currencyId", "amount" }`. |
| `PATCH` | `/api/admin/products/:id/prices/:currencyId` | Change the stored amount with `{ "amount" }`. |
| `DELETE` | `/api/admin/products/:id/prices/:currencyId` | Remove that stored price. |

Public product responses, including product lists, featured products, collection products, and favorites, include active manually stored prices with the currency details needed for selection:

```json
{
  "basePrice": 85000,
  "prices": [
    {
      "currencyId": "00000000-0000-0000-0000-000000000001",
      "currency": "NGN",
      "name": "Nigerian Naira",
      "symbol": "₦",
      "amount": 85000
    }
  ]
}
```

If a product has no stored price for the currency selected by a client, its `prices` array simply has no matching `currencyId`; the client must treat that currency as unavailable for that product. The API does not fall back to, derive, or convert another price. The default currency identifies the admin-selected primary currency, but does not create missing product prices or alter `basePrice`.

When a product is added to a cart, the frontend may send that complete `prices` array as `pricesSnapshot`. The API stores it unchanged on the item and returns it with every cart or order item. Active carts also have nullable `selectedCurrency`, updated through `PATCH /api/cart`; guest submissions accept the same field and preserve it in order history. Price resolution for an item's selected cart currency is deliberately a frontend concern—this backend neither converts currencies nor requires every item to support the cart currency.

## Reusable product measurements

Migration `017_measurements.sql` adds a reusable `measurements` catalogue and the `product_measurements` assignment table. A measurement definition stores its title and one Cloudinary instructional `image_url`; `product_measurements` stores the product-specific `value` and `sort_order`. This keeps a guide such as **Chest** reusable across products while allowing each product to have its own value. A unique `(product_id, measurement_id)` constraint prevents duplicate assignments, and foreign keys clean assignments when either the product or definition is deleted.

Measurement management requires an existing admin or super-admin bearer token:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/admin/measurements` | List reusable measurement definitions. |
| `POST` | `/api/admin/measurements` | Create a definition. |
| `PATCH` | `/api/admin/measurements/:id` | Update its title and/or image URL. |
| `DELETE` | `/api/admin/measurements/:id` | Delete a definition and its assignments. |
| `GET` | `/api/admin/products/:productId/measurements` | List a product's assignments in sort order. |
| `POST` | `/api/admin/products/:productId/measurements` | Assign an existing definition. |
| `PATCH` | `/api/admin/products/:productId/measurements/:measurementId` | Update the assignment value and/or sort order. |
| `DELETE` | `/api/admin/products/:productId/measurements/:measurementId` | Remove the assignment. |

The frontend uploads instructional images to Cloudinary. This API does not upload files; it only accepts and stores the returned URL:

```json
{ "title": "Chest", "imageUrl": "https://res.cloudinary.com/example/image/upload/chest-guide.jpg" }
```

Products may also receive assignments in the existing admin create or update payload. Supplying `measurements` replaces that product's assignments transactionally, following the same pattern as its nested colors, materials, and sizes:

```json
{
  "name": "Classic Shirt",
  "measurements": [
    { "measurementId": "00000000-0000-0000-0000-000000000001", "value": "42 inches", "sortOrder": 0 },
    { "measurementId": "00000000-0000-0000-0000-000000000002", "value": "36 inches", "sortOrder": 1 }
  ]
}
```

Public product responses and existing admin product responses now include an ordered `measurements` array when applicable (or `[]`):

```json
{
  "measurements": [
    {
      "id": "assignment-id",
      "measurementId": "measurement-id",
      "title": "Chest",
      "value": "42 inches",
      "imageUrl": "https://res.cloudinary.com/example/image/upload/chest-guide.jpg",
      "sortOrder": 0
    }
  ]
}
```

Measurements are display guidance only and are separate from variants. Existing variants continue to represent selectable size, color, SKU, availability, and price-adjustment data.

## Studio services, moods, and inspirations

Studio image endpoints use the existing external-upload convention: upload images through the configured media provider, then send the resulting URL and public ID to the API.

Public endpoints:

- `GET /api/studio/services` lists active services; `GET /api/studio/services/:slug` retrieves one active service.
- `GET /api/studio/services/:slug/inspirations` lists active inspirations attached to that service, including their active moods.
- `GET /api/studio/moods` lists active, globally reusable moods.

Admin endpoints under `/api/admin/studio` require an admin or super-admin token. `GET` and `POST /services`, plus `PATCH /services/:id`, manage services. The equivalent `/moods` routes manage globally reusable moods. `GET` and `POST /inspirations`, plus `PATCH /inspirations/:id`, manage inspirations. Service and mood associations are set with `serviceIds` and `moodIds`. Deactivate records with `isActive: false` to retain stable IDs for future references.

Inspirations use `kind: "photo_inspiration"` or `kind: "makeup_look"`. `price` is optional; only makeup looks can have a price. Service and inspiration image uploads are represented by their image URL and provider public ID. Apply migration `031_studio_services_moods_inspirations.sql` through the normal migration process before using these endpoints.

### Studio availability

Availability is generated from the studio-local working schedule; dates and slots do not need to be pre-created. Monday–Saturday runs 09:00–19:00 and Sunday runs 13:00–19:00, in 60-minute start-time increments. `STUDIO_TIME_ZONE` controls the studio-local calendar and past-time cutoff, defaulting to `Africa/Lagos`. Each hour has a capacity of four bookings. Only bookings with `submitted_at` set and status `pending_review`, `in_progress`, or `completed` reserve capacity; drafts do not.

- `GET /api/studio/availability?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `GET /api/admin/studio/availability?from=YYYY-MM-DD&to=YYYY-MM-DD` lists explicitly blocked dates.
- `POST /api/admin/studio/availability/dates` blocks a date with `{ "date": "2026-12-04", "notes": "Private event" }` (`notes` is optional and nullable).
- `PATCH /api/admin/studio/availability/dates/:id` updates a note or reopens a date with `{ "isBlocked": false }`.

Public GET requires both inclusive date bounds, spanning at most 366 dates. Its `data` contains `unavailableDates` (only admin-blocked dates) and generated `slots` with `date`, `startTime`, `endTime`, `capacity`, `bookedCount`, `remainingCapacity`, and `isAvailable`. Blocked dates have no generated slots in the response. Full dates are not admin-blocked: their hourly slots remain present with zero remaining capacity. Admin block endpoints require an admin or super-admin token. Manual date creation, bulk date creation, and manual slot creation/editing are not supported by this availability model. Apply migrations 031–040 in order.

### Studio booking drafts and submission

Studio booking endpoints require an authenticated customer token. Drafts are owned by the customer account, can be retrieved from another device through the draft list, and are separate from submitted bookings. Draft updates accept `bookingDate` and `bookedStartTime` selected from the generated public availability response, along with `serviceId`, `inspirationIds`, `preferredLocation`, `numberOfPeople`, `specialRequests`, and `additionalNotes` as progressive fields. Legacy availability ID fields are accepted for existing drafts.

- `GET /api/studio/bookings/drafts` lists the authenticated customer's drafts.
- `POST /api/studio/bookings/drafts` creates a draft.
- `GET /api/studio/bookings/drafts/:id` retrieves an owned draft.
- `PATCH /api/studio/bookings/drafts/:id` updates an owned draft.
- `POST /api/studio/bookings/drafts/:id/submit` validates and submits the draft.
- `GET /api/studio/bookings/:id` retrieves an owned submitted booking.
- `GET /api/studio/bookings` lists the authenticated customer's submitted booking history.

Submission changes status to `pending_review`. It revalidates the active service, admin block state, configured Studio operating hours and hourly capacity, service-linked active inspirations, required session location and attendee count. The service duration determines the booking end time and must fit within working hours. A transaction-scoped advisory lock serializes booking submissions and block changes for a date before capacity is counted, preventing concurrent submissions from exceeding the configured hourly capacity. Submitted schedules and makeup-look prices are stored as snapshots. Migrations 033–040 update booking lifecycle and capacity constraints; migration 063 seeds the admin-configurable Studio schedule and capacity.

Admin and super-admin booking management endpoints are under `/api/admin/studio`:

- `GET /bookings` lists submitted bookings and supports `status`, `serviceId`, `date`, `from`, `to`, and `q` filters. Search checks booking ID, customer name, and email.
- `GET /bookings/:id` retrieves one submitted booking with customer, service, inspiration, price snapshot, session, and schedule details.
- `PATCH /bookings/:id/status` updates a submitted booking status with `{ "status": "in_progress" }`.

Supported submitted statuses are `pending_review` (initial), `in_progress`, and `completed`. Admin updates accept these values without imposing transition rules. There are no confirmation, cancellation, or payment statuses. Customers use `GET /api/studio/bookings` and `GET /api/studio/bookings/:id` for their own submitted history and details; ownership is enforced on each query. Apply migration `034_studio_booking_statuses.sql` after migration 033, followed by the later migrations in order.

### Studio booking galleries

Gallery endpoints are admin-only and live under `/api/admin/studio/galleries`. Images are uploaded through the existing media-provider workflow; these endpoints register provider URLs and public IDs. `draft` galleries are private, `available` galleries are prepared for future customer access, and `archived` galleries are hidden. This task does not add customer gallery routes.

- `GET /api/admin/studio/galleries?status=&bookingId=&q=` lists galleries and customer/booking summaries.
- `POST /api/admin/studio/galleries` creates one gallery for a submitted booking using `{ "bookingId": "...", "title": "..." }`.
- `GET /api/admin/studio/galleries/:id` retrieves booking details, originals, and edited photos.
- `PATCH /api/admin/studio/galleries/:id` updates its title or status.
- `POST /api/admin/studio/galleries/:id/photos` adds multiple original photographs.
- `DELETE /api/admin/studio/galleries/:id/photos/:photoId` removes an original and any linked edit records.
- `POST /api/admin/studio/galleries/:id/edits` adds an edited photograph, optionally linked to an original.
- `PATCH /api/admin/studio/galleries/:id/edits/:editId` replaces an edited image or updates its original association/caption.
- `DELETE /api/admin/studio/galleries/:id/edits/:editId` removes an edited photograph.

### Studio email notifications and Google Calendar

Studio booking submissions, payment receipt submissions/decisions, reschedules, gallery availability, submitted selections, and completed edited-photo sets are recorded in `studio_notification_outbox` within the same transaction as the booking/payment/gallery change. A background worker sends these messages through the existing Resend mailer and stores provider references, delivery state, retry count, next attempt, and last error. Resend idempotency keys and the unique outbox key prevent duplicate sends during workflow or worker retries. Admins can inspect failed integration jobs at `GET /api/admin/studio/integrations/failed`, retry a notification with `POST /api/admin/studio/notifications/:id/retry`, and retry Calendar synchronization with `POST /api/admin/studio/bookings/:id/calendar/retry`.

Booking emails go to the customer and all active `admin`/`super_admin` profiles. Receipt submission and photo-selection emails also notify those admins. Approval/rejection, schedule, and gallery lifecycle emails go to the customer. Templates use the existing Aleva email brand and central Resend mailer.

The dedicated Calendar account is `alevastudiosbykamdi@gmail.com`. An admin starts authorization at `GET /api/admin/studio/calendar/oauth/start`; Google returns to the public callback `GET /api/admin/studio/calendar/oauth/callback`, which validates and consumes a short-lived, one-time server-side OAuth state. `GET /api/admin/studio/calendar/oauth/status` reports whether authorization is configured and stored, without returning credentials. The callback accepts only the dedicated account and encrypts its refresh token at rest. A calendar job is added in the same transaction as the first confirmed booking payment; partial payment is sufficient. Paystack verification, admin-approved bank transfers, and reward-credit payments use this path. The worker creates deterministic events for Studio, Makeup, Videography, and Rentals; subsequent confirmed payments update the existing event and its payment summary. Valid customer addresses and active admin addresses are invited. Event date/time values use `STUDIO_TIME_ZONE` (default `Africa/Lagos`). The sync table stores booking type, calendar/event IDs, and retry state. Failed deliveries remain inspectable at `GET /api/admin/studio/integrations/failed`; retry Studio events with `POST /api/admin/studio/bookings/:id/calendar/retry` and shared-service events with `POST /api/admin/studio/service-bookings/:type/:id/calendar/retry`. There is no booking cancellation endpoint or cancelled status; cancellation notifications and safe Calendar event deletion are available to a future cancellation workflow without changing the current lifecycle.

Configure `GOOGLE_CALENDAR_OAUTH_REDIRECT_URI` to exactly match the callback registered in Google Cloud, with no leading or trailing whitespace. The backend trims this value. Set `GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY` to a base64-encoded 32-byte key (for example, generate one with `openssl rand -base64 32`), and set `STUDIO_GOOGLE_CALENDAR_ID` to the dedicated account's Calendar ID (defaults to that account's primary calendar). Keep the existing `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_OAUTH_STATE_SECRET`. Enable the Google Calendar API in the same Google Cloud project. OAuth requests only `calendar.events` plus identity scopes used to confirm the dedicated account. Apply migrations `044_studio_notifications_calendar.sql` and `068_booking_calendar_shared_services.sql` through the normal migration process; do not apply them automatically to production. The integration is not operational until the account completes OAuth and a real event is verified in its Calendar.

Originals and edited photographs use separate tables. Gallery ownership/customer identity is derived through the booking foreign key; no duplicate customer or booking records are stored. Apply migration `035_studio_booking_galleries.sql` after migration 034.

### Customer gallery access and photo selection

Customer gallery routes require an authenticated customer token and only return galleries in `available` status linked through the customer's own submitted booking. Gallery details include original photos, selection state, edited photographs, and booking context. `PUT` replaces the editable selection set; `POST .../selections/submit` finalizes it once. Submitted selections cannot be changed by the customer; no reopening endpoint exists.

- `GET /api/studio/galleries` lists the customer's available galleries.
- `GET /api/studio/galleries/:id` retrieves one owned, available gallery with originals and edits.
- `PUT /api/studio/galleries/:id/selections` replaces draft selections using `{ "photoIds": ["..."] }`.
- `POST /api/studio/galleries/:id/selections/submit` finalizes the current selection set.

Admin gallery details include `isSelected` on each original and `selectionSubmittedAt` for the finalization state. Migration `036_studio_gallery_selections.sql` stores selections against gallery/original-photo pairs. Images are returned through the existing media-provider URL convention; provider-level asset privacy and delivery are controlled by the configured media provider.

Apply migrations `011_product_draft_nullable_fields.sql`, `012_order_numbers_payment_settings.sql`, and `013_order_fulfillment_and_cart_item_variant_snapshot.sql` in numeric order before using these endpoints.

All endpoints retain the standard response envelope: `{ "success": true, "message": "...", "data": {} }`.


### Pxxl

Deploy the compiled Node.js service to Pxxl and configure the documented runtime variables there. Pxxl provides the managed PostgreSQL database through `DATABASE_URL`; this backend has no external identity-service dependency.

| Setting | Value |
| --- | --- |
| Build command | `npm install --include=dev && npm run build` |
| Start command | `node dist/server.js` |
| Health check path | `GET /api/health` |

Set `NODE_ENV=production`. The server uses SSL for PostgreSQL connections in production.

For the Aleva Netlify deployment, set the backend's `FRONTEND_URL` and `LIVE_URL` to `https://aleva-frontend.netlify.app` and `ADMIN_URL` to `https://aleva-admin.netlify.app`. These values are included in the credentialed CORS allowlist; keep the existing local origins (`http://localhost:3000`, `http://localhost:5173`, and `http://localhost:3001`) for development. The CORS middleware also handles preflight `OPTIONS` requests and allows the existing `Content-Type` and `Authorization` headers and HTTP methods.

Set `NEXT_PUBLIC_API_BASE_URL` in the Aleva storefront's Netlify build environment and `VITE_API_BASE_URL` in the Aleva admin's Netlify build environment to the public backend API base URL. Do not put Google client secrets in either frontend.

The backend exposes Google Sign-In as a backend-owned authorization-code flow at `GET /api/auth/google`, using the single `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` pair. The inspected storefront and admin code currently have no Google sign-in button or call to this endpoint, and neither app configures a Google client ID. Adding the Cloud Console origins below does not by itself wire Google sign-in into either UI. In Google Cloud Console, configure the backend's Web application OAuth client with these Authorized JavaScript origins:

- `https://aleva-frontend.netlify.app`
- `https://aleva-admin.netlify.app`
- `http://localhost:3000`
- `http://localhost:3001`
- `http://localhost:5173`

The required Authorized redirect URI is the value of `GOOGLE_OAUTH_REDIRECT_URI`. The current local configuration is `http://localhost:5001/api/auth/google/callback`. For production, set this variable to `https://<public-backend-host>/api/auth/google/callback` and add that exact URL in Google Cloud Console; replace the host with the actual public API hostname and keep it identical to the backend setting. The callback is on the backend, not either Netlify site. The Studio Calendar integration has a separate callback controlled by `GOOGLE_CALENDAR_OAUTH_REDIRECT_URI` and is not the sign-in callback.
# Booking test records

Photography (`studio_bookings`) and shared-service (`service_bookings`) records expose `isTest` in booking responses. New records default to `false`; creation requests may explicitly provide a boolean. Existing rows are marked `true` by migration `060_booking_test_flag.sql`, with all other booking and related data preserved.

Operational booking and booking-gallery lists, availability and calendar capacity exclude test records. Admin photography and shared-service booking lists, plus admin Studio gallery listing/detail and management routes, accept `includeTest=true` to inspect associated test records. Customer-facing booking and gallery detail routes exclude them. Payment callbacks continue to process existing transactions by reference.
# Referral rewards

Customer referral codes are created on demand and can be retrieved from `GET /api/referrals`. Email OTP verification accepts an optional `referralCode`; Google OAuth accepts `referralCode` on `GET /api/auth/google`. Attribution is server validated, one-time per customer, and expires after two years by default. Admins can pause new attribution and change duration through `PATCH /api/admin/referrals/settings`.

Admin booking completion grants the first reward only after the booking is completed, fully paid, and not marked as a test booking. The grant uses the configured percentage (10% by default) or fixed amount, based on the full booking price. Rewards expire two years after grant by default; admin settings can change the duration or set it to `null` for no expiry. Granting is checked in the same database transaction as completion and final payment approval.

Customers can apply reward credit through `POST /api/studio/bookings/:id/payments/rewards` or `POST /api/service-bookings/:type/:id/payments/rewards`. The optional `amount` is a requested amount; the backend caps it at the outstanding booking amount and available credit. An optional `Idempotency-Key` makes retries safe. The resulting booking payment uses method `rewards`, reduces the existing financial summary, and is recorded in the reward transaction ledger. It is not an external cash payment.

Customer reward data is scoped to the authenticated referrer and exposes referred customer names and referral state, but not contact or payment details. Admin referral records and settings are available under `/api/admin/referrals`; manually revoking a granted reward requires a reason.
