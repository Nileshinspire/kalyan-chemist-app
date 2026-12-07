/**
 * Browser-side Web Push helpers.
 *
 * Real push needs three things in the browser: a registered service worker, the
 * Notification permission, and a PushManager subscription signed with the
 * server's VAPID public key. Nothing here fakes a notification — every message
 * arrives through the browser's push service via the service worker.
 */

const SW_URL = "/sw.js";

export function pushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function pushPermission(): NotificationPermission | "unsupported" {
  if (!pushSupported()) return "unsupported";
  return Notification.permission;
}

/** VAPID keys are URL-safe base64; PushManager needs raw bytes. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

/**
 * The HTTP endpoint used by the service worker when Chrome rotates a
 * subscription. Convex exposes HTTP routes on the `.convex.site` host.
 */
export function pushResubscribeUrl(): string | null {
  const base = import.meta.env.VITE_CONVEX_URL as string | undefined;
  if (!base) return null;
  try {
    const url = new URL(base);
    if (!url.hostname.endsWith(".convex.cloud")) return null;
    url.hostname = url.hostname.replace(/\.convex\.cloud$/, ".convex.site");
    url.pathname = "/push/resubscribe";
    url.search = "";
    return url.toString();
  } catch {
    return null;
  }
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  } catch {
    // A failed registration must never break the app; the UI reports that push
    // is unavailable on this device instead.
    return null;
  }
}

/** Share the VAPID key with the service worker so it can recover a subscription. */
async function shareConfig(registration: ServiceWorkerRegistration, publicKey: string) {
  const message = {
    type: "KC_PUSH_CONFIG",
    applicationServerKey: publicKey,
    resubscribeUrl: pushResubscribeUrl(),
  };
  registration.active?.postMessage(message);
  navigator.serviceWorker.controller?.postMessage(message);
}

export type BrowserSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

function toSubscription(subscription: PushSubscription): BrowserSubscription | null {
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) return null;
  return { endpoint: json.endpoint, p256dh, auth };
}

export async function existingBrowserSubscription(): Promise<BrowserSubscription | null> {
  if (!pushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.ready;
    const current = await registration.pushManager.getSubscription();
    return current ? toSubscription(current) : null;
  } catch {
    return null;
  }
}

/**
 * Create (or reuse) this browser's push subscription. Must be called from a
 * user gesture for the permission prompt to appear.
 */
export async function enableBrowserPush(
  publicKey: string
): Promise<BrowserSubscription> {
  if (!pushSupported()) {
    throw new Error(
      "This browser cannot receive push notifications. On iPhone, add Kalyan Chemist to the Home Screen first (iOS 16.4+)."
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(
      "Notification permission was not granted. Allow notifications for this site in your browser settings and try again."
    );
  }

  const registration =
    (await registerPushServiceWorker()) ?? (await navigator.serviceWorker.ready);
  await shareConfig(registration, publicKey);

  const existing = await registration.pushManager.getSubscription();
  if (existing) {
    const parsed = toSubscription(existing);
    if (parsed) return parsed;
  }

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    // The browser rejects a malformed key, so surface a clear message.
    applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
  });
  const parsed = toSubscription(subscription);
  if (!parsed) {
    throw new Error("This browser returned an incomplete push subscription.");
  }
  return parsed;
}

/** Turn push off for this browser. Returns the endpoint that was removed. */
export async function disableBrowserPush(): Promise<string | null> {
  if (!pushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return null;
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    return endpoint;
  } catch {
    return null;
  }
}

/** Push the current key/config to an already active worker. */
export async function syncServiceWorkerConfig(publicKey: string): Promise<void> {
  if (!pushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    await shareConfig(registration, publicKey);
  } catch {
    // Best effort: the next app load retries.
  }
}
