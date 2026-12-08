/**
 * The Pill Reminder alarm player.
 *
 * One alarm at a time, owned by this module rather than by a React effect: the
 * sound must survive re-renders, route changes and query updates, and it must
 * keep ringing until the customer chooses Taken, Snooze, Skip or Stop.
 *
 * `HTMLAudioElement.loop` alone is not enough. Chrome on Android (and Safari)
 * can end a looping element at the file boundary, or pause it when the page
 * loses audio focus, is hidden, or the device screen turns off. So the alarm:
 *   - restarts from the `ended` event instead of trusting the loop flag alone,
 *   - re-arms a short watchdog that resumes playback if the element goes quiet,
 *   - resumes when the app becomes visible again (screen unlock / app switch),
 *   - treats a blocked autoplay as a state the customer can release with a tap.
 *
 * None of this can play audio while the browser page itself is gone: a PWA has
 * no background service that may hold a media stream. That limit is real and is
 * reported to the customer, never faked with repeated notifications.
 */

export interface StartPillAlarmOptions {
  /** Identifies the reminder + dose, so the same alarm is never doubled. */
  key: string;
  /** Built-in tone path or a signed URL for the customer's uploaded audio. */
  src: string;
  /** Autoplay was refused; the page must offer a tap-to-start control. */
  onBlocked?: () => void;
  /** The alarm is actually audible right now. */
  onPlaying?: () => void;
}

interface ActiveAlarm {
  key: string;
  src: string;
  audio: HTMLAudioElement;
  release: () => void;
}

let active: ActiveAlarm | null = null;

/** Watchdog period: cheap, and short enough that a stall is not heard. */
const WATCHDOG_MS = 1000;
/** Grace period before a `pause` (focus loss, OS interruption) is undone. */
const RESUME_DELAY_MS = 300;

/** The reminder whose alarm is ringing right now, if any. */
export function activePillAlarmKey(): string | null {
  return active?.key ?? null;
}

/**
 * Start ringing `src` for `key`. A different reminder replaces the current
 * alarm (two alarms must never overlap); the same reminder and sound are left
 * alone so a re-render cannot restart the tone.
 */
export function startPillAlarm({ key, src, onBlocked, onPlaying }: StartPillAlarmOptions): void {
  if (active && active.key === key && active.src === src) return;
  stopPillAlarm();

  const audio = new Audio();
  audio.preload = "auto";
  audio.loop = true;
  audio.volume = 0.9;
  audio.src = src;

  let released = false;
  let resumeTimer: number | null = null;

  const clearResumeTimer = () => {
    if (resumeTimer !== null) {
      window.clearTimeout(resumeTimer);
      resumeTimer = null;
    }
  };

  const play = () => {
    if (released) return;
    const started = audio.play();
    if (started && typeof started.then === "function") {
      started
        .then(() => {
          if (!released) onPlaying?.();
        })
        .catch(() => {
          // Autoplay policy or a lost audio focus: the sheet offers a tap.
          if (!released) onBlocked?.();
        });
    }
  };

  /** Restart from the top: this is what keeps the alarm going past its end. */
  const restart = () => {
    if (released) return;
    try {
      audio.currentTime = 0;
    } catch {
      // Some formats refuse a seek; playing again from anywhere is fine.
    }
    play();
  };

  const onEnded = () => restart();
  const onPause = () => {
    // Every pause while the alarm is still active is unintended: the customer
    // has not chosen an action, so keep the alarm alive.
    if (released) return;
    clearResumeTimer();
    resumeTimer = window.setTimeout(restart, RESUME_DELAY_MS);
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") restart();
  };
  const onError = () => {
    if (!released) onBlocked?.();
  };

  audio.addEventListener("ended", onEnded);
  audio.addEventListener("pause", onPause);
  audio.addEventListener("stalled", onEnded);
  audio.addEventListener("error", onError);
  document.addEventListener("visibilitychange", onVisible);

  const watchdog = window.setInterval(() => {
    if (released) return;
    if (audio.paused || audio.ended || audio.readyState === 0) restart();
  }, WATCHDOG_MS);

  const release = () => {
    released = true;
    window.clearInterval(watchdog);
    clearResumeTimer();
    document.removeEventListener("visibilitychange", onVisible);
    audio.removeEventListener("ended", onEnded);
    audio.removeEventListener("pause", onPause);
    audio.removeEventListener("stalled", onEnded);
    audio.removeEventListener("error", onError);
    audio.pause();
    audio.removeAttribute("src");
  };

  active = { key, src, audio, release };
  play();
}

/** Stop the ringing alarm. Omit `key` to stop whatever is ringing. */
export function stopPillAlarm(key?: string): void {
  if (!active) return;
  if (key !== undefined && active.key !== key) return;
  const { release } = active;
  active = null;
  release();
}

/** Retry a blocked alarm (the "Play ringtone" button). */
export async function resumePillAlarm(): Promise<boolean> {
  if (!active) return false;
  try {
    await active.audio.play();
    return true;
  } catch {
    return false;
  }
}
