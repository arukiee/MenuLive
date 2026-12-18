# API Overview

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
