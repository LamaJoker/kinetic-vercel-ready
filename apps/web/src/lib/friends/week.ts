/**
 * Défi de la semaine (page Amis) : mes séances de la semaine, lues sur l'appareil, et
 * libellés du classement. Le calcul est dans @kinetic/core (friends-week.domain).
 */
import {
  buildSharedSession,
  formatTonnage,
  weekStart,
  type WeekBoard,
  type WeekMySession,
} from '@kinetic/core';
import { getDeps } from '../../deps';
import { loadSessions } from '../training/storage';

/** Mes séances depuis lundi, avec leur tonnage (même calcul que les séances publiées). */
export async function readMyWeekSessions(now: Date): Promise<WeekMySession[]> {
  const { storage } = await getDeps();
  const from = weekStart(now).getTime();
  const out: WeekMySession[] = [];
  for (const s of await loadSessions(storage)) {
    if (!(Date.parse(s.startedAt) >= from)) continue;
    out.push({
      startedAt: s.startedAt,
      tonnageKg: buildSharedSession(s, [], [], now)?.tonnageKg ?? 0,
    });
  }
  return out;
}

/** « 3 séances · 12,4 t » / « Aucune séance ». */
export function weekRowLabel(sessions: number, tonnageKg: number): string {
  if (sessions === 0) return 'Aucune séance';
  const count = `${sessions} séance${sessions > 1 ? 's' : ''}`;
  return tonnageKg > 0 ? `${count} · ${formatTonnage(tonnageKg)}` : count;
}

/** Sous-titre : « Le plus de séances · encore 3 jours » (+ amis non classés). */
export function weekSubtitle(board: WeekBoard): string {
  const left = board.daysLeft === 1 ? 'dernier jour' : `encore ${board.daysLeft} jours`;
  const n = board.hidden;
  const hidden =
    n === 0
      ? ''
      : n === 1
        ? ' · 1 ami ne partage pas ses séances'
        : ` · ${n} amis ne partagent pas leurs séances`;
  return `Le plus de séances depuis lundi · ${left}${hidden}`;
}
