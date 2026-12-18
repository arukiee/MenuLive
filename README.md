# MenuLive

## Problem

Restaurants frequently face challenges in managing menus, maintaining order accuracy, and providing timely customer service, especially during peak hours and staff shortages. Traditional printed menus require repeated reprinting whenever prices, dishes, or availability change, making menu management inefficient and costly. Furthermore, the conventional ordering process depends heavily on serving staff, which can lead to communication errors, incorrect orders, and longer customer waiting times.

## Solution

To address these challenges, there is a need for a digital menu and ordering system that simplifies restaurant operations while providing customers with a seamless ordering experience.

The proposed system introduces a QR-based digital menu platform with the following capabilities:
- Time-based menu management: Automatically displays the appropriate breakfast, lunch, or dinner menu based on the time of day when a customer scans the restaurant's QR code.
- Real-time availability management: Allows restaurant administrators to enable or disable individual food items depending on their availability. When an item is disabled, customers immediately see it marked as Unavailable on the digital menu.
- Dynamic menu updates: Enables restaurant staff to modify menu items and prices without having to reprint physical menus.
- Direct customer ordering: Allows customers to browse dishes and place orders directly through their devices, reducing their dependence on serving staff.
- Improved order accuracy: Minimizes communication gaps between customers, servers, and kitchen staff by capturing orders digitally.

**Try the live demo first.** Browse The Olive Table without signing in. Add a dish, open the cart and verify your email to try checkout. Demo receipts expire after 24 hours and never reach a kitchen.

The **customer menu** opens OTP Demo Cafe. Orders placed there reach its live dashboard. To test both sides with your own restaurant, open the **restaurant dashboard**, create an account and select the sample menu during setup. Then choose **Open live menu**.

[Local setup](#setup--installation) · [Walkthrough](#walkthrough) · [Testing](#testing--known-limitations) · [Code0 experience](#ai-development-experience-code0) · [Photography prompts](docs/images.md)

## Screenshots

| Customer menu | Cart and dish controls |
| --- | --- |
| ![Dark menu with search and dietary filters](docs/menu.png) | ![Light menu with inline quantity controls and floating cart](docs/mobile.png) |

![Desktop restaurant dashboard showing availability and analytics with sample data](docs/dashboard.png)


## Features & Functionality

- **QR menus.** Each restaurant has a permanent menu URL. Owners can download its QR code and edit prices, photos, offers and availability. Open menus receive updates through server-sent events locally or by polling every 15 seconds on Vercel.
- **Customer ordering.** Guests can search by name, category or description, filter by diet and availability, and adjust quantities beside each dish. Checkout validates the table number and protects against duplicate submissions. **My orders** shows the current visit at that restaurant.
- **Meal schedules.** Dishes can be available all day or during breakfast (7–11 am), lunch (11 am–4 pm) or dinner (4 pm–midnight) in India. Checkout checks availability and prices again on the server.
- **Kitchen tickets.** The dashboard checks for orders every eight seconds. A new ticket can trigger a two-note chime. Staff can decline a placed order or move it through **Preparing → Ready → Served**. Completed and declined tickets move to History.
- **Accounts and offers.** Six-digit email codes expire after five minutes. Owners and customers have separate sessions using HTTP-only cookies. Registration validates the phone number format. Customers can opt into an offer email, limited to one per café per day.
- **Photos.** Uploaded PNG, JPEG and WebP files are checked for format, size and pixel count, then converted to WebP.
- **Private analytics.** Owners see menu opens, visits by hour and dish detail opens. Adding directly to the cart does not count as opening dish details.

---

## Technologies Used

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 7, `qrcode`, `lucide-react`, `@fontsource-variable/inter`, `@fontsource-variable/fraunces` |
| **Backend** | Node.js (≥ 22.13), Express 5, `sharp`, `libphonenumber-js` |
| **Authentication & email** | Six-digit email OTP delivered with Nodemailer over SMTP; Gmail SMTP is supported |
| **Database** | MongoDB (`mongodb` driver) + `mongodb-memory-server-core` for zero-config local persistence & tests |
| **Testing** | Built-in `node:test` runner, `supertest` |

---

## Application Architecture
<img width="3820" height="6024" alt="image" src="https://github.com/user-attachments/assets/8cb894cd-d735-4aef-8483-65a438f9168c" />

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

- **Node.js** `22.13` or later, which includes **npm**. Download the installer for your operating system from the [official Node.js download page](https://nodejs.org/en/download).

After installation, open a terminal and verify both are available:

```sh
node --version
npm --version
```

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


> **Testing QR codes on phones**: `127.0.0.1` is only reachable from the local machine. On a trusted local network, set `HOST` in `.env` to your machine's LAN IP, restart, and open the owner page via that IP before downloading the QR. For production deployments, set `VITE_PUBLIC_URL` to your HTTPS origin (without a trailing slash) prior to building.

---

## Walkthrough

### Try the live demo

1. Open the [customer menu](https://menulive-alpha.vercel.app/) and browse the sample restaurant. Search for dishes, try the category and diet filters, and add an available dish to your cart.
2. To try checkout, continue with email verification and enter the latest six-digit code sent to your inbox. Check Spam/Junk if it doesn't arrive. Codes expire after five minutes, and requesting a new code invalidates the previous one.
3. Open the [restaurant dashboard](https://menulive-alpha.vercel.app/owner) to explore the owner view. Demo receipts expire after 24 hours.

### Set up your restaurant

1. In the [restaurant dashboard](https://menulive-alpha.vercel.app/owner), choose **Create an account**. Enter your restaurant name, email, and phone number; local numbers default to India, or include an international prefix. Check **Start with the sample Italian menu** if you'd like sample dishes to edit.
2. Enter the latest six-digit email code to finish creating your account. If it doesn't arrive, check Spam/Junk and request another code.
3. Under **Your menu**, add or edit dishes, prices, photos, categories, availability, and meal schedules. Under **Restaurant**, customize your restaurant details and settings.
4. Choose **Open live menu** and keep it open beside the dashboard. Change a dish's price or availability and confirm the menu updates. Download the permanent QR code from the dashboard when your menu is ready.
5. To test an order, add dishes from your live menu, sign in as a customer with an email code, enter a table number, and submit the order. Manage its ticket under **Orders**; customers can follow its status in **My orders**.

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
- Keep the restaurant dashboard open for sound alerts. Browser audio permissions, inactive tabs and device mute settings can delay or silence the chime.
- Verification emails may land in Spam. Check for a message from MenuLive and use the latest code for the correct sign-in screen.
- Views count all opens, including repeat visits; browsing hour analytics and meal windows use fixed Indian Standard Time (`UTC+05:30`).
- Local SSE live updates broadcast within a single Node process (multi-instance deployments would need a shared pub/sub layer; the Vercel deployment uses 15-second polling).
- Each owner account manages one restaurant with up to 200 dishes.
- Online payment processing is outside the scope of this version (payment happens at the restaurant).

---

## AI Development Experience (Code0)

The [Code0 VS Code extension](https://marketplace.visualstudio.com/items?itemName=frigga.code0) reviewed checkout and accessibility and wrote tests for meal schedules and analytics. Codex assisted with implementation, checked the test assertions and ran the integration suite and production build. The table summarizes the checks and outcomes for each activity.

| Activity | How Code0 Helped | Independent Verification & Outcome |
| --- | --- | --- |
| **Customer checkout** | Flagged order-ID retries with altered details and suggested table, price, and access-control tests. | Reproduced a changed-table retry returning `200` in [server/orders.js](server/orders.js). Updated the handler to return `409` for altered tables or cart lines under the same order ID while keeping identical retries idempotent even after a table move. Tests in [server/api.test.js](server/api.test.js) verified server-computed totals (`₹0.29 × 3 = ₹0.87` despite forged client totals), unsafe table rejection, and cross-customer isolation. |
| **Mobile accessibility** | Highlighted missing search focus indicators, unlabeled cart controls, and filter buttons relying solely on visual state. | Audited [client/main.jsx](client/main.jsx), [client/orders.jsx](client/orders.jsx), and CSS; added focus outlines, dish-specific `aria-label` attributes, `aria-pressed` states, and explicit category scrolling, while keeping **Prepare** and **Decline** buttons separated to prevent accidental taps. Verified with a clean Vite build (screen-reader testing remains pending). |
| **Meal availability** | Extended [server/api.test.js](server/api.test.js) to test dish/category filtering, the midnight transition, and disabled breakfast items. | Compared test assertions against [shared/meals.js](shared/meals.js). Verified that missing or empty meal arrays stay all-day, and confirmed that at 7:30 am IST a disabled breakfast dish renders as sold out and checkout rejects it with HTTP `409`. |
| **Restaurant analytics** | Expanded the repeated-event test and added a two-restaurant isolation test using an isolated database. | Checked assertions against [server/api.js](server/api.js). Verified two menu opens and two dish opens record separate counts of `2`, only menu opens increment hourly buckets, malformed dish IDs return `400`, cross-restaurant dish IDs return `404`, and the second restaurant's counters remain untouched. |

[Live demo](https://menulive-alpha.vercel.app/) · [Restaurant dashboard](https://menulive-alpha.vercel.app/owner) ·

SCAN QR

<img width="200" height="200" alt="otp-demo-cafe-96af8464ac-menu-qr" src="https://github.com/user-attachments/assets/9a4ea94c-492a-4d20-b9b8-75a32f8f8bd0" />
