/*
 * Kalyan Chemist — Web Push service worker.
 *
 * Receives real background push messages from the browser's push service, so a
 * customer is notified even when the site is closed. Notification clicks are
 * deep-linked into the app (HashRouter route) and tagged with the push id so the
 * app can record the click.
 *
 * The VAPID public key is posted by the app at start-up and cached, so a browser
 * fired `pushsubscriptionchange` can be recovered even with no tab open.
 */

const CONFIG_CACHE = "kc-push-config-v1";
const CONFIG_PATH = "/__kc_push_config";
const DEFAULT_URL = "/account/notifications";
const OFFLINE_CACHE = "kc-offline-v1";
// The static host serves /offline (it redirects /offline.html to it).
const OFFLINE_URL = "/offline";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then((cache) => cache.add(OFFLINE_URL))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/*
 * Offline fallback only. Navigation requests go to the network first and fall
 * back to the static offline page; every other request (assets, Convex API,
 * images) is left completely untouched so caching can never serve stale app
 * code or data.
 */
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(request).catch(async () => {
      const cache = await caches.open(OFFLINE_CACHE);
      const offline = await cache.match(OFFLINE_URL);
      return offline || Response.error();
    })
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "KC_PUSH_CONFIG") return;
  if (!data.applicationServerKey) return;
  event.waitUntil(
    caches
      .open(CONFIG_CACHE)
      .then((cache) =>
        cache.put(
          CONFIG_PATH,
          new Response(
            JSON.stringify({
              applicationServerKey: data.applicationServerKey,
              resubscribeUrl: data.resubscribeUrl || null,
            }),
            { headers: { "Content-Type": "application/json" } }
          )
        )
      )
      .catch(() => undefined)
  );
});

async function readConfig() {
  try {
    const cache = await caches.open(CONFIG_CACHE);
    const response = await cache.match(CONFIG_PATH);
    return response ? await response.json() : null;
  } catch {
    return null;
  }
}

function base64UrlToUint8Array(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

/** Absolute app URL for a route path, keeping the HashRouter format. */
function targetUrl(route) {
  const path = typeof route === "string" && route.startsWith("/") ? route : DEFAULT_URL;
  return new URL(`/#${path}`, self.location.origin).href;
}

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || "Kalyan Chemist";
  const options = {
    body: payload.body || "",
    icon: payload.icon || "/icons/icon-192.png",
    badge: payload.badge || "/icons/icon-192.png",
    // `tag` collapses a repeated event (same order status, same campaign) into
    // one notification instead of stacking duplicates.
    tag: payload.tag || payload.pushId || undefined,
    // A tag collapses repeats of the same event, but a new event (the next order
    // status) must still alert. Without this, Android replaced the notification
    // silently and only the first status was ever seen.
    renotify: Boolean(payload.tag || payload.pushId),
    data: {
      url: targetUrl(payload.url),
      pushId: payload.pushId || null,
      type: payload.type || null,
    },
    lang: "en-IN",
  };
  if (payload.image) options.image = payload.image;

  // Pill reminders are actionable: Taken / Snooze / Stop straight from the
  // notification shade, and they stay on screen until the customer acts.
  const isPillReminder = payload.type === "pill_reminder";
  if (isPillReminder) {
    options.requireInteraction = true;
    options.renotify = true;
    options.vibrate = [300, 150, 300, 150, 300];
    options.actions = [
      { action: "taken", title: "Taken" },
      { action: "snooze", title: "Snooze 10m" },
      { action: "stop", title: "Stop" },
    ];
  }

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      // A page that is already open can ring the selected sound and show the
      // Taken / Snooze / Stop sheet. Browsers never let a push message play
      // custom audio on its own, so this is the only in-app ringtone path.
      if (!isPillReminder) return;
      try {
        const windows = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        for (const client of windows) {
          client.postMessage({
            type: "KC_PILL_REMINDER_PUSH",
            payload: { ...payload, url: targetUrl(payload.url) },
          });
        }
      } catch {
        // The OS notification above is still shown.
      }
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const action = event.action || "";

  // "Stop" only silences the alarm: it records nothing and opens nothing.
  if (data.type === "pill_reminder" && action === "stop") {
    event.waitUntil(
      (async () => {
        try {
          const windows = await self.clients.matchAll({
            type: "window",
            includeUncontrolled: true,
          });
          for (const client of windows) {
            client.postMessage({
              type: "KC_PILL_REMINDER_STOP",
              url: data.url || null,
            });
          }
        } catch {
          // Nothing else to stop.
        }
      })()
    );
    return;
  }

  let url = data.url || targetUrl(DEFAULT_URL);
  if (
    data.type === "pill_reminder" &&
    (action === "taken" || action === "snooze")
  ) {
    url += `${url.includes("?") ? "&" : "?"}action=${encodeURIComponent(action)}`;
  }
  if (data.pushId) {
    url += `${url.includes("?") ? "&" : "?"}push=${encodeURIComponent(data.pushId)}`;
  }

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windows) {
        if (client.url.startsWith(self.location.origin)) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(url);
            } catch {
              client.postMessage({ type: "KC_PUSH_OPEN", url });
            }
          }
          return;
        }
      }
      await self.clients.openWindow(url);
    })()
  );
});

/*
 * Chrome/Android can rotate a push subscription. Re-create it with the cached
 * VAPID key and hand the new endpoint to the backend. The backend only accepts
 * this for an endpoint it already knows, so the old endpoint acts as the
 * capability that authorises the replacement.
 */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const config = await readConfig();
      if (!config || !config.applicationServerKey || !config.resubscribeUrl) return;
      const oldEndpoint = event.oldSubscription ? event.oldSubscription.endpoint : null;
      let subscription = event.newSubscription || null;
      try {
        if (!subscription) {
          subscription = await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: base64UrlToUint8Array(config.applicationServerKey),
          });
        }
        await fetch(config.resubscribeUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            oldEndpoint,
            subscription: subscription.toJSON(),
          }),
        });
      } catch {
        // A renewal failure is handled when the customer next opens the app,
        // where the subscription is re-synced and the backend row updated.
      }
    })()
  );
});
