# Backup and migration guide

This guide lets another developer take this repository and run the app without
the builder platform. It records what is in GitHub, what is not, and how to
restore the backend.

Last checked: 9 December 2026.

## 1. Status

| Area | State |
| --- | --- |
| Frontend source (customer + admin) | In GitHub |
| Backend source (Convex functions) | In GitHub |
| Database schema and indexes | In GitHub (`src/convex/schema.ts`) |
| Database records | **Not** in GitHub. Private ZIP backup. See section 7. |
| Uploaded files and images | **Not** in GitHub. Same private ZIP backup. |
| Secrets and API keys | **Not** in GitHub, by design. See section 6. |
| Tests | In GitHub (`src/__tests__`) |
| PWA, service worker, push code | In GitHub |
| Deployment manifest for the builder | In GitHub (`sites-manifest.json`, `sites-worker.js`) |

The repository is **public**. Never commit the data export, `.env.local`, or any
key. Customer phone numbers, addresses and prescriptions are personal data.

## 2. What the project is

- Frontend: React 19 + Vite 7 + Tailwind v4 + React Router 7. Code in `src/`.
- Backend: Convex. Functions in `src/convex/` (113 TypeScript files).
- Auth: Convex Auth. Email OTP and phone + password.
- Database: Convex tables. 79 tables, defined in `src/convex/schema.ts`.
- File storage: Convex file storage (product images, prescriptions, campaign images).
- PWA: `public/manifest.webmanifest`, `public/sw.js`, `public/offline.html`.
- Push: `web-push` in Convex actions, VAPID keys in the deployment.
- Scheduled jobs: `src/convex/crons.ts`.
- Legacy folder: `server/` is an old Express + MongoDB sample. The live app
  does not use it. Keep it or delete it; it is not part of the running product.

## 3. Requirements

- Node.js 20 or newer. Node 22 is recommended.
- Bun 1.2 or newer (`bun.lock` is the primary lockfile). `npm ci` also works.
- Convex CLI 1.42.1 (installed by `bun install`).
- A Convex account and one deployment (free tier is enough to start).

## 4. Clone and run the frontend

```bash
git clone https://github.com/Nileshinspire/kalyan-chemist-app.git
cd kalyan-chemist-app
bun install --frozen-lockfile
cp .env.example .env.local      # then fill VITE_CONVEX_URL
npx convex dev                  # creates/links a deployment, writes the URL
bun run dev                     # http://localhost:5173
```

Build and test:

```bash
bun run build     # tsc -b && vite build, output in dist/
npx vitest run    # 41 files, 355 tests
```

Deploy the backend and the frontend build:

```bash
npx convex deploy --yes         # needs CONVEX_DEPLOY_KEY
```

The built `dist/` folder is a static site. Any static host works (Netlify,
Vercel, Cloudflare Pages, S3, nginx). The router uses `#/` paths, so no rewrite
rules are needed for deep links.

## 5. Database schema

The schema is code, not SQL. `npx convex deploy` creates every table and index
from `src/convex/schema.ts`. No manual SQL step exists.

## 6. Environment variables

Client values live in `.env.local` (not committed). Backend values live in the
Convex dashboard: **Deployment → Settings → Environment Variables**.

Set on the current deployment (`npx convex env list`, names only):

`GEMINI_API_KEY`, `JWKS`, `JWT_PRIVATE_KEY`, `SITE_URL`, `VAPID_PRIVATE_KEY`,
`VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`, `VLY_APP_NAME`, `VLY_CONVEX_AUTH_ISSUER`,
`VLY_INTEGRATION_BASE_URL`, `VLY_INTEGRATION_KEY`.

Read by the code but **not set** on the current deployment:

`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `TWILIO_ACCOUNT_SID`,
`TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `RESEND_API_KEY`,
`RESEND_FROM_EMAIL`, `WHATSAPP_TOKEN`, `WHATSAPP_API_TOKEN`,
`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`,
`WHATSAPP_CAMPAIGN_TEMPLATE_NAME`, `WHATSAPP_CAMPAIGN_TEMPLATE_LANG`,
`COURIER_WEBHOOK_SECRET`.

Effect today: online payment and outbound SMS, email and WhatsApp sends cannot
work on this deployment until those keys are added. Cash on delivery and every
screen still work. `CONVEX_SITE_URL` is provided by Convex itself.

`.env.example` lists every name with a note on where it belongs.

## 7. Back up and restore the database and files

Backup (one command, includes file storage):

```bash
bash scripts/backup-convex.sh
```

The script writes `backups/convex-export-<timestamp>.zip`. That folder is
ignored by Git. The ZIP holds all tables and all stored files.

Verified export on 9 December 2026: 79 tables, 3,836 documents, 936 stored
files, about 35 MB zipped.

The same snapshot is also kept by Convex: dashboard → Settings → Snapshot
export. Download it from there as a second copy.

Restore into a new Convex deployment:

```bash
npx convex deploy --yes                                  # create the schema first
npx convex import --replace-all --path backups/convex-export-<timestamp>.zip
```

`--replace-all` clears the target tables first. Use `--append` only for an empty
deployment. File storage is restored from the `_storage/` folder in the ZIP.

After a restore, re-create the deployment environment variables (section 6).
Auth sessions restore with the data, but users must sign in again if the JWT
keys change.

## 8. Authentication setup

1. Deploy the backend once.
2. Run `npx @convex-dev/auth` and choose the deployment. It creates
   `JWT_PRIVATE_KEY` and `JWKS`.
3. Set `SITE_URL` to the public frontend URL.
4. Sign in with an account, then promote it to admin with the
   `admin:toggleUserRole` mutation (or the admin users screen).

## 9. Scheduled jobs

`src/convex/crons.ts` registers these jobs. Convex runs them automatically
after deploy. No external scheduler is needed.

- Message Center scheduled dispatch: every 5 minutes.
- Message Center stuck run recovery: every 10 minutes.
- Pill reminder due doses: every 5 minutes.
- Expire stale delivery tracking: every 5 minutes.
- Proactive refill suggestions: every 30 minutes.

## 10. Push notifications

- Browser push needs `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
  Generate a pair with `npx web-push generate-vapid-keys`.
- `public/sw.js` registers the service worker. It is part of the static build.
- Phone alarm behaviour for pill reminders is described in
  `docs/pill-reminder-native-android.md`. It needs a real device to test.

## 11. External services

| Service | Used for | How to replace |
| --- | --- | --- |
| Convex | Database, functions, storage, cron, auth | Move functions to another backend. Export data with `convex export`. |
| Razorpay | Online payment | Keys are not set. Add `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`, or switch to another gateway in `src/convex/razorpayActions.ts` and `src/lib/razorpay.ts`. |
| Twilio | SMS OTP and alerts | Add the three `TWILIO_*` keys, or swap the sender in the notification actions. |
| Resend | Email | Add `RESEND_API_KEY` and `RESEND_FROM_EMAIL`. |
| WhatsApp Cloud API | Admin campaigns and alerts | Add the `WHATSAPP_*` keys and an approved template. Customer chat buttons use a plain `wa.me` link and need no key. |
| Gemini | Product content and chatbot | Add `GEMINI_API_KEY`. |
| Courier provider | Shipment tracking webhook | Set `COURIER_WEBHOOK_SECRET` and point the provider webhook at the Convex HTTP action. |

## 12. Builder-specific pieces

These parts come from the builder. Replace them when you leave.

1. `VLY_INTEGRATION_KEY` and `VLY_INTEGRATION_BASE_URL` point to the builder's
   AI, email and payment gateway (`@vly-ai/integrations`). Replace the calls in
   `src/convex/` with direct provider SDK calls, then remove the package.
2. `vite.config.ts` uses `vlyPlugin()`. Remove that plugin when the package is
   gone.
3. `sites-manifest.json` and `sites-worker.js` describe the builder's static
   host (`dist/` as assets, single-page mode). Any static host can replace them.
4. `VLY_CONVEX_AUTH_ISSUER` lets builder users sign in with a federated token.
   Local email and phone sign-in works without it. Remove the `customJwt` entry
   in `src/convex/auth.config.ts` if you drop the builder.
5. The builder stores secrets in its own settings. Copy them to your own
   password manager before you leave.

## 13. Future GitHub workflow

Synchronisation is **manual**. The builder does not push on its own after every
edit. Run this after each finished change:

```bash
git status                    # see what changed
git add <files>               # add only the intended files
git commit -m "message"
git pull --rebase origin main # pick up anything added elsewhere
git push origin main
git log --oneline -1          # note the commit
git ls-remote origin main     # must match the commit above
```

Run the data backup after any change to real records:

```bash
bash scripts/backup-convex.sh
```

Rules:

- Never `git add -A` without reading `git status` first.
- Never commit `backups/`, `.env.local`, or a ZIP export.
- If a push is rejected, pull first. Do not force-push.

## 14. Known gaps

- Online payment, SMS, email and WhatsApp sends are not configured on the
  current deployment. The code paths exist but the keys are absent.
- Push notification and pill alarm behaviour needs a real phone to test.
- The data export contains personal data. It must be stored privately, outside
  this public repository.
- Deleting the Convex deployment deletes the live database. The ZIP export and
  the Convex snapshot are the only copies.
