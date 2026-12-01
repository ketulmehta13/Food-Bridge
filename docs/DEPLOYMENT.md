# FoodBridge – Deployment

How the live app is set up and how to change it safely. Backend, database, CORS and cookies: Ketul. Vercel client and demo data: Jay (see `docs/DEMO-SCRIPT.md`).

| Part | Where | URL |
| ---- | ----- | --- |
| Website (React) | Vercel | https://foodbridge-platform.vercel.app |
| API + live updates + jobs | Render (web service) | https://food-bridge-d6zp.onrender.com/api |
| Database | MongoDB Atlas | (private) |
| Images | Cloudinary | (private) |
| Email (optional) | any SMTP provider | (private) |

Health check: `GET https://foodbridge-platform.vercel.app/api/health` → `"status": "ok", "database": "connected"`.

## How a request travels

```
Browser ──► Vercel  foodbridge-platform.vercel.app
              ├─ /              React app (static files)
              ├─ /api/*         proxied ──► Render  /api/*  (Express API)
              └─ /api/socket.io/ proxied ──► Render  (Socket.io, long-polling)
                                              │
                                              ├─► MongoDB Atlas (data, transactions)
                                              ├─► Cloudinary (photos, NGO documents)
                                              └─► SMTP (emails, optional)
```

The browser only ever talks to the Vercel address. Because the API is proxied, the login cookies belong to the Vercel domain and are first-party: no third-party-cookie problems in Safari or Chrome.

## 1. MongoDB Atlas

1. **Cluster:** any Atlas cluster works (also the free M0). Atlas clusters are replica sets, which the app needs for its transactions (claims, pickups, admin actions).
2. **Database user:** *Database Access → Add New Database User*, password login, role *Read and write to any database* (or only the FoodBridge database). Use a long generated password. If a password is ever shown in a screenshot or chat, change it here and update `MONGO_URI` on Render.
3. **Network access:** Render's free plan has no fixed IP, so add `0.0.0.0/0` (allow from anywhere). The strong password is what protects the database.
4. **Connection string:** *Connect → Drivers*:
   `mongodb+srv://<user>:<password>@<cluster-host>/<database>?retryWrites=true&w=majority`
   The live site currently uses the default database name (`test`, when no name is given). For local testing against Atlas use a **different** name (e.g. `foodbridge-dev`) so test data never mixes with live data.

## 2. Render (API)

*New → Web Service*, connect the GitHub repo.

| Setting | Value |
| ------- | ----- |
| Branch | `main` (auto-deploy on every push) |
| Root directory | `backend` |
| Build command | `npm ci` |
| Start command | `npm start` |
| Health check path | `/api/health` |
| Node | 20 or newer |

### Environment variables

| Variable | Value | Notes |
| -------- | ----- | ----- |
| `NODE_ENV` | `production` | Turns on secure cookies, hides error details. |
| `MONGO_URI` | Atlas connection string | Required. |
| `JWT_ACCESS_SECRET` | 64 random characters | Required, at least 32 characters. |
| `JWT_REFRESH_SECRET` | 64 *different* random characters | Required, must differ from the access secret. |
| `JWT_ACCESS_EXPIRY` / `JWT_REFRESH_EXPIRY` | empty | Defaults: `15m` / `7d`. |
| `CLIENT_URL` | `https://foodbridge-platform.vercel.app` | Exact website address, no trailing `/`. Used for CORS and the links in emails. |
| `TRUST_PROXY` | `2` | Browser → Vercel → Render = two proxies, so rate limits see the visitor's real IP. |
| `CLOUDINARY_CLOUD_NAME` / `_API_KEY` / `_API_SECRET` | from the Cloudinary dashboard | Photo and document uploads. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | from your email provider | Optional, see below. |
| `ENABLE_JOBS` | empty | Scheduled jobs run. `false` turns them off. |

`PORT` is set by Render; do not add it. Generate a secret with:
`node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`

The server refuses to start (and the Render log says why) when a JWT secret or `MONGO_URI` is missing or too short.

### Email (SMTP) changes how sign-up works

- **No SMTP:** emails are skipped. New donors are verified at sign-up and can post straight away.
- **With SMTP:** new donors get a "confirm your email" link and can post only after clicking it. Notification emails (claims, reminders, suspensions) are sent too.

Any SMTP service works (Brevo, Mailgun, Gmail with an *app password*). Add the five variables on Render and redeploy; nothing in the code changes.

### Free plan notes

- The service **sleeps after about 15 minutes** without visitors. The first request then takes up to a minute. Open the site a few minutes before a demo.
- The scheduled jobs (expiry, no-shows, pickup reminders, monthly leaderboard) only run while the service is awake. They catch up on their next run.

## 3. Vercel (website) – Jay

| Setting | Value |
| ------- | ----- |
| Root directory | `frontend` |
| Framework preset | Vite (`npm run build`, output `dist`) |
| `VITE_API_URL` | `/api` |

`frontend/vercel.json` does the proxying. Order matters:

1. `/api/socket.io/` → Render `/api/socket.io/` (Socket.io always uses a trailing `/`, which the general rule below does not match).
2. `/api/:path*` → Render `/api/:path*`.
3. Everything else → `index.html` (React Router pages).

Vercel cannot forward WebSockets, so live updates use Socket.io's long-polling through the proxy. That is automatic; it only means a short delay compared with a direct WebSocket.

If the Render address ever changes, update both destinations in `vercel.json`.

## 4. CORS, cookies and CSRF

- **Cookies:** `accessToken` (15 min, path `/`) and `refreshToken` (7 days, path `/api/auth`). Both `HttpOnly` (JavaScript cannot read them), `Secure` (HTTPS only) and `SameSite=None` in production.
- **CORS:** only `CLIENT_URL` is allowed, with credentials. Any other site's browser blocks the response.
- **CSRF:** every write must send `X-Requested-With: XMLHttpRequest`. The app's axios client and Socket.io do this; another site's form cannot.

## 5. Putting data in the live database

Run from your laptop against Atlas. Type the connection string when asked, so it never lands in a file or the shell history:

```powershell
cd backend
$env:MONGO_URI = Read-Host "Atlas MONGO_URI"
npm run seed            # admin@, donor@, ngo@, ngo-pending@ foodbridge.dev (password Password@123)
npm run dev:seed-demo   # optional demo accounts @demo.foodbridge.dev (Jay)
Remove-Item Env:MONGO_URI
```

Both scripts only replace their own sample accounts. Change the sample passwords, or delete those accounts, before real people use the site.

## 6. Release checklist

Before merging into `main` (Render and Vercel deploy `main` automatically):

- [ ] `cd backend && npm test`: every test file passes.
- [ ] `cd frontend && npm run build` passes.

After the deploy (about 2 minutes):

- [ ] `/api/health` on the Vercel address says `ok` and `connected`.
- [ ] Log in as admin, donor and NGO; each lands on its own dashboard.
- [ ] Live updates: `https://foodbridge-platform.vercel.app/api/socket.io/?EIO=4&transport=polling` returns text starting with `0{"sid":` (not the website's HTML).
- [ ] Post a donation as the donor; the NGO's bell shows it without reloading.

## 7. When something goes wrong

| What you see | Likely cause | Fix |
| ------------ | ------------ | --- |
| "CORS" errors in the browser console | `CLIENT_URL` does not match the site address exactly | Fix it on Render (no trailing `/`), redeploy. |
| Logged out after every page reload | Cookies not stored: site opened on a different address, or `NODE_ENV` not `production` | Use the Vercel address; check `NODE_ENV`. |
| "Too many requests" for everyone | Rate limits count all visitors as one IP | `TRUST_PROXY=2` on Render. |
| Bell and live lists never update | Socket.io not reaching Render | Check the `/api/socket.io/` rule in `vercel.json` (see the checklist). |
| `"database": "disconnected"` or slow start then 500s | Atlas network access or user/password | Atlas *Network Access* (`0.0.0.0/0`), check the user and `MONGO_URI`. |
| Server will not start | Missing or short JWT secrets / `MONGO_URI` | The Render log names the variable. |
| No emails | SMTP variables missing or wrong | Optional; see "Email (SMTP)". The Render log shows `Email skipped` or the SMTP error. |
| Photo upload fails | Cloudinary variables missing | Add the three `CLOUDINARY_*` variables. |
