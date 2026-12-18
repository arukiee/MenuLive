# MenuLive

An Olive & Cream digital restaurant menu and dine-in ordering platform built with the **MERN stack** (MongoDB, Express.js, React, Node.js). Each restaurant receives a permanent menu URL (`/m/:slug`) and a downloadable QR code. Owners manage dishes, prices, meal schedules, offers, and kitchen tickets in real time while guests browse on their phones, sign in with a one-time email code, and place dine-in orders.

🔗 **[Live Demo](https://menulive-alpha.vercel.app/)** · **[Restaurant Sign-In](https://menulive-alpha.vercel.app/owner)** · **[Sample Photography Prompts](docs/images.md)**

---

## Screenshots

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/menu.png" alt="The Olive Table customer menu in dark mode" width="250" />
      <br />
      <sub><b>Customer Menu (Dark Mode)</b><br />Hero banner, search, dietary &amp; category filters</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/mobile.png" alt="Mobile menu dish cards in light mode" width="250" />
      <br />
      <sub><b>Mobile Dish Cards (Light Mode)</b><br />Veg/Non-veg markers, pricing &amp; quick add to cart</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/dashboard.png" alt="Owner dashboard overview with live analytics" width="250" />
      <br />
      <sub><b>Owner Dashboard</b><br />Live view counts, dish availability &amp; popular opens</sub>
    </td>
  </tr>
</table>

---

## Features & Functionality

- **Permanent Menu URLs & QR Codes**: Each restaurant gets a stable `/m/:slug` path and a client-generated downloadable QR code (`qrcode`) that never changes when dishes or the restaurant name are edited.
- **Real-Time Menu Updates**: Owners update prices, sold-out status, descriptions, photos, and offers from `/owner`; open customer tabs update automatically via Server-Sent Events (or 15-second polling on Vercel) and optimistic `revision` checks prevent conflicting edits.
- **Meal-Time Scheduling (IST)**: Dishes can be served **All day** or restricted to **Breakfast** (7 am–11 am), **Lunch** (11 am–4 pm), or **Dinner** (4 pm–midnight) IST. Menus refresh at schedule boundaries and checkout re-validates availability server-side.
- **Dine-In Cart & Order Tracking**: Guests browse freely, add items to a per-restaurant cart, sign in via a 6-digit email OTP, specify a table number, and submit idempotent orders. Owners advance tickets (`Placed` → `Preparing` / `Declined` → `Ready` → `Served`), and either side can adjust table numbers when permitted.
- **Email OTP Authentication & Optional Offers**: Passwordless 6-digit email verification with SHA-256 hashed HTTP-only cookies, separate owner/customer sessions, `libphonenumber-js` phone validation, and an opt-in promotional offer email capped at once per café per day.
- **Validated Image Uploads**: Logo, cover, and dish photos (PNG, JPEG, WebP up to 2 MB and 16 megapixels) are verified by magic bytes, stripped of metadata, resized, and transcoded to WebP with `sharp`.
- **Private Owner Analytics**: Tracks total menu opens, hourly browsing distribution (IST), and dish-detail opens privately per restaurant.

---

## Technologies Used

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 7, `qrcode`, `lucide-react`, `@fontsource-variable/inter`, `@fontsource-variable/fraunces` |
| **Backend** | Node.js (≥ 22.13), Express 5, `sharp`, `nodemailer`, `libphonenumber-js` |
| **Database** | MongoDB (`mongodb` driver) + `mongodb-memory-server-core` for zero-config local persistence & tests |
| **Testing** | Built-in `node:test` runner, `supertest` |

---

## Application Architecture

```text
Browser (React 19 / Vite)
  ├── / & /m/:slug   ──▶ GET /api/menus/:slug · SSE /api/menus/:slug/events · POST /api/menus/:slug/views
  ├── Customer Cart  ──▶ POST /api/email/send & /verify ─▶ POST/GET /api/customer/orders/:slug
  └── /owner         ──▶ Email OTP Auth ─▶ PATCH /api/owner · CRUD /api/dishes · PATCH /api/owner/orders/:id
                                                │
                                     Express 5 API (server/)
                                                │
                                     MongoDB (menulive DB)
                                     ├── restaurants (menus, dishes, revisions, stats)
                                     ├── orders (tickets, idempotent receipts, TTL demo orders)
                                     ├── sessions & emailCodes & sendLimits (TTL-indexed auth)
                                     └── images (transcoded WebP binary buffers)
```

### API Overview

| Endpoint | Purpose |
| --- | --- |
| `POST /api/email/send`, `POST /api/email/verify` | Request and verify a 6-digit OTP for owner registration/login or customer sign-in |
| `POST /api/logout` | End the current owner session |
| `GET /api/customer/me`, `POST /api/customer/logout` | Inspect or end the current customer session |
| `GET` / `POST /api/customer/orders/:slug` | View customer orders and place idempotent dine-in orders |
| `PATCH /api/customer/orders/:slug/:id/table` | Customer table correction while status is `Placed` |
| `GET /api/owner/orders`, `PATCH /api/owner/orders/:id` | List kitchen tickets and advance order status |
| `PATCH /api/owner/orders/:id/table` | Owner table correction for active tickets |
| `GET` / `PATCH /api/owner` | Fetch or update private restaurant profile, settings, and analytics |
| `POST /api/dishes`, `PATCH` / `DELETE /api/dishes/:id` | Owner-only dish management (up to 200 dishes) |
| `GET /api/menus/:slug` | Public menu filtered by active IST meal service |
| `GET /api/menus/:slug/events` | Server-Sent Events stream for live menu updates |
| `POST /api/menus/:slug/views` | Record menu open and dish selection analytics |
| `GET /api/images/:id` | Serve WebP photos stored in MongoDB |

---

## Setup & Installation

### Prerequisites
- **Node.js** `22.13` or later and **npm**

### 1. Install dependencies

```sh
npm ci
```

### 2. Configure environment variables (optional)

Copy `.env.example` to `.env` if you want to customize MongoDB or SMTP settings:

- **Database**: By default, `npm start` launches a local MongoDB instance via `mongodb-memory-server-core` with persistent storage under `.local/data` (first run downloads the MongoDB binary, ~600 MB on Windows). To connect to your own MongoDB instance instead, set `MONGODB_URI` in `.env` (database name: `menulive`). Keep `.local/` and `.env` private.
- **Email verification (SMTP)**: Set `SMTP_USER` (e.g., Gmail address), `SMTP_PASS` (e.g., a [Google App Password](https://myaccount.google.com/apppasswords) without spaces), and adjust `SMTP_HOST` / `SMTP_PORT` for other providers.
- **Local walkthrough without SMTP**: Leave `SMTP_USER` and `SMTP_PASS` blank and set `OTP_CONSOLE=true` in `.env` while running on `127.0.0.1` in non-production mode to print 6-digit codes in the server terminal. Never enable `OTP_CONSOLE=true` with real accounts.

### 3. Build and run the application

```sh
npm start
```

This builds the React client (`vite build client`) and starts the Express server (`server/start.js`) on `http://127.0.0.1:3100/`:
- **Public sample menu**: [http://127.0.0.1:3100/](http://127.0.0.1:3100/)
- **Owner workspace**: [http://127.0.0.1:3100/owner](http://127.0.0.1:3100/owner)

Press `Ctrl+C` to stop. Restart with `npm start` after making changes to rebuild the frontend.

> **Testing QR codes on phones**: `127.0.0.1` is only reachable from the local machine. On a trusted local network, set `HOST` in `.env` to your machine's LAN IP, restart, and open the owner page via that IP before downloading the QR. For production deployments, set `VITE_PUBLIC_URL` to your HTTPS origin (without a trailing slash) prior to building.

---

## Walkthrough

1. **Create a restaurant account**: Open `/owner`, select **Create an account**, enter a restaurant name, email, and valid phone number (local numbers default to India; use an international prefix elsewhere), and optionally check **Start with the sample Italian menu**. Verify the 6-digit email code (expires in 5 minutes or 5 failed attempts).
2. **Test live updates**: Click **Open live menu** from **Overview** and keep that tab open beside `/owner`. Under **Your menu**, edit a dish price or mark it sold out and watch the customer tab update automatically.
3. **Customize restaurant & QR**: Under **Restaurant**, update the logo, cover image, tagline, location, active offer, table limit, or comma-separated categories (dishes must be moved out of a category before removing it), then download your permanent QR code.
4. **Place & manage dine-in orders**: On a restaurant menu, add available dishes to the cart, sign in as a customer using a 6-digit email code (with optional one-time offer opt-in), enter a table number, and place the order. Manage the ticket under **Orders** in `/owner` while tracking live status in **My orders** (both views poll every 8 seconds; root sample menu receipts expire automatically after 24 hours).

---

## Testing & Known Limitations

Run the integration test suite against an isolated temporary MongoDB database:

```sh
npm test
```

All **13 tests** in [server/api.test.js](server/api.test.js) pass (`node --test --test-concurrency=1`), covering:
- Email OTP registration, login, expiry, replay protection, phone binding, and logout
- Owner session isolation, optimistic revision handling, and category constraints
- Price/category/image validation (including spoofed files) and WebP serving
- IST meal-schedule boundaries, midnight transitions, and disabled-dish checkout rejections
- Private menu/dish analytics isolation
- Idempotent customer checkout, server-side total calculation, table validation, and order status transitions

### Known Limitations
- Views count all opens, including repeat visits; browsing hour analytics and meal windows use fixed Indian Standard Time (`UTC+05:30`).
- Local SSE live updates broadcast within a single Node process (multi-instance deployments would need a shared pub/sub layer; the Vercel deployment uses 15-second polling).
- Each owner account manages one restaurant with up to 200 dishes.
- Online payment processing is outside the scope of this version (payment happens at the restaurant).

---

## AI Development Experience (Code0)

I used the **[Code0 VS Code Extension](https://marketplace.visualstudio.com/items?itemName=frigga.code0)** during development to review checkout edge cases, audit mobile accessibility, and expand regression tests for meal availability and analytics. After each suggestion, I independently inspected the code, implemented or refined the changes, and verified all 13 tests in `npm test` along with a full Vite production build.

| Activity | How Code0 Helped | Independent Verification & Outcome |
| --- | --- | --- |
| **Customer checkout** | Flagged order-ID retries with altered details and suggested table, price, and access-control tests. | Reproduced a changed-table retry returning `200` in [server/orders.js](server/orders.js). Updated the handler to return `409` for altered tables or cart lines under the same order ID while keeping identical retries idempotent even after a table move. Tests in [server/api.test.js](server/api.test.js) verified server-computed totals (`₹0.29 × 3 = ₹0.87` despite forged client totals), unsafe table rejection, and cross-customer isolation. |
| **Mobile accessibility** | Highlighted missing search focus indicators, unlabeled cart controls, and filter buttons relying solely on visual state. | Audited [client/main.jsx](client/main.jsx), [client/orders.jsx](client/orders.jsx), and CSS; added focus outlines, dish-specific `aria-label` attributes, `aria-pressed` states, and explicit category scrolling, while keeping **Prepare** and **Decline** buttons separated to prevent accidental taps. Verified with a clean Vite build (screen-reader testing remains pending). |
| **Meal availability** | Extended [server/api.test.js](server/api.test.js) to test dish/category filtering, the midnight transition, and disabled breakfast items. | Compared test assertions against [shared/meals.js](shared/meals.js). Verified that missing or empty meal arrays stay all-day, and confirmed that at 7:30 am IST a disabled breakfast dish renders as sold out and checkout rejects it with HTTP `409`. |
| **Restaurant analytics** | Expanded the repeated-event test and added a two-restaurant isolation test using an isolated database. | Checked assertions against [server/api.js](server/api.js). Verified two menu opens and two dish opens record separate counts of `2`, only menu opens increment hourly buckets, malformed dish IDs return `400`, cross-restaurant dish IDs return `404`, and the second restaurant's counters remain untouched. |
