import { Switch } from "@/components/ui/switch";
import { Smartphone, ShieldAlert, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { usePushNotifications } from "@/hooks/usePushNotifications";

/**
 * Device-level push control inside the existing notification settings.
 *
 * Push can only be switched on after the browser grants the notification
 * permission and a subscription exists, so the switch always reflects a real
 * subscription rather than a stored preference.
 */
export default function PushDeviceSettings() {
  const push = usePushNotifications();

  async function handleToggle(checked: boolean) {
    if (checked) {
      const result = await push.enable();
      if (result.success) {
        toast.success("Push notifications enabled on this device");
      } else {
        toast.error(result.error ?? "Could not enable push notifications");
      }
      return;
    }
    const result = await push.disable();
    if (result.success) {
      toast.success("Push notifications turned off for this device");
    } else {
      toast.error(result.error ?? "Could not turn off push notifications");
    }
  }

  const blocked =
    push.status === "unsupported" ||
    push.status === "unconfigured" ||
    push.status === "denied" ||
    push.status === "loading";

  let description = "Background notifications on this device, even when the site is closed";
  if (push.status === "unsupported") {
    description =
      "This browser cannot receive push notifications. On iPhone, add Kalyan Chemist to the Home Screen first (iOS 16.4+).";
  } else if (push.status === "unconfigured") {
    description =
      "Push is not configured on the server yet, so no notification can be delivered.";
  } else if (push.status === "denied") {
    description =
      "Notifications are blocked for this site in your browser settings. Allow them, then reload this page.";
  } else if (push.status === "on") {
    description =
      push.deviceCount > 1
        ? `Enabled on this device · ${push.deviceCount} devices registered`
        : "Enabled on this device, including when the site is closed";
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex size-9 items-center justify-center rounded-xl ${
              push.status === "on"
                ? "bg-primary/10 text-primary"
                : "bg-muted text-muted-foreground"
            }`}
          >
            <Smartphone className="size-4" />
          </div>
          <div>
            <p className="text-sm font-medium">Push notifications</p>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
        </div>
        {push.busy ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : (
          <Switch
            checked={push.enabled}
            disabled={blocked || push.busy}
            onCheckedChange={handleToggle}
            aria-label="Push notifications on this device"
          />
        )}
      </div>

      {push.status === "denied" && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
          Your browser is blocking notifications for this site. Push stays off until
          you allow them.
        </p>
      )}

      {push.deviceCount > 1 && (
        <p className="text-[11px] text-muted-foreground">
          {push.deviceCount} devices are registered to your account. Turning this off
          only affects this browser.
        </p>
      )}
    </div>
  );
}
