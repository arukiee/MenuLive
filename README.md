# MenuLive

An Olive & Cream digital menu built with MongoDB, Express, React and Node.js. Each restaurant gets its own permanent menu path and downloadable QR code. Owners can update dishes, offers, prices and availability while guests browse on their phones. Anyone can browse. Customers sign in by email code to place dine-in orders and track progress.

[Live demo](https://menulive-alpha.vercel.app/) · [Restaurant sign-in](https://menulive-alpha.vercel.app/owner)

![The Olive Table sample menu](docs/menu.png)

[Owner dashboard with sample data](docs/dashboard.png) · [Mobile menu](docs/mobile.png) · [Food photography and prompts](docs/images.md)

## Local setup

Use Node 22.13 or later and npm. From the directory with package.json, run

```sh
npm ci
npm start
```

Open the [sample menu](http://127.0.0.1:3100/) or [restaurant workspace](http://127.0.0.1:3100/owner). Keep the terminal open. Press Ctrl+C to stop. Restart with npm start after changes to rebuild the frontend.

The default local setup runs a real MongoDB server with persistent storage under `.local/data`. A fresh install needs internet to download the MongoDB binary on first use (about 600 MB on Windows). To use a separate MongoDB instance, copy `.env.example` to `.env` and set `MONGODB_URI`. The database name is `menulive`. Keep the whole .local directory and your .env private.

## Email verification

Copy .env.example to .env if you do not already have one. Set SMTP_USER to the sending Gmail address and SMTP_PASS to a [Google app password](https://myaccount.google.com/apppasswords) with spaces removed. Keep these settings private and restart the server. For another SMTP provider, adjust SMTP_HOST and SMTP_PORT.

For a local walkthrough without email, leave both sender credentials blank and set OTP_CONSOLE=true on 127.0.0.1 with a temporary database. Read the code in the server terminal. Never enable this option with real accounts. Production requires SMTP.

Registration validates the phone number against national numbering rules. Local numbers default to India. Use an international prefix elsewhere. Only email ownership is verified. Codes expire after five minutes or five attempts. Resending replaces the previous code. MongoDB stores expiring code hashes and send limits across function instances.

## Demo

1. In **Restaurant owners**, select **Create an account**, enter a restaurant name, email and valid phone number and optionally select **Start with the sample Italian menu**. Select **Email me a code** and enter the six digits. The public demo at the root is read-only. Each owner gets a separate editable menu.
2. In **Overview** select **Open live menu**. Keep this customer tab open alongside the owner workspace.
3. Under **Your menu**, edit a price and mark the dish sold out. Watch the customer tab update without refreshing. Add a dish with a photo or test the category and vegetarian filters.
4. Under **Restaurant**, update the cover, logo, tagline, location or offer. Categories are separated by commas. Move dishes out of a category before removing it.
5. Download the QR image. The path stays the same when the name or dishes change. Reload Overview to see aggregate visits and dish opens.

## Meal schedules

In Your menu, edit a dish and choose All day or one or more serving periods. Breakfast runs from 7 am to 11 am, lunch from 11 am to 4 pm and dinner from 4 pm to midnight (India time). Only all-day dishes appear overnight. Existing items default to All day. The server checks the schedule again at checkout. Sold-out items cannot be ordered during any period.

## Optional offers

When a restaurant has an active offer, customers can request a separate one-time email during login. The option starts unchecked. The server verifies the code before sending and limits promotional email to one per café and email address per India calendar day. No ongoing subscription is created.

## Customer checkout

Open **View menu** from the owner dashboard for a restaurant with available dishes. The root sample menu keeps demo receipts for 24 hours without sending tickets to a kitchen. My orders shows only orders placed during the current login at the current restaurant. Signing out clears the customer view. Restaurant tickets remain available. On the restaurant menu, select **Add to cart**, change quantities, then **Sign in to order**. Customer login uses an email code and a separate session from the owner. Enter a table number and select **Place order**. Payment happens at the restaurant.

On the dashboard, open **Orders**. Start preparing or decline a new ticket, then mark it ready and served. The customer can follow progress under **My orders**. Both lists refresh every eight seconds while open. Carts stay in the current browser tab by restaurant. The server checks availability and prices and computes the total before saving each ticket.

## QR codes on phones

The default address 127.0.0.1 works only on the computer running the server. For an in-person demo, use a trusted network. Set HOST to the computer's private network address in .env and restart. Visit the owner page using that same address and port from your computer. The phone must be able to reach that address. For durable printed codes use a stable HTTPS deployment and set VITE_PUBLIC_URL to its origin without a trailing slash before the build. A change of host or port requires a new code.

## Architecture

- React renders the menu, dish details, account forms and dashboard. Vite builds the client for Express to serve. The QR is generated locally from the published URL.
- Express authenticates owners with email codes and expiring HTTP-only session cookies. A session selects the restaurant for writes. Public readers only receive menu fields.
- MongoDB stores restaurants, menus, sessions, image bytes and counters. Sharp validates and re-encodes PNG, JPEG and WebP uploads, limited to 2 MiB and 16 megapixels.
- Server-sent events notify open pages for the matching restaurant. Browsers refetch on changes and reconnections. A revision check prevents simultaneous writes based on the same in-flight revision from overwriting one another.

| API | Purpose |
| --- | --- |
| POST /api/logout | End the current session |
| POST /api/email/send, /api/email/verify | Request and verify a six-digit code for registration or login |
| GET /api/customer/me, POST /api/customer/logout | Customer session |
| GET or POST /api/customer/orders/:slug | Recent orders and checkout |
| GET /api/owner/orders, PATCH /api/owner/orders/:id | Restaurant tickets and status changes |
| GET or PATCH /api/owner | Private restaurant profile and settings |
| POST /api/dishes, PATCH or DELETE /api/dishes/:id | Owner-only dish operations |
| GET /api/menus/:slug | Public menu |
| GET /api/menus/:slug/events | Live change notifications |
| POST /api/menus/:slug/views | Menu and dish view counts |
| GET /api/images/:id | Public menu photos |

## Verification and limitations

Run `npm test` for 13 tests against a temporary MongoDB database. They cover logout, email OTP registration and login, account isolation, dish changes, stable menu URLs, category constraints, invalid uploads, meal availability, private analytics, checkout and order status changes. A simulated inbox captures codes without sending email. Follow the demo above to check live updates in two browser windows.

Views count opens, including repeats. Peak browsing hours use Indian Standard Time. The local server distributes events in one Node process. The Vercel build polls the menu every 15 seconds. Multiple servers would need a shared message system. Each owner manages one restaurant with up to 200 dishes. Meal schedules use fixed India time windows. Online payments are outside the current version.

## AI development experience

The [Code0 extension](https://marketplace.visualstudio.com/items?itemName=frigga.code0) in VS Code reviewed checkout and accessibility and wrote regression tests for meal availability and analytics. Codex implemented the checkout and interface changes, reviewed the test assertions and reran the suite. All 13 tests passed. The sample photography uses generated images.

| Activity | Code0 contribution | Independent check and outcome |
| --- | --- | --- |
| Customer checkout | In a follow-up review, Code0 flagged retries with changed order details and suggested table, price and access tests. | Codex reproduced a changed-table retry returning 200. The API now returns 409 for changed tables or cart lines under the same ID. An identical retry still returns the current receipt after a table move. Integration tests confirmed one saved order, ₹0.29 × 3 = ₹0.87 despite a forged total, rejection of unsafe table numbers, and refusal of another customer's table change. |
| Mobile accessibility | Code0 identified missing search focus indicators, unnamed cart controls and filters that conveyed selection visually. | Codex checked the React components and CSS, added focus outlines, dish-specific labels, selection states and explicit category scrolling, then built the client successfully. Prepare and Decline stayed apart to reduce accidental taps. Screen-reader testing is still pending. |
| Meal availability | Code0 extended [the tests](server/api.test.js) to check dish and category filtering, the midnight countdown and a disabled breakfast dish. | Codex compared the assertions with [the IST schedule](shared/meals.js). Both missing and empty meal lists kept dishes available all day. At 7:30 am IST the disabled dish appeared as unavailable and checkout returned HTTP 409. |
| Restaurant analytics | Code0 extended the repeated-event test and added a two-restaurant test using an isolated database. | Codex checked the assertions against [the view handler](server/api.js). Two menu visits and two dish opens produced separate counts of two. Only menu visits contributed to hourly totals. Malformed dish IDs returned 400 and a different restaurant's dish ID returned 404. The second restaurant's counters stayed unchanged. |
