import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  existingBrowserSubscription,
  syncServiceWorkerConfig,
} from "@/lib/pushClient";

/**
 * Keeps this browser's push subscription registered with the backend.
 *
 * Real notifications arrive through the browser's push service (see `sw.js`),
 * not from a page-level `Notification` constructor — an in-page popup is not a
 * push. This hook only repairs the stored subscription when the app opens, which
 * covers browsers that rotate an endpoint while the site was closed. It never
 * asks for permission on its own: that stays a user action in the notification
 * settings.
 */
export function useBrowserNotifications(enabled = true) {
  const config = useQuery(
    api.pushSubscriptions.getConfig,
    enabled ? {} : "skip"
  );
  const subscribe = useMutation(api.pushSubscriptions.subscribe);
  const syncedRef = useRef(false);

  useEffect(() => {
    if (!enabled || !config?.publicKey || syncedRef.current) return;
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;

    let cancelled = false;
    (async () => {
      syncServiceWorkerConfig(config.publicKey!);
      const existing = await existingBrowserSubscription();
      if (cancelled || !existing) return;
      syncedRef.current = true;
      try {
        await subscribe({ ...existing, userAgent: navigator.userAgent });
      } catch {
        // The settings screen shows the real state; a failed repair is retried
        // on the next app load.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, config?.publicKey, subscribe]);
}
