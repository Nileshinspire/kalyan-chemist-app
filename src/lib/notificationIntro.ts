/**
 * Post-login notification introduction rules.
 *
 * The introduction is shown once, after a customer signs in and lands on the
 * homepage or their dashboard, and only while the browser permission is still
 * undecided. Browser permission and server-side subscription are separate:
 * `pushStatus` already reflects whether a real subscription is registered.
 */

export const NOTIFICATION_INTRO_KEY = "kc.notification-intro.v1";

export type NotificationIntroChoice = "enabled" | "later";

/** Routes where the introduction may appear (homepage and dashboard). */
const INTRO_ROUTES = ["/", "/dashboard"];

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readNotificationIntroChoice(): NotificationIntroChoice | null {
  const store = storage();
  if (!store) return null;
  try {
    const value = store.getItem(NOTIFICATION_INTRO_KEY);
    return value === "enabled" || value === "later" ? value : null;
  } catch {
    return null;
  }
}

export function saveNotificationIntroChoice(
  choice: NotificationIntroChoice
): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(NOTIFICATION_INTRO_KEY, choice);
  } catch {
    // Storage disabled (private mode / quota): the intro simply stays hidden
    // for this session instead of throwing.
  }
}

export type IntroVisibility = {
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  pathname: string;
  choice: NotificationIntroChoice | null;
  pushStatus: "loading" | "unsupported" | "unconfigured" | "denied" | "off" | "on";
  permission: NotificationPermission | "unsupported";
};

/**
 * True only when the customer has made no choice yet, the browser permission is
 * still undecided, and push is actually usable on this device.
 */
export function shouldShowNotificationIntro(state: IntroVisibility): boolean {
  if (state.isAuthLoading || !state.isAuthenticated) return false;
  if (!INTRO_ROUTES.includes(state.pathname)) return false;
  if (state.choice !== null) return false;
  if (state.pushStatus !== "off") return false;
  // `default` is the browser's undecided state. `denied` must never be
  // re-prompted, and `granted` needs no introduction.
  return state.permission === "default";
}
