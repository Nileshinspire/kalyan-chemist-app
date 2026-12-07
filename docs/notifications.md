# Kalyan Chemist — notifications & PWA

This document covers the notification system that already exists in the app: the
Admin Message Center, the customer notification centre, and the Web Push
transport that delivers messages to a device even when the site is closed.

## 1. What the customer experiences

1. They sign in through the existing `/auth` flow and land on the homepage or
   their dashboard exactly as before.
2. Once, on the homepage/dashboard, a small card appears:
   _Stay Updated with Kalyan Chemist_ with **Enable Notifications** and
   **Maybe Later**. No browser prompt is triggered by page load.
3. **Enable Notifications** calls `Notification.requestPermission()` from the
   click, creates a real `PushManager` subscription signed with the server's
   VAPID public key, and stores it against the signed-in account before a
   success toast is shown.
4. **Maybe Later** (or the close button) stores the choice in `localStorage`
   under `kc.notification-intro.v1`; the card is not shown again. The same
   switch is always available in **Account → Notifications → Push
   notifications**.
5. If the browser permission is already granted, the card never appears; an
   expired/rotated subscription is re-registered silently on app start. If the
   permission is denied the card never appears either — the settings row
   explains how to unblock it.

## 2. Delivery pipeline

```
order status change ─┐
                     ├─ orderNotifications.sendOrderStatusNotification
                     │     → in-app notifications row
                     │     → pushSubscriptions.enqueueEventPush (deduped)
                     │
Admin Message Center ─ messageDispatch.dispatchCampaign / sendTest
                           → materialise campaign_deliveries (in-app, email,
                             whatsapp, push per recipient)
                           → pushSubscriptions.queue… → pushDelivery.sendPushBatch
                                                     → web-push (VAPID/aes128gcm)
                                                     → browser push service
                                                     → public/sw.js → notification
```

Tables (see `src/convex/schema.ts`):

| Table               | Purpose                                                          |
| ------------------- | ---------------------------------------------------------------- |
| `push_subscriptions` | one row per device subscription, owned by `userId`               |
| `push_events`        | queued logical notification (title/body/url/tag/dedupe key)      |
| `push_delivery_log`  | per-device attempt: queued → processing → sent/failed/invalid    |

`campaign_deliveries.channel` accepts `"push"` and
`message_campaigns.channels.push` is optional, so an existing campaign simply
gains push — there is no second campaign system.

Tracking distinguishes **provider accepted** (`sent`, with the push service's
HTTP status) from **delivered to the device**. A push service returning 2xx is
recorded as `accepted`; only a click (`push_events.clickCount`,
`campaign_deliveries.clickedAt`) proves the customer saw it.

Duplicate prevention: `push_events.dedupeKey` (for example
`order:<orderId>:<status>`) makes a repeated status update a no-op, and the
service worker uses the same tag so a repeat collapses into one notification.

## 3. Configuration

Server (Convex deployment environment variables — never in frontend code):

| Variable             | Meaning                                        |
| -------------------- | ---------------------------------------------- |
| `VAPID_PUBLIC_KEY`   | VAPID public key (shared with the browser)     |
| `VAPID_PRIVATE_KEY`  | VAPID private key (server only)                |
| `VAPID_SUBJECT`      | `mailto:` contact for the push service         |

Generate with `npx web-push generate-vapid-keys` and set them with
`npx convex env set <NAME> <value>`. Without them the Message Center shows push
as _not configured_ and nothing is reported as delivered.

Client build variable: `VITE_CONVEX_URL` (already required by the app).

Optional provider credentials used by other channels remain unchanged
(`RESEND_API_KEY`, Twilio/WhatsApp settings). A channel with no working
integration is never marked delivered.

## 4. Future native apps

The logical layer is channel-agnostic: `push_events` + `push_delivery_log` store
the same title/body/url/tag/dedupe key regardless of transport. To add a native
app:

1. Add a `device_tokens` table (`userId`, `platform` = `android` | `ios`,
   `token`, `appVersion`, `lastSeenAt`, `revokedAt`) and a registration
   mutation mirroring `pushSubscriptions.subscribe`.
2. Add a delivery adapter next to `pushDelivery.ts`:
   - Android → FCM HTTP v1 (`POST https://fcm.googleapis.com/v1/projects/<id>/messages:send`)
     with a service-account credential in the deployment env
     (`FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`).
   - iOS → APNs token auth (`APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`,
     `APNS_BUNDLE_ID`).
3. Read the same `push_events` queue in `messageDispatch` and fan out to web and
   native targets for the same `userId`, writing attempts into
   `push_delivery_log` with the channel name.
4. Keep `dedupeKey` unchanged so a customer with a phone and a laptop still gets
   one notification per event per device.

No native integration is implemented or stubbed today.

## 5. Testing

Automated: `bun run test` (the intro rules are covered by
`src/__tests__/notification-intro.test.ts`).
Manual device check: sign in on a phone, allow notifications, then send a test
from **Admin → Messages → Push (my devices)** and change an order status.
Background delivery can only be verified on a real device/browser with a push
service connection — a headless browser cannot confirm it.
