# Donor module — integration guide for the NGO side

For Ketul. Everything the NGO features (claim, unclaim, no-show, verify pickup, distribute,
feed, certificates, admin verification) need from the donor module, in one place.
API details: [API.md](./API.md).

---

## 1. The Donation model (`models/Donation.js`)

| Field | Written by | Notes |
|---|---|---|
| `donor` | donor | owner, never changes |
| `items[]`, `totalServings`, `estimatedWeightKg`, `foodType`, `category` | donor | |
| `preparedAt`, `bestBefore`, `pickupWindow { start, end }` | donor | |
| `location` (GeoJSON `[lng, lat]`), `address`, `contactPhone` | donor | **private until claimed** (see §9) |
| `photos[] { _id, url, publicId }` | donor | `publicId` is server-side only |
| `safetyChecklist`, `allergenInfo`, `notes` | donor | |
| `status` | **only via `transitionDonation`** | |
| `claimedBy`, `claimedAt` | NGO claim / unclaim | |
| `pickupOtpHash` (select: false), `otpGeneratedAt`, `otpAttempts` | OTP service only | never return or log |
| `pickedUpAt`, `distributedAt`, `distributionPhoto { url, publicId }` | NGO | |
| `cancelReason`, `cancelledAt`, `expiredAt` | donor / expiry job | |
| `impactRecordedAt` | `recordImpact` | counted-once marker |

`ClaimHistory`: `{ donation, ngo, actor, action, reason, at }`, actions `CLAIMED`, `UNCLAIMED`,
`NO_SHOW`, `PICKED_UP`, `DISTRIBUTED`, `CANCELLED_BY_DONOR`.

## 2. Status changes: `transitionDonation` + `logClaimAction`

`services/donationStatus.service.js` is the only place that changes `status`. Each call is ONE
atomic update whose filter contains the expected current status, so two parallel requests can
never both win. Never `findById` + `save` a status.

```js
import { transitionDonation, logClaimAction } from '../services/donationStatus.service.js';

const donation = await transitionDonation({
  donationId,
  from: [DONATION_STATUS.AVAILABLE],      // allowed current statuses
  to: DONATION_STATUS.CLAIMED,
  extraFilter: { /* ownership / visibility only: a mismatch is reported as 404 */ },
  set: { /* extra fields */ },
  unset: ['field'],                        // optional, never _id/status
  returnDocument: 'after',                 // or 'before' to read the previous state
  session,                                 // optional transaction
});
await logClaimAction({ donation: donation._id, ngo: ngoId, actor: ngoId, action: CLAIM_ACTIONS.CLAIMED, reason, session });
```
Errors: 404 (not found / filter mismatch), 409 (wrong state, message includes the current status).

## 3. Claim (already built — keep these rules)

Your `ngoClaims.service.js` already does this correctly:
- `from: [AVAILABLE]`, `extraFilter: { bestBefore: { $gt: now }, 'pickupWindow.end': { $gt: now } }`
  — **keep the time filter**: the expiry job only runs every 5 minutes.
- `set: { claimedBy: ngoId, claimedAt: now, otpAttempts: 0 }`, then `logClaimAction(CLAIMED)`.

✅ Done: after the claim commits your code calls `donationEvents.claimed(donation)`, which notifies
the donor (in-app, live, email) and sends `donation:removed` to the other nearby NGOs.

Pending (yours asked me — `TODO(Jay)` in `ngoClaims.service.js`): a `donationEvents.released()`
event for unclaim / no-show (tell the donor, re-announce `donation:new` to nearby NGOs).

## 4. Unclaim and no-show

Both must clear the claimer **and the OTP** so an old OTP can never carry over:
```js
await transitionDonation({
  donationId, from: [DONATION_STATUS.CLAIMED], to: DONATION_STATUS.AVAILABLE,
  extraFilter: { claimedBy: ngoId },
  set: { otpAttempts: 0 },
  unset: ['claimedBy', 'claimedAt', 'pickupOtpHash', 'otpGeneratedAt'],
});
await logClaimAction({ donation: donationId, ngo: ngoId, actor: ngoId /* or omit for the job */, action: CLAIM_ACTIONS.UNCLAIMED /* or NO_SHOW */, reason });
```
Your unclaim already does this. For **no-show** (pickup window ended while CLAIMED), register a job:
```js
// jobs/index.js
import { registerJob } from './scheduler.js';
registerJob({ name: 'detectNoShows', schedule: '*/5 * * * *', task: () => runDetectNoShows() });
```
The scheduler already provides the overlap guard, error catching, logging and the
`ENABLE_JOBS=false` switch — no try/catch or lock needed in your task; return a small summary
object (it is logged). If the donation is past best-before after a no-show, the expiry job turns
it into EXPIRED on its next run.

## 5. Verify pickup (OTP)

All OTP rules are in `services/pickupOtp.service.js`. Your route only validates and calls it:
```js
import { idParam, pickupOtpSchema } from '../validators/common.validators.js';
import { verifyPickupOtp } from '../services/pickupOtp.service.js';

router.post('/donations/:id/verify-pickup',
  requireVerified, yourOtpLimiter /* keyed by user id */,
  requireJson,
  validate({ params: idParam, body: z.strictObject({ otp: pickupOtpSchema }) }),
  asyncHandler(async (req, res) => {
    const donation = await verifyPickupOtp({ donationId: req.params.id, ngoId: req.user.id, otp: req.body.otp });
    ApiResponse.send(res, 200, donation, 'Pickup confirmed');
  }));
```
Results: 200 (PICKED_UP, donor notified), 400 `errors[0].attemptsLeft`, 404 (not your claim —
attempt not counted), 409 (no OTP yet / not CLAIMED / changed meanwhile), 423 (5 wrong
attempts — donor must generate a new OTP). Never log the OTP or its hash.

## 6. Distribute

Do exactly what `scripts/devDistribute.js` does — one transaction, then the event:
```js
let donation;
await mongoose.connection.transaction(async (session) => {
  donation = await transitionDonation({
    donationId, from: [DONATION_STATUS.PICKED_UP], to: DONATION_STATUS.DISTRIBUTED,
    extraFilter: { claimedBy: ngoId },
    set: { distributedAt: new Date(), ...(photo && { distributionPhoto: photo }) },
    session,
  });
  await logClaimAction({ donation: donation._id, ngo: ngoId, actor: ngoId, action: CLAIM_ACTIONS.DISTRIBUTED, session });
  await recordImpact(donation, { session }); // services/impact.service.js — counts exactly once
});
await donationEvents.distributed(donation); // after commit: impact safety net + donor thanked
```
Status after merging your distribute (`ngoDistribution.service.js`): it runs the transaction and
`donationEvents.distributed()`, but **not `recordImpact` inside the transaction**. To keep impact
correct now, `donationEvents.distributed()` calls `recordImpact()` itself (idempotent: it counts a
donation once, so it is a no-op when your transaction already did). Recommended: add
`await recordImpact(distributed, { session })` inside your transaction so the status change and the
counters commit together.

Optional distribution photo: upload **before** the transaction with `uploadImage` (§7) and delete
it with `deleteFile` if the transaction fails. Your NGO dashboard can call `GET /api/impact/me`.

## 7. Uploads: certificates and distribution photos

`middlewares/upload.middleware.js` — multipart in memory, real file type by signature (magic
bytes), size/count limits, multer errors mapped to 400/413/415.
```js
import { createUploadMiddleware } from '../middlewares/upload.middleware.js';
export const certificateUpload = createUploadMiddleware({
  field: 'certificate', maxFiles: 1, maxFileSizeBytes: 10 * 1024 * 1024,
  allowedTypes: ['pdf', 'jpeg', 'png'],   // 'pdf' signature is ready, enable it here
});
// req.files[0].buffer, req.files[0].detectedType
```
`services/storage.service.js` is the only file that talks to Cloudinary:
- `uploadImage(buffer, { folder })` → `{ url, publicId }` (images only: jpg/png/webp, max
  1600 px, EXIF/GPS stripped). For PDFs add an `uploadDocument` next to it
  (`resource_type: 'raw'`), don't loosen `uploadImage`.
- `deleteFile(publicId)`.
- Add a folder helper like `donationPhotosFolder`, e.g. `foodbridge/<env>/ngo/<userId>/certificates`.
- Store `{ url, publicId }`; send clients only `url` (`toPublicPhoto` in `Donation.js`). Please hide
  `distributionPhoto.publicId` the same way.
- **Never accept a file URL or publicId from the client.**
- Tests: `setStorageProvider(fake)` / `tests/helpers/fakeStorage.js`.

## 8. Notifications and live events

```js
import { notify } from '../services/notification.service.js';
await notify(ngoId, { type: NOTIFICATION_TYPES.VERIFICATION_UPDATED, title: 'You are verified', message: '…' }, { email: true });
```
Saves the notification, pushes `notification:new` live, emails best-effort; never throws.
`/api/notifications` already works for NGO accounts.

NGO feed (frontend): connect to path `/api/socket.io` with `withCredentials: true`, then listen to
`donation:new` (add card, has `distanceKm`), `donation:removed` (remove card by `id`),
`donation:cancelled` (your claim was cancelled, with `reason`), and refresh on `notification:new`.
Clients only listen; there are no client events.

## 9. Privacy rules for donor data

Before a donation is claimed by you, an NGO may see only: items, servings, weight, food type,
category, best-before, pickup window, **city**, approximate distance, allergen info, first photo.
Never before claim: `contactPhone`, `address.line1`, `address.pincode`, exact `location`, `notes`,
donor id / name / email / phone. Build every response from an allow-list (`.select()` / your view
builder) — `.lean()` skips the model's `toJSON` cleanup. Never put donor contact data in socket
payloads or notifications.

## 10. Recommendations for your files (from the security audit)

| # | Severity | File | Recommendation |
|---|---|---|---|
| K1 | **High** | `config/env.js`, `error.middleware.js`, `utils/tokens.js` | `NODE_ENV` defaults to `development`: if production misses `NODE_ENV=production`, errors include stack traces, cookies are not `Secure` and `trust proxy` is off. Include `stack` only when `NODE_ENV === 'development'`, and refuse to start without an explicit `NODE_ENV` in deployed environments. Set `NODE_ENV=production` on Render. |
| K2 | Medium | `config/env.js` | Fail fast at boot if `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` are missing or shorter than 32 characters, or `MONGO_URI` is missing. |
| K3 | Medium | `routes/auth.routes.js` | `POST /auth/refresh` and `/logout` have no CSRF guard and no rate limit (cookies are `SameSite=None` in production). Add `csrfGuard` + `authLimiter` to every `/api/auth` POST. |
| K4 | Medium | register flow / `error.middleware.js` | "Duplicate value for email" reveals registered emails. Return a neutral response for an existing email. |
| K5 | Medium | Render env | Behind Vercel → Render, set `TRUST_PROXY=2`; otherwise every user shares Vercel's IP in the rate limiters. |
| K6 | Medium | `services/ngoDistribution.service.js` | Call `recordImpact(distributed, { session })` inside the distribute transaction (§6). Covered meanwhile by `donationEvents.distributed()`. (`claimed()` after claim: ✅ done.) |
| K7 | Low | `app.js` | API is JSON-only: remove `express.urlencoded` (or `extended: false`) and lower `express.json` to ~100 kb. |
| K8 | Low | `validators/auth.validator.js` | Use `z.strictObject` so unknown keys (`role`, …) return 400 instead of being silently dropped. |
| K9 | Low | `middlewares/auth.middleware.js` | Move the DB check into `protect` (or mount `loadCurrentUser` globally after it) and mount `csrfGuard` globally for all `/api` writes, so a future route cannot forget them. |

Dev dependency note: `nodemon` pulls a moderate `minimatch` advisory (dev-only, not shipped);
the only fix is a major version change — decide together.

## 11. Open items (CLAUDE.md §15 and later)

- [ ] Donors register as `PENDING`; donor writes require `VERIFIED`. Your auth must set donors to
      `VERIFIED` after email verification (dev scripts create verified donors).
- [x] `loadCurrentUser` — you mounted it on the NGO router. Consider making it global (K9).
- [x] CSRF header — `axiosInstance` sends it; `csrfGuard` is on donor, NGO and notification routers. Consider making it global (K9).
- [x] OTP generation is `POST /api/donor/donations/:id/otp` (not GET).
- [x] Paths use feature prefixes (`/api/donor/...`, `/api/ngo/...`); the owner field is `donor`.
- [x] `donationEvents.claimed()` after claim.
- [x] Verify pickup (§5) and distribute (§6) built.
- [ ] `recordImpact` inside the distribute transaction (K6).
- [ ] No-show job (§4), certificate upload (§7).
- [ ] Jay: `donationEvents.released()` for unclaim / no-show (your TODO).
- [ ] Apply K1–K5 before the first production deploy.
- [ ] Later (agreed): send the pickup OTP to the **donor** by WhatsApp / email / SMS as a backup — never to the NGO.

---

## 12. Status update from Ketul (2026-11-30)

Done on the NGO side (all covered by tests in `backend/tests/ngo/`):

| Item | Where |
|---|---|
| ✅ `recordImpact(distributed, { session })` inside the distribute transaction (K6) | `ngoDistribution.service.js` |
| ✅ No-show job `detectNoShows` (every 5 min, `NGO_LIMITS.NO_SHOW_GRACE_MINUTES` = 30 after the pickup window) — releases the claim, clears the OTP, logs `NO_SHOW` without an actor | `services/ngoNoShow.service.js`, `jobs/detectNoShows.job.js` |
| ✅ `donationEvents.released(donation, { ngoId, reason, noShow })` — added to your file in your style: tells the donor (+ the NGO on a no-show) and re-announces `donation:new` to nearby NGOs if still collectable. New `NOTIFICATION_TYPES.DONATION_RELEASED` and `SOCKET_EVENTS.DONATION_RELEASED` (`donation:released`, sent to the donor) | `donationEvents.service.js`, constants |
| ✅ Certificate upload (§7): `POST /api/ngo/documents?type=…` (field `document`, pdf/jpeg/png, 10 MB), private Cloudinary (`authenticated` + signed URL) via new `uploadPrivateDocument` / `deletePrivateDocument` in `storage.service.js` | `ngoDocuments.service.js` |
| ✅ Privacy §9: before claim the NGO view has no donor name, no notes, only the first photo and an approximate distance (`approxDistanceKm` in `utils/geo.js`, same 0.5 km rule as your payload) | `ngoDonations.service.js` |
| ✅ `distributionPhoto` → `{ url }` only, in `Donation` `toJSON` (so your donor view is covered too) | `models/Donation.js` |
| ✅ Pickup code rate limit (30 / 15 min per NGO) | `middlewares/ngoLimits.middleware.js` |
| ✅ K1 stack traces / 500 messages only in `development` · K2 server refuses to start with missing/short (< 32) secrets or no `MONGO_URI` · K3 `csrfGuard` on all `/api/auth` + limits on refresh/logout · K7 JSON-only, 100 kb · K8 strict auth schemas | auth/app/env files |

Still open:
- K4 (duplicate-email message on register) and the donor **email verification** (§11): need a decision — email OTP needs SMTP configured; until then new donors stay PENDING. Admin verification is the other option (admin panel not built yet).
- K5: confirm `TRUST_PROXY=2` is set on Render.
- K9: `csrfGuard` is on every router but not mounted globally (mounting it before `protect` would change 401s to 403s in existing tests); can do together.
- Shared frontend helpers you can switch to: `components/shared/SocketProvider.jsx` (reconnects after token refresh), `NotificationBell.jsx`, `api/notifications.api.js`, `api/impact.api.js`.
