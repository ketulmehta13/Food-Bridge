# FoodBridge — Donor module API

Endpoints built by the donor module: donations, photos, pickup OTP, notifications, impact,
and the Socket.io events. All paths are under `/api`. Base URL in development:
`http://localhost:5000/api`.

- [Conventions](#conventions)
- [Donor endpoints `/api/donor`](#donor-endpoints-apidonor)
- [Notifications `/api/notifications`](#notifications-apinotifications)
- [Impact `/api/impact`](#impact-apiimpact)
- [Socket.io events](#socketio-events)
- [Rate limits](#rate-limits)

---

## Conventions

### Authentication
| How | Where |
|---|---|
| Browser | `accessToken` httpOnly cookie, set by `POST /api/auth/login` |
| Scripts / Postman | `Authorization: Bearer <access token>` (dev tokens: `npm run dev:users` or `npm run dev:seed-demo`) |

Every protected request reloads the user from the database: a deleted user gets **401**, a
deactivated user **403**, and a changed verification status applies immediately.

### Required headers
| Header | When | If missing |
|---|---|---|
| `X-Requested-With: XMLHttpRequest` | every POST / PUT / PATCH / DELETE (CSRF guard) | **403** |
| `Content-Type: application/json` | JSON endpoints that receive a body | **415** |
| `Content-Type: multipart/form-data` | photo upload | **415** |

### Response shapes
Success:
```json
{ "success": true, "statusCode": 200, "message": "Donation fetched", "data": { } }
```
Error:
```json
{ "success": false, "statusCode": 400, "message": "Validation failed",
  "errors": [{ "location": "body", "field": "items.0.name", "message": "Too small: expected string to have >=2 characters" }] }
```
In production, 5xx messages are always `"Internal server error"` and no stack trace is returned.

### Validation rules (all endpoints)
- **Strict**: unknown keys in params, query or body → **400** (`Unrecognized key: "status"`).
- Ids are 24-character hex ObjectIds → otherwise **400**.
- Query values are coerced and whitelisted; operator keys such as `status[$ne]=x` → **400**.
- Strings are trimmed and length-capped; arrays and numbers are range-capped.

### Error codes
| Code | Meaning |
|---|---|
| 400 | Invalid input: validation, unknown or forbidden field, malformed id, wrong OTP, broken JSON |
| 401 | Not logged in, invalid or expired token, deleted user |
| 403 | Wrong account type (NGO/admin on donor routes), donor not verified (writes), deactivated, missing CSRF header |
| 404 | Not found **or not yours** (the same answer, so ids cannot be probed) |
| 409 | Illegal state (e.g. edit after claim, cancel after pickup, expired) or changed meanwhile |
| 413 | Body larger than 1 MB, or a photo larger than 5 MB |
| 415 | Wrong `Content-Type` |
| 423 | Pickup OTP locked after 5 wrong attempts (NGO verify) |
| 429 | Rate limited, or OTP regenerate cooldown |
| 500 | Server error / storage not configured |
| 502 | Image storage (Cloudinary) failed |

### Donation status
`AVAILABLE → CLAIMED → PICKED_UP → DISTRIBUTED`; `AVAILABLE → EXPIRED` (automatic);
`AVAILABLE | CLAIMED → CANCELLED` (donor). `CLAIMED → AVAILABLE` (NGO unclaim / no-show).
`EXPIRED`, `CANCELLED` and `DISTRIBUTED` are final.

---

## Donor endpoints `/api/donor`

**Access:** a logged-in, active **DONOR** account (NGO/admin → 403). **Writes** also require
`verificationStatus: VERIFIED` (pending donor → 403). Every donation query is filtered by the
caller (`{ donor: me }`): another donor's donation always returns **404**.

### `GET /donor/summary`
Dashboard counts and active donations.

Query: none. Response `200`:
```json
{ "countsByStatus": { "AVAILABLE": 2, "CLAIMED": 1, "PICKED_UP": 0, "DISTRIBUTED": 6, "EXPIRED": 1, "CANCELLED": 2 },
  "activeDonations": [ { "_id": "…", "items": [{ "name": "Veg biryani", "quantity": 6, "unit": "KG" }],
    "totalServings": 40, "estimatedWeightKg": 9, "foodType": "VEG", "category": "COOKED",
    "bestBefore": "…", "pickupWindow": { "start": "…", "end": "…" }, "status": "AVAILABLE",
    "address": { "city": "Ahmedabad" }, "coverPhoto": { "_id": "…", "url": "https://…" }, "createdAt": "…" } ] }
```
`activeDonations`: AVAILABLE / CLAIMED only, soonest best-before first, max 5.

### `POST /donor/donations`
Post food. Verified donors only. Rate limit: 20 / hour / donor. **201**.

Body (strict; every nested object strict):
| Field | Rules |
|---|---|
| `items` | 1–20 × `{ name: 2–80 chars, quantity: >0 ≤10000, unit: KG\|G\|LITRE\|ML\|PIECES\|PACKETS\|PLATES\|BOXES }` |
| `totalServings` | integer 1–5000 |
| `estimatedWeightKg` | >0, ≤2000 |
| `foodType` | `VEG` \| `NON_VEG` \| `VEGAN` |
| `category` | `COOKED` \| `RAW` \| `PACKAGED` \| `BAKERY` \| `FRUITS_VEGETABLES` \| `DAIRY` \| `BEVERAGES` \| `OTHER` |
| `preparedAt`, `bestBefore`, `pickupWindow.start`, `pickupWindow.end` | ISO 8601 **with timezone** (`Z` or `+05:30`) |
| `location` | `{ lat: -90..90, lng: -180..180 }` (stored as GeoJSON `[lng, lat]`) |
| `address` | `{ line1: 5–200, city: 2–60, state: 2–60, pincode: 6 digits }` |
| `contactPhone` | optional, `+?[0-9]{10,15}`; defaults to the donor's phone |
| `safetyChecklist` | `{ preparedHygienically, storedAtSafeTemperature, packedAndCovered, notSpoiled }`, each must be `true` |
| `allergenInfo` / `notes` | optional, ≤300 / ≤500 chars |

Time rules (server clock): `preparedAt ≤ now + 2 min`; `bestBefore > now + 30 min`;
`bestBefore ≤ preparedAt + 48 h`; `pickupWindow.start < end`; `end ≤ bestBefore`; `end > now`.
Violations → **400** with one `errors[]` entry per broken rule (field `preparedAt`,
`bestBefore`, `pickupWindow.start` or `pickupWindow.end`).

Never accepted (→ 400): `status`, `donor`, `claimedBy`, `photos`, `pickupOtpHash`,
`otpAttempts`, `impactRecordedAt`, `_id`, `createdAt`, …

Example:
```http
POST /api/donor/donations
Authorization: Bearer <donor token>
X-Requested-With: XMLHttpRequest
Content-Type: application/json

{ "items": [{ "name": "Veg biryani", "quantity": 5, "unit": "KG" }], "totalServings": 30,
  "estimatedWeightKg": 7.5, "foodType": "VEG", "category": "COOKED",
  "preparedAt": "2026-11-30T05:00:00Z", "bestBefore": "2026-11-30T11:00:00Z",
  "pickupWindow": { "start": "2026-11-30T06:30:00Z", "end": "2026-11-30T09:00:00Z" },
  "location": { "lat": 23.0225, "lng": 72.5714 },
  "address": { "line1": "12 CG Road, Navrangpura", "city": "Ahmedabad", "state": "Gujarat", "pincode": "380009" },
  "safetyChecklist": { "preparedHygienically": true, "storedAtSafeTemperature": true, "packedAndCovered": true, "notSpoiled": true } }
```
`201` → `data` = the donation (`status: "AVAILABLE"`, `donor` = you, no OTP fields).
Side effect: nearby verified NGOs get `donation:new` + a notification.

### `GET /donor/donations`
My donations (summary fields). Query (strict): `page` (≥1, default 1), `limit` (1–50, default 10),
`status` (one status), `sort` (`createdAt`, `-createdAt` (default), `bestBefore`, `-bestBefore`).
`200` → `{ items: [ …summary… ], pagination: { page, limit, total, totalPages } }`.

### `GET /donor/donations/:id`
One of my donations. `200` →
```json
{ "donation": { "…all fields…": "", "photos": [{ "_id": "…", "url": "…" }],
    "claimedBy": { "name": "Anil Desai", "phone": "9825100001", "orgName": "Akshaya Seva Trust" } },
  "history": [{ "action": "CLAIMED", "at": "…" }, { "action": "PICKED_UP", "at": "…" }],
  "pickupOtp": { "generated": true, "generatedAt": "…", "attemptsUsed": 1, "attemptsLeft": 4, "locked": false } }
```
`claimedBy` is shown only while CLAIMED / PICKED_UP / DISTRIBUTED (else `null`), and only
`name`, `phone`, `orgName`. `history` never contains NGO ids. `pickupOtp` is `null` unless CLAIMED.
Never returned: `pickupOtpHash`, `otpAttempts`, photo `publicId`.

### `PATCH /donor/donations/:id`
Edit. Only while AVAILABLE and before best-before. Rate limit: write limiter. `200` → same shape as detail.
Body: any subset of the create fields **except** `safetyChecklist` (strict, at least one field).
Nested objects are replaced whole (`pickupWindow` needs `start` and `end`; `address` all four
fields; `location` both; `items` replaces the list). `"notes": ""` / `"allergenInfo": ""` clears.
Time rules are re-checked on the **merged** times.

| Error | When |
|---|---|
| 400 | invalid / forbidden field, empty body, merged times break a rule |
| 404 | not found / not yours |
| 409 | not AVAILABLE, expired, or changed by a claim/edit between read and write (`"Donation changed, reload and retry"`) |

### `PATCH /donor/donations/:id/cancel`
Body `{ "reason"?: 5–300 chars }`. Runs in a transaction. `200` → detail shape.

| Current status | Without reason | With reason |
|---|---|---|
| AVAILABLE | 200 | 200 |
| CLAIMED | **400** "Reason is required to cancel a claimed donation" | 200 — NGO notified, `CANCELLED_BY_DONOR` logged, OTP cleared |
| PICKED_UP / DISTRIBUTED / EXPIRED / CANCELLED | 409 | 409 |

### `POST /donor/donations/:id/photos`
`multipart/form-data`, field **`photos`**, 1–3 files, JPEG/PNG/WEBP (checked by file signature,
not name or mimetype), ≤5 MB each, max 3 per donation in total. No other form fields.
Only while AVAILABLE and before best-before. Rate limit: 30 / hour / donor. `201` →
`{ "photos": [{ "_id": "…", "url": "https://res.cloudinary.com/…" }] }`.

| Error | When |
|---|---|
| 400 | no file, wrong field name, text field, more than 3 files, not a real JPEG/PNG/WEBP, total would exceed 3 |
| 404 | not found / not yours (checked **before** any file is read) |
| 409 | not AVAILABLE or expired |
| 413 | a file larger than 5 MB |
| 415 | not multipart (e.g. JSON with a URL) |
| 502 | Cloudinary failed (already-uploaded files are deleted) |
| 500 | Cloudinary not configured |

### `DELETE /donor/donations/:id/photos/:photoId`
No body (a body → 400). Only while AVAILABLE. `200` → `{ "photos": [...] }`. 404 for an unknown
photo or someone else's donation; 409 if not AVAILABLE.

### `POST /donor/donations/:id/otp`
Generate the 6-digit pickup OTP. Only while CLAIMED. Body: none or `{}`. Rate limit: 10 / 15 min / donor.
`200` → `{ "otp": "271882", "generatedAt": "…", "maxAttempts": 5 }` with `Cache-Control: no-store`.
The OTP is returned **once**; the database keeps only its SHA-256 hash. Regenerating replaces it
(the old OTP stops working) and resets attempts.

| Error | When |
|---|---|
| 404 | not found / not yours |
| 409 | not CLAIMED ("OTP can only be generated after an NGO claims the donation") |
| 429 | within 30 s of the last OTP: `"Please wait N seconds…"`, `errors[0].field = "retryAfterSeconds"` |

---

## Notifications `/api/notifications`

**Access:** any logged-in, active user (donor, NGO, admin). Always filtered to the caller.
Notifications are deleted automatically after 30 days.

| Endpoint | Request | Response `data` |
|---|---|---|
| `GET /notifications` | query: `page`, `limit` (1–50), `unreadOnly` (`true`/`false`) | `{ items: [{ _id, type, title, message, data: { donationId }, isRead, createdAt }], pagination }` |
| `GET /notifications/unread-count` | — | `{ count }` |
| `PATCH /notifications/:id/read` | body `{}` or none | `{ notification }` — 404 if not yours |
| `PATCH /notifications/read-all` | body `{}` or none | `{ updated }` |

Types: `DONATION_NEW`, `DONATION_CLAIMED`, `DONATION_CANCELLED`, `DONATION_PICKED_UP`,
`DONATION_EXPIRED`, `DONATION_DISTRIBUTED`, `VERIFICATION_UPDATED`, `GENERAL`.

---

## Impact `/api/impact`

Meals = servings, kg = declared weight, CO₂ avoided = kg × **2.5** (configurable estimate,
`IMPACT_FACTORS.CO2_KG_PER_KG_FOOD`). Counted once per DISTRIBUTED donation, by month in India time.

### `GET /impact/global` — public
No login. Query: none. `Cache-Control: public, max-age=60`. Rate limit: 60 / min / IP.
```json
{ "allTime": { "mealsSaved": 804, "kgSaved": 178.5, "co2AvoidedKg": 446.25, "donationsCount": 21 },
  "thisMonth": { "mealsSaved": 55, "kgSaved": 11.5, "co2AvoidedKg": 28.75, "donationsCount": 2 },
  "citiesServed": 1 }
```

### `GET /impact/leaderboard` — public
Query (strict): `type` (`DONOR` | `NGO`, **required**), `month` (`YYYY-MM`, 2025-01 … current
month, default current), `limit` (1–20, default 10). Rate limit shared with `/global`.
```json
{ "month": "2026-11", "type": "DONOR",
  "items": [{ "rank": 1, "displayName": "Spice Garden Restaurant", "category": "RESTAURANT", "city": null, "mealsSaved": 210, "kgSaved": 46.5 }] }
```
Never contains ids, emails or phones. Household donors (or no business name) appear as
`"Anonymous household"`; donors show no city; NGOs show `orgName` and city; inactive users are excluded.

### `GET /impact/me`
Logged-in donor or NGO. Query: none.
`200` → `{ allTime, thisMonth, last6Months: [{ month: "2026-06", mealsSaved, kgSaved, co2AvoidedKg, donationsCount }, … 6 entries ] }`.

---

## Socket.io events

Connect to the API origin with **path `/api/socket.io`** (it goes through the same `/api`
proxy as the REST API). Authentication: the `accessToken` cookie (`withCredentials: true`) or
`auth: { token }`. Invalid / missing token, unknown or inactive user → connection rejected
(`connect_error: Unauthorized`). Each user is only in their private room; clients cannot join
rooms or emit anything. The socket is disconnected when the token expires.

| Event | Sent to | Payload |
|---|---|---|
| `notification:new` | the notified user | `{ _id, type, title, message, data, isRead, createdAt }` |
| `donation:new` | verified, active NGOs within their own service radius | `{ id, items, totalServings, foodType, category, bestBefore, pickupWindow, city, distanceKm (≈0.5 km), photoUrl }` — never phone, street, pincode or coordinates |
| `donation:removed` | nearby NGOs (claimed elsewhere, cancelled, expired) | `{ id }` |
| `donation:claimed` | the donor | `{ id, status }` |
| `donation:cancelled` | the claiming NGO | `{ id, reason }` |
| `donation:pickedUp` | the donor | `{ id, pickedUpAt }` |
| `donation:expired` | the donor | `{ id, expiredAt }` |

---

## Rate limits

| Limiter | Applies to | Limit | Keyed by |
|---|---|---|---|
| createDonation | `POST /donor/donations` | 20 / hour | user |
| photoUpload | `POST /donor/donations/:id/photos` | 30 / hour | user |
| otp | `POST /donor/donations/:id/otp` | 10 / 15 min (+ 30 s cooldown) | user |
| write | edit, cancel, photo delete, notification updates | 120 / 15 min | user |
| publicImpact | `GET /impact/global`, `/impact/leaderboard` | 60 / min | IP |
| api (global) | everything under `/api` | 300 / 15 min | IP |

429 body: `{ "success": false, "statusCode": 429, "message": "Too many requests, please try again later" }`.
