# Pill Reminder — PWA today, native Android later

This document records what the Kalyan Chemist Pill Reminder does today in the
PWA, and the contract the future native Android app must reuse. No native app
is built or planned in this repository yet.

## What the PWA supports now

| Capability | PWA (current) |
| --- | --- |
| Scheduled dose detection | Exact `scheduler.runAt` per dose (`pillReminders.fireDoseNow`) + every-minute cron safety net; `lastNotifiedSlot` guard; 90-minute due window; one missed-dose report up to 6 h late |
| Real background push | Web Push (VAPID + `aes128gcm`), shared `pushDelivery` worker |
| Push while tab closed | Yes, on browsers whose push service supports it (Chrome/Edge/Android; iOS 16.4+ only for a Home Screen installed PWA) |
| Ringtone selection | Nine bundled WAV tones (8 s, seamlessly loopable), per medicine |
| Custom music upload | MP3/M4A/WAV/OGG up to 2 MB in Convex file storage, private to the owner |
| Alarm playback (app open) | Rings continuously until Taken / Snooze / Skip / Stop. `src/lib/pillAlarm.ts` owns one audio element per reminder, restarts it at every file boundary, re-arms a 1 s watchdog and resumes after an unintended pause or when the app becomes visible again |
| Custom music playback | Only while a page is open. A closed app or the OS shade uses the system notification sound; no website can replace it |
| Action buttons | `Taken`, `Snooze 10m`, `Stop` on the notification (Android Chrome); the in-app sheet offers Taken / Snooze 10 / Snooze 30 / Skip / Stop, and refuses to close on an outside tap or Back key |
| Snooze persistence | `pill_reminder_snoozes` row + exact `scheduler.runAfter`, with the cron as fallback |
| Timezone changes | Times are stored as local `HH:MM` plus the reminder's UTC offset; slots are recomputed from that offset, so travel does not shift the schedule |

## Data contract for the native app

All of this already exists in `src/convex/schema.ts`:

- `pill_reminders` — `userId`, optional `memberId`, `medicineName`,
  `doctorSchedule`, `times[]` (local `HH:MM`), `startDate`, `endDate`,
  `timezoneOffsetMinutes`, `isActive`, `notes`, `lastNotifiedSlot`,
  `ringtoneId`, `ringtoneAudioFileId` (Convex storage), `ringtoneAudioFileName`,
  `ringtoneAudioMimeType`.
- `pill_reminder_events` — one Taken/Skipped row per `reminderId` + `scheduledFor`.
- `pill_reminder_snoozes` — `originalSlot`, `snoozedUntil`, `status`
  (`pending` / `fired` / `cancelled`).
- `push_subscriptions` — device registry shared with order and campaign push.

The native client should read schedules from `pillReminders.list`, record
actions through `pillReminders.recordDose` / `snoozeDose`, and fetch the sound
through `pillReminders.ringtoneFor` (owner-only, returns a signed URL for an
uploaded file).

## What native Android adds, and what it needs

- **Exact alarms** — `AlarmManager.setAlarmClock()` (or
  `setExactAndAllowWhileIdle`) with a user-visible alarm clock. Android 12+
  needs `SCHEDULE_EXACT_ALARM` / `USE_EXACT_ALARM`; Android 13+ needs
  `POST_NOTIFICATIONS` at runtime. The Play policy for exact alarms must be
  respected (alarm clock/reminder use case).
- **Full-screen / lock-screen alarm** — a foreground service with a
  `MediaPlayer` and an `AlarmManager` broadcast receiver can ring with the
  selected sound on the lock screen. The uploaded file must be downloaded and
  cached locally (the Convex URL is a signed, expiring link).
- **Background ringing** — the current PWA can only show a notification when
  closed; a native foreground service is what allows a ringing alarm.
- **Stop / Snooze from the lock screen** — notification actions map to the same
  `recordDose` / `snoozeDose` mutations the PWA uses.
- **Reboot recovery** — reschedule every active reminder (and pending snooze)
  from `BOOT_COMPLETED`; the backend rows are the source of truth.
- **Schedule edits and timezone changes** — listen to
  `ACTION_TIMEZONE_CHANGED` / `ACTION_TIME_CHANGED` and recompute the next alarm
  from `times` + `timezoneOffsetMinutes`; the web client already validates and
  normalises the same values.

## Deliberate limits of the current build

- Notification "delivered" counts mean the push service accepted the message,
  never that the device displayed it.
- Custom audio cannot ring from the notification shade; only the system sound
  plays there.
- A browser page that is hidden, backgrounded, closed or behind a locked screen
  has no guaranteed audio: Android and iOS may pause or drop media playback, and
  a Web Push cannot start a page. The app therefore rings continuously only
  while its page is alive; otherwise the notification is the alert. No website
  can turn a system notification into a repeating alarm.
- iOS custom sounds would require a native app with bundled sound files.
