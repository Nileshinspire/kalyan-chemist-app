import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  disableBrowserPush,
  enableBrowserPush,
  existingBrowserSubscription,
  pushPermission,
  pushSupported,
  syncServiceWorkerConfig,
} from "@/lib/pushClient";

export type PushStatus =
  | "loading"
  | "unsupported"
  | "unconfigured"
  | "denied"
  | "off"
  | "on";

/**
 * Customer-side push state for the existing notification settings.
 *
 * Returns what this browser can actually do — never an optimistic "on": the row
 * is only marked enabled after the browser created a subscription and the
 * backend stored it.
 */
export function usePushNotifications() {
  const config = useQuery(api.pushSubscriptions.getConfig, {});
  const devices = useQuery(api.pushSubscriptions.myDevices, {});
  const subscribe = useMutation(api.pushSubscriptions.subscribe);
  const unsubscribe = useMutation(api.pushSubscriptions.unsubscribe);

  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(
    () => pushPermission()
  );
  const [thisDeviceEndpoint, setThisDeviceEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resynced = useRef(false);

  // Keep the VAPID key cached in the service worker so a browser-initiated
  // subscription renewal can be recovered without an open tab.
  useEffect(() => {
    if (config?.publicKey) syncServiceWorkerConfig(config.publicKey);
  }, [config?.publicKey]);

  // Subscription renewal: a browser can rotate its endpoint while the app was
  // closed. Re-registering the current subscription repairs the stored row.
  useEffect(() => {
    if (!config?.publicKey || permission !== "granted" || resynced.current) return;
    let cancelled = false;
    (async () => {
      const existing = await existingBrowserSubscription();
      if (cancelled || !existing) return;
      setThisDeviceEndpoint(existing.endpoint);
      resynced.current = true;
      try {
        await subscribe({ ...existing, userAgent: navigator.userAgent });
      } catch {
        // A failed resync keeps the switch off rather than pretending it works.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [config?.publicKey, permission, subscribe]);

  const refresh = useCallback(async () => {
    setPermission(pushPermission());
    const existing = await existingBrowserSubscription();
    setThisDeviceEndpoint(existing?.endpoint ?? null);
  }, []);

  const enable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      if (!config?.publicKey) {
        throw new Error(
          "Push notifications are not configured on the server yet. Please try again later."
        );
      }
      const subscription = await enableBrowserPush(config.publicKey);
      await subscribe({ ...subscription, userAgent: navigator.userAgent });
      setThisDeviceEndpoint(subscription.endpoint);
      setPermission(pushPermission());
      return { success: true as const };
    } catch (caught: any) {
      const message = caught?.message ?? "Could not enable push notifications.";
      setError(message);
      setPermission(pushPermission());
      return { success: false as const, error: message };
    } finally {
      setBusy(false);
    }
  }, [config?.publicKey, subscribe]);

  const disable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const endpoint = await disableBrowserPush();
      // Remove the exact device; older rows are cleaned by the unsubscribe call
      // only when the endpoint is known.
      if (endpoint || thisDeviceEndpoint) {
        await unsubscribe({ endpoint: endpoint ?? thisDeviceEndpoint ?? undefined });
      }
      setThisDeviceEndpoint(null);
      return { success: true as const };
    } catch (caught: any) {
      const message = caught?.message ?? "Could not turn off push notifications.";
      setError(message);
      return { success: false as const, error: message };
    } finally {
      setBusy(false);
    }
  }, [thisDeviceEndpoint, unsubscribe]);

  const status: PushStatus = !pushSupported()
    ? "unsupported"
    : config === undefined
      ? "loading"
      : !config.available
        ? "unconfigured"
        : permission === "denied"
          ? "denied"
          : permission === "granted" && thisDeviceEndpoint
            ? "on"
            : "off";

  return {
    status,
    supported: pushSupported(),
    permission,
    devices: devices ?? [],
    deviceCount: devices?.length ?? 0,
    enabled: status === "on",
    busy,
    error,
    enable,
    disable,
    refresh,
  };
}
