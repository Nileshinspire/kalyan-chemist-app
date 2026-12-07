import { beforeEach, describe, expect, it } from "vitest";
import {
  NOTIFICATION_INTRO_KEY,
  readNotificationIntroChoice,
  saveNotificationIntroChoice,
  shouldShowNotificationIntro,
} from "@/lib/notificationIntro";

const base = {
  isAuthenticated: true,
  isAuthLoading: false,
  pathname: "/dashboard",
  choice: null,
  pushStatus: "off" as const,
  permission: "default" as NotificationPermission,
};

describe("notification introduction", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("shows once for a signed-in customer with an undecided permission", () => {
    expect(shouldShowNotificationIntro(base)).toBe(true);
    expect(shouldShowNotificationIntro({ ...base, pathname: "/" })).toBe(true);
  });

  it("never shows for guests or while auth is loading", () => {
    expect(
      shouldShowNotificationIntro({ ...base, isAuthenticated: false })
    ).toBe(false);
    expect(shouldShowNotificationIntro({ ...base, isAuthLoading: true })).toBe(
      false
    );
  });

  it("stays on the homepage/dashboard only", () => {
    expect(shouldShowNotificationIntro({ ...base, pathname: "/orders" })).toBe(
      false
    );
  });

  it("does not repeat after Maybe Later or Enable", () => {
    expect(shouldShowNotificationIntro({ ...base, choice: "later" })).toBe(
      false
    );
    expect(
      shouldShowNotificationIntro({ ...base, choice: "enabled" })
    ).toBe(false);
  });

  it("does not show when permission is already granted or denied", () => {
    expect(
      shouldShowNotificationIntro({ ...base, permission: "granted" })
    ).toBe(false);
    expect(shouldShowNotificationIntro({ ...base, permission: "denied" })).toBe(
      false
    );
  });

  it("does not show when push is unavailable or already active", () => {
    for (const pushStatus of [
      "loading",
      "unsupported",
      "unconfigured",
      "denied",
      "on",
    ] as const) {
      expect(shouldShowNotificationIntro({ ...base, pushStatus })).toBe(false);
    }
  });

  it("persists the customer's choice", () => {
    expect(readNotificationIntroChoice()).toBeNull();
    saveNotificationIntroChoice("later");
    expect(readNotificationIntroChoice()).toBe("later");
    saveNotificationIntroChoice("enabled");
    expect(readNotificationIntroChoice()).toBe("enabled");
    expect(window.localStorage.getItem(NOTIFICATION_INTRO_KEY)).toBe("enabled");
  });
});
