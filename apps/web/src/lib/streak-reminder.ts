/**
 * Rappel de série (web) — notification à 20 h si la journée ne compte pas encore : ni séance,
 * ni mobilité, ni tâche cochée.
 * Ne fonctionne que si l'application est ouverte : sur Android, les rappels sont
 * programmés auprès du système (voir reminders.ts) et ce module ne fait rien.
 */
import { Capacitor } from '@capacitor/core';
import { STORAGE_KEYS, localIsoDay } from '@kinetic/core';
import type { StreakState } from '@kinetic/core';
import { getDeps } from '../deps';

const KEY_REMINDER_DATE = STORAGE_KEYS.REMINDER_DATE;

/** Millisecondes jusqu'à 20h00 aujourd'hui (négatif si déjà passé). */
function msUntil20h(): number {
  const now = new Date();
  const target = new Date(now);
  target.setHours(20, 0, 0, 0);
  return target.getTime() - now.getTime();
}

async function shouldRemind(): Promise<boolean> {
  try {
    const deps = await getDeps();
    if ((await deps.storage.get(STORAGE_KEYS.DEMO_MANIFEST)) !== null) return false;
    const today = localIsoDay();
    if ((await deps.storage.get<string>(KEY_REMINDER_DATE)) === today) return false;
    const streak = await deps.storage.get<StreakState>(STORAGE_KEYS.STREAK);
    return streak?.lastActiveDate !== today;
  } catch {
    return false;
  }
}

async function markReminderSentToday(): Promise<void> {
  try {
    const deps = await getDeps();
    await deps.storage.set(KEY_REMINDER_DATE, localIsoDay());
  } catch {
    /* non-critical */
  }
}

function sendStreakNotificationWeb(): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  new Notification('Ta série de jours', {
    body: 'Une séance, un peu de mobilité ou une tâche suffit avant minuit.',
    icon: '/icons/icon-96.png',
    tag: 'streak-reminder',
    requireInteraction: false,
  });
}

export function scheduleStreakReminder(): void {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;

  const delay = msUntil20h();
  if (delay < 0 || delay > 12 * 60 * 60 * 1000) return;

  setTimeout(async () => {
    const remind = await shouldRemind();
    if (!remind) return;

    sendStreakNotificationWeb();
    // Only record "reminded today" after the notification was actually sent
    await markReminderSentToday();
  }, delay);
}
