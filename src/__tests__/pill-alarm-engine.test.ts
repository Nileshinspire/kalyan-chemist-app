import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activePillAlarmKey,
  resumePillAlarm,
  startPillAlarm,
  stopPillAlarm,
} from "@/lib/pillAlarm";

/**
 * The alarm must keep ringing by itself. These tests drive the engine with a
 * fake audio element to prove it restarts at every file boundary, recovers from
 * an unintended pause, and stops only when the customer acts.
 */
let blockNextPlay = false;

class FakeAudio extends EventTarget {
  static instances: FakeAudio[] = [];

  src = "";
  loop = false;
  volume = 1;
  preload = "";
  currentTime = 0;
  readyState = 4;
  paused = true;
  ended = false;
  play = vi.fn(async () => {
    if (blockNextPlay) {
      blockNextPlay = false;
      const blocked = new Error("NotAllowedError");
      blocked.name = "NotAllowedError";
      throw blocked;
    }
    this.paused = false;
    this.ended = false;
  });
  pause = vi.fn(() => {
    if (!this.paused) {
      this.paused = true;
      this.dispatchEvent(new Event("pause"));
    }
  });
  removeAttribute = vi.fn();

  constructor() {
    super();
    FakeAudio.instances.push(this);
  }
}

function start(options: Partial<Parameters<typeof startPillAlarm>[0]> = {}) {
  startPillAlarm({ key: "reminder:dose", src: "/audio/ringtones/classic.wav", ...options });
  return FakeAudio.instances[FakeAudio.instances.length - 1];
}

beforeEach(() => {
  blockNextPlay = false;
  FakeAudio.instances = [];
  vi.useFakeTimers();
  vi.stubGlobal("Audio", FakeAudio);
});

afterEach(() => {
  stopPillAlarm();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("pill alarm engine", () => {
  it("starts a looping audio element for the reminder", () => {
    const audio = start();
    expect(audio.loop).toBe(true);
    expect(audio.src).toBe("/audio/ringtones/classic.wav");
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(activePillAlarmKey()).toBe("reminder:dose");
  });

  it("restarts the tone when the file ends, so the alarm does not stop", () => {
    const audio = start();
    audio.paused = true;
    audio.ended = true;
    audio.dispatchEvent(new Event("ended"));
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.currentTime).toBe(0);
  });

  it("resumes after an unintended pause (lost audio focus, hidden page)", () => {
    const audio = start();
    audio.paused = true;
    audio.dispatchEvent(new Event("pause"));
    expect(audio.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(400);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it("keeps the watchdog recovering a stalled element", () => {
    const audio = start();
    audio.paused = true; // e.g. the platform silently suspended playback
    vi.advanceTimersByTime(1100);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it("stops for good once the customer handles the dose", () => {
    const audio = start();
    stopPillAlarm("reminder:dose");
    expect(audio.pause).toHaveBeenCalled();
    expect(activePillAlarmKey()).toBeNull();

    audio.dispatchEvent(new Event("ended"));
    audio.dispatchEvent(new Event("pause"));
    vi.advanceTimersByTime(2000);
    expect(audio.play).toHaveBeenCalledTimes(1);
  });

  it("never creates two audio instances for the same reminder", () => {
    start();
    start();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].play).toHaveBeenCalledTimes(1);
  });

  it("replaces the previous alarm when another reminder becomes due", () => {
    const first = start();
    start({ key: "other:dose" });
    expect(first.pause).toHaveBeenCalled();
    expect(activePillAlarmKey()).toBe("other:dose");
  });

  it("reports a blocked autoplay and can be released by a tap", async () => {
    blockNextPlay = true;
    const onBlocked = vi.fn();
    const audio = start({ onBlocked });
    await vi.waitFor(() => expect(onBlocked).toHaveBeenCalledTimes(1));
    await expect(resumePillAlarm()).resolves.toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });
});
