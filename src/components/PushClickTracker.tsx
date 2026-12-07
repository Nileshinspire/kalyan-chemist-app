import { useEffect, useRef } from "react";
import { useMutation } from "convex/react";
import { useSearchParams } from "react-router";
import { api } from "@/convex/_generated/api";

/**
 * Records that a push notification was opened.
 *
 * The service worker opens the destination route with `?push=<eventId>`; the
 * click is attributed to the signed-in customer only (the mutation checks
 * ownership), then the parameter is removed so a refresh does not double-count.
 */
export default function PushClickTracker() {
  const [searchParams, setSearchParams] = useSearchParams();
  const recordClick = useMutation(api.pushSubscriptions.recordClick);
  const handled = useRef<string | null>(null);
  const pushId = searchParams.get("push");

  useEffect(() => {
    if (!pushId || handled.current === pushId) return;
    handled.current = pushId;
    recordClick({ pushId }).catch(() => {
      // Click attribution is best-effort; never block the destination page.
    });
    const next = new URLSearchParams(searchParams);
    next.delete("push");
    setSearchParams(next, { replace: true });
  }, [pushId, recordClick, searchParams, setSearchParams]);

  return null;
}
