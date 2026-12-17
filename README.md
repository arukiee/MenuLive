# MenuLive

An Olive & Cream digital menu built with MongoDB, Express, React and Node.js. Each restaurant gets its own permanent menu path and downloadable QR code. Owners can update dishes, offers, prices and availability while guests browse on their phones. No guest account is required.

![The Olive Table sample menu](docs/menu.png)

[Owner dashboard](docs/dashboard.png) · [Mobile menu](docs/mobile.png) · [Food photography and prompts](docs/images.md)

## Local setup

Use Node 22.13 or later and npm. From the directory with package.json, run

```sh
npm ci
npm start
```

Open the [sample menu](http://127.0.0.1:3100/) or [restaurant workspace](http://127.0.0.1:3100/owner). Keep the terminal open. Press Ctrl+C to stop. Restart with npm start after changes to rebuild the frontend.

The default local setup runs a real MongoDB server with persistent storage under `.local/data`. A fresh install needs internet to download the MongoDB binary on first use (about 600 MB on Windows). To use a separate MongoDB instance, copy `.env.example` to `.env` and set `MONGODB_URI`. The database name is `menulive`. Keep the whole .local directory and your .env private.

## Demo

1. In **Restaurant owners**, select **Create an account**, use email and a password of at least eight characters and optionally select **Start with the sample Italian menu**. The public demo at the root is read-only. Each owner gets a separate editable menu.
2. In **Overview** select **Open live menu**. Keep this customer tab open alongside the owner workspace.
3. Under **Your menu**, edit a price and mark the dish sold out. Watch the customer tab update without refreshing. Add a dish with a photo or test the category and vegetarian filters.
4. Under **Restaurant**, update the cover, logo, tagline, location or offer. Categories are separated by commas. Move dishes out of a category before removing it.
5. Download the QR image. The path stays the same when the name or dishes change. Reload Overview to see aggregate visits and dish opens.

## QR codes on phones

The default address 127.0.0.1 works only on the computer running the server. For an in-person demo, use a trusted network. Set HOST to the computer's private network address in .env and restart. Visit the owner page using that same address and port from your computer. The phone must be able to reach that address. For durable printed codes use a stable HTTPS deployment and set VITE_PUBLIC_URL to its origin without a trailing slash before the build. A change of host or port requires a new code.

Use email for the local walkthrough. The optional phone flow uses a **development code visible in the browser** without Twilio settings. It does not verify phone ownership. For SMS, leave MONGODB_URI blank when running locally. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SERVICE_SID in .env and restart with `npm start`. Partial Twilio settings disable phone sign-in. Never expose the demo mode to untrusted users. For an external deployment set NODE_ENV=production, configure real Twilio Verify credentials for SMS, use a managed database and configure HTTPS and proxy handling.

## Architecture

- React renders the menu, dish details, account forms and dashboard. Vite builds the client for Express to serve. The QR is generated locally from the published URL.
- Express authenticates owners with salted scrypt password hashes and expiring HTTP-only session cookies. A session selects the restaurant for writes. Public readers only receive menu fields.
- MongoDB stores restaurants, menus, sessions, image bytes and counters. Sharp validates and re-encodes PNG, JPEG and WebP uploads, limited to 2 MiB and 16 megapixels.
- Server-sent events notify open pages for the matching restaurant. Browsers refetch on changes and reconnections. A revision check prevents simultaneous writes based on the same in-flight revision from overwriting one another.

| API | Purpose |
| --- | --- |
| POST /api/register, /api/login, /api/logout | Email accounts and session management |
| POST /api/phone/send, /api/phone/verify | Request and verify a six-digit code for registration or login |
| GET or PATCH /api/owner | Private restaurant profile and settings |
| POST /api/dishes, PATCH or DELETE /api/dishes/:id | Owner-only dish operations |
| GET /api/menus/:slug | Public menu |
| GET /api/menus/:slug/events | Live change notifications |
| POST /api/menus/:slug/views | Menu and dish view counts |
| GET /api/images/:id | Public menu photos |

## Verification and limitations

Run `npm test` for seven integration tests against a temporary MongoDB database. They cover password login and logout, local OTP registration and login, account isolation, dish changes, stable menu URLs, category constraints, invalid uploads and private analytics. The Twilio test simulates provider responses and sends no SMS. Follow the demo above to check live updates in two browser windows.

Views count opens, including repeats. Peak browsing hours use Indian Standard Time. Events are distributed in one Node process. Multiple servers would need a shared message system. Each owner manages one restaurant with up to 200 dishes. Ordering, payments and scheduled menus are outside the current version.

## AI development experience

Codex assisted with implementation and testing and operated the [Code0 extension](https://marketplace.visualstudio.com/items?itemName=frigga.code0) in VS Code for a three-part review. Code0 suggested regression cases. The results below come from running [the integration suite](server/api.test.js) against Express and MongoDB. The sample photography uses generated images.

| Review | Code0 suggestion | Independent check and outcome |
| --- | --- | --- |
| Phone authentication | Check both replay and the five-minute expiry. | Extended the replay test by advancing the server clock 301 seconds for a fresh code. Reused and expired codes returned 401. The expired code created no session. |
| Restaurant privacy | Attempt a write with another owner's dish ID and compare public and private responses. | Ran the two-owner and analytics tests. Cross-account edits and deletes returned 404 and the dish stayed available. The public menu omitted account fields and counters. The owner saw one visit and one dish open. |
| Photo uploads | Test mismatched image formats and excessive pixel counts separately. | Added a JPEG labeled as PNG and a 4097 × 4097 PNG below the byte limit. Both returned 400. A valid PNG was accepted and served as WebP. |
