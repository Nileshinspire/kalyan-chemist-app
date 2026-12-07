import { Bell, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import {
  readNotificationIntroChoice,
  saveNotificationIntroChoice,
  shouldShowNotificationIntro,
  type NotificationIntroChoice,
} from "@/lib/notificationIntro";

/**
 * Customer-facing introduction shown once after sign-in on the homepage or
 * dashboard. It never triggers the native permission dialog on its own — that
 * only happens after the customer presses "Enable Notifications", so the
 * browser prompt stays tied to a user gesture.
 */
export default function NotificationIntroPrompt() {
  const { isAuthenticated, isAuthLoading } = useAuth();
  // Queries inside the hook need a signed-in identity, so mount it only then.
  if (isAuthLoading || !isAuthenticated) return null;
  return <IntroForSignedInCustomer />;
}

function IntroForSignedInCustomer() {
  const { pathname } = useLocation();
  const push = usePushNotifications();
  const [choice, setChoice] = useState<NotificationIntroChoice | null>(() =>
    readNotificationIntroChoice()
  );
  const [dismissed, setDismissed] = useState(false);
  const [enabling, setEnabling] = useState(false);

  // A browser permission granted from settings outside the app, or a device that
  // had already allowed notifications, must never see this introduction.
  useEffect(() => {
    if (!push.enabled || choice !== null) return;
    setDismissed(true);
  }, [push.enabled, choice]);

  const visible =
    !dismissed &&
    shouldShowNotificationIntro({
      isAuthenticated: true,
      isAuthLoading: false,
      pathname,
      choice,
      pushStatus: push.status,
      permission: push.permission,
    });

  function remember(next: NotificationIntroChoice) {
    setChoice(next);
    saveNotificationIntroChoice(next);
    setDismissed(true);
  }

  async function handleEnable() {
    setEnabling(true);
    try {
      const result = await push.enable();
      if (result.success) {
        remember("enabled");
        toast.success("Notifications are on for this device");
      } else {
        remember("later");
        toast.error(result.error ?? "Could not enable notifications");
      }
    } finally {
      setEnabling(false);
    }
  }

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-label="Stay Updated with Kalyan Chemist"
      className="fixed inset-x-3 bottom-20 z-50 mx-auto max-w-sm rounded-2xl border border-primary/15 bg-card p-4 shadow-xl shadow-black/10 md:inset-x-auto md:right-6 md:bottom-6"
    >
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Bell className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-tight">
            Stay Updated with Kalyan Chemist
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Get important order updates, special offers, health reminders, and
            announcements directly on your device.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close"
          className="-mr-1 -mt-1 rounded-lg p-1 text-muted-foreground transition-colors hover:text-foreground"
          onClick={() => remember("later")}
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          className="h-9 flex-1 rounded-xl"
          disabled={enabling}
          onClick={handleEnable}
        >
          {enabling ? (
            <>
              <Loader2 className="mr-1.5 size-3.5 animate-spin" />
              Enabling…
            </>
          ) : (
            "Enable Notifications"
          )}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-9 rounded-xl px-3 text-muted-foreground"
          disabled={enabling}
          onClick={() => remember("later")}
        >
          Maybe Later
        </Button>
      </div>

      <p className="mt-2 text-[11px] text-muted-foreground">
        You can turn this on any time from Account → Notifications.
      </p>
    </div>
  );
}
