/**
 * Page Séances — menus contextuels (appui long).
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { newId, nowIso, ringPct } from './shared';
import { type ContextMenuRequest } from '../../lib/context-menu';
import { cancelRestAlert, scheduleRestAlert } from '../../lib/training/rest-alert';
import { getDeps } from '../../deps';
import { hapticHeavy, hapticLight, hapticMedium } from '../../lib/haptics';
import { notify } from '../../lib/notify';
import { notifyWriteFailed } from '../../lib/write-errors';
import { plural } from '../../lib/plural';
import { saveTemplates } from '../../lib/training/storage';
import { sessionFromPast, withDuplicatedTemplate } from '../../lib/training/duplicate';

export interface ContextMenuSlice {
  sessionMenu(this: SeancesPage, menu: ContextMenuRequest, id: string): void;
  templateMenu(this: SeancesPage, menu: ContextMenuRequest, id: string): void;
  duplicateSession(this: SeancesPage, id: string): void;
  duplicateTemplate(this: SeancesPage, id: string): Promise<void>;
  elapsedSec(this: SeancesPage): number;
  elapsedLabel(this: SeancesPage): string;
  restRemainingSec(this: SeancesPage): number;
  restLabel(this: SeancesPage): string;
  coachSummary(this: SeancesPage, exerciseId: string): string;
  restRingStyle(this: SeancesPage): string;
  restEnding(this: SeancesPage): boolean;
  startRest(this: SeancesPage, quiet?: boolean): void;
  _scheduleRestEndCallback(this: SeancesPage, sec: number, native?: boolean): void;
  _clearRestTimers(this: SeancesPage): void;
  _restExerciseName(this: SeancesPage): string;
  stopRest(this: SeancesPage): void;
  skipRest(this: SeancesPage): void;
  addRestSec(this: SeancesPage, delta: number): void;
  pickRestPreset(this: SeancesPage, sec: number): void;
  applyCoach(this: SeancesPage, exerciseId: string): void;
}

export function contextMenuSlice(): ContextMenuSlice {
  return {
    // ─── Menus contextuels (appui long, lib/context-menu.ts) ────────────────

    /** Séance de l'historique : Dupliquer / Partager en image / Supprimer. */
    sessionMenu(menu: ContextMenuRequest, id: string): void {
      menu.show([
        { label: 'Dupliquer', icon: 'copy', run: () => this.duplicateSession(id) },
        { label: 'Partager en image', icon: 'share', run: () => this.openShareCard(id) },
        {
          label: 'Supprimer',
          icon: 'trash',
          danger: true,
          confirm: 'Supprimer la séance',
          run: () => this.deleteSession(id),
        },
      ]);
    },

    /** Modèle : Modifier / Dupliquer / Supprimer. */
    templateMenu(menu: ContextMenuRequest, id: string): void {
      menu.show([
        { label: 'Modifier', icon: 'edit', run: () => this.editTemplate(id) },
        { label: 'Dupliquer', icon: 'copy', run: () => this.duplicateTemplate(id) },
        { label: 'Évolution', icon: 'chart', run: () => this.showTemplateProgress(id) },
        {
          label: 'Supprimer',
          icon: 'trash',
          danger: true,
          confirm: 'Supprimer le modèle',
          run: () => this.deleteTemplate(id),
        },
      ]);
    },

    /** Relance une séance passée (mêmes exercices, séries vides). */
    duplicateSession(id: string): void {
      const past = this.sessions.find((s) => s.id === id);
      if (!past) return;
      if (this.currentSession) {
        notify('info', "Termine d'abord la séance en cours.");
        return;
      }
      this.currentSession = this._withTargets(sessionFromPast(past, newId(), nowIso()));
      this.expandedSessionId = null;
      this._revealCurrentSession();
      notify(
        'success',
        `Séance dupliquée : ${plural(past.entries.length, 'exercice chargé', 'exercices chargés')}.`,
      );
    },

    async duplicateTemplate(id: string): Promise<void> {
      const previous = this.templates;
      this.templates = withDuplicatedTemplate(previous, id, newId(), nowIso());
      try {
        const deps = await getDeps();
        await saveTemplates(deps.storage, this.templates);
      } catch (err) {
        this.templates = previous;
        notifyWriteFailed('le modèle dupliqué', err);
      }
    },

    elapsedSec(): number {
      if (!this.currentSession) return 0;
      const start = Date.parse(this.currentSession.startedAt);
      return Number.isFinite(start) ? Math.max(0, Math.floor((this.nowMs - start) / 1000)) : 0;
    },

    elapsedLabel(): string {
      const sec = this.elapsedSec();
      return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    },

    restRemainingSec(): number {
      return this.restEndsAtMs
        ? Math.max(0, Math.ceil((this.restEndsAtMs - this.nowMs) / 1000))
        : 0;
    },

    restLabel(): string {
      const sec = this.restRemainingSec();
      if (!sec) return '';
      return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    },

    /** Résumé d'une ligne du conseil : « 62,5 kg × 9 · RPE 8 » (visible replié). */
    coachSummary(exerciseId: string): string {
      const a = this.coachAdvice(exerciseId) as
        | { weightKg?: number; reps?: number; rpe?: number }
        | null
        | undefined;
      if (!a || !a.weightKg || !a.reps) return 'Voir le conseil';
      const kg = a.weightKg.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
      return `${kg} kg × ${a.reps}${a.rpe ? ` · RPE ${a.rpe}` : ''}`;
    },

    /** Anneau du repos : part restante, se vide jusqu'à zéro (style CSP « --p: N »). */
    restRingStyle(): string {
      return `--p: ${ringPct(this.restRemainingSec(), Math.max(1, this.restTotalSec))}`;
    },

    /** Dernières secondes du repos : l'anneau et le chiffre passent en couleur d'alerte. */
    restEnding(): boolean {
      return this.restRemainingSec() <= 5;
    },

    /** `quiet` : déjà signalé par une vibration (série validée), pas de seconde secousse. */
    startRest(quiet = false): void {
      const sec = Math.max(15, Math.min(600, Math.floor(Number(this.restPresetSec)) || 90));
      this.restPresetSec = sec;
      this.restTotalSec = sec;
      this.restEndsAtMs = this.nowMs + sec * 1000;
      this.fullscreenRest = true;
      if (quiet !== true) hapticMedium();
      this._scheduleRestEndCallback(sec);
    },

    /**
     * (Re)programme le callback de fin de repos. Extrait pour pouvoir
     * être appelé depuis addRestSec() qui modifie restEndsAtMs en cours.
     */
    _scheduleRestEndCallback(sec: number, native = true): void {
      this._clearRestTimers();
      const ms = Math.max(0, sec * 1000);
      // Application : alerte système à l'heure de fin, pour le téléphone verrouillé.
      if (native) void scheduleRestAlert(Date.now() + ms, this._restExerciseName());
      // Au premier plan, l'écran prend le relais : l'alerte système ferait doublon.
      this._restAlertTimer = setTimeout(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          void cancelRestAlert();
        }
      }, ms - 1500);
      const fire = (): void => {
        hapticHeavy();
        this.fullscreenRest = false;
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification('Repos terminé !', {
              body: 'Prêt pour la série suivante',
              icon: '/icons/icon-96.png',
              tag: 'rest',
            });
          } catch {
            /* noop */
          }
        }
      };
      this._restNotifTimer = setTimeout(fire, ms);
    },

    _clearRestTimers(): void {
      if (this._restNotifTimer) clearTimeout(this._restNotifTimer);
      if (this._restAlertTimer) clearTimeout(this._restAlertTimer);
      this._restNotifTimer = null;
      this._restAlertTimer = null;
    },

    /** Exercice dont la saisie est ouverte (nom affiché dans l'alerte de fin de repos). */
    _restExerciseName(): string {
      const entry = this.currentEntries.find((e) => this.isActiveEntry(e.exerciseId));
      return entry ? this.exerciseName(entry.exerciseId) : '';
    },

    stopRest(): void {
      this.restEndsAtMs = 0;
      this.fullscreenRest = false;
      this._clearRestTimers();
      void cancelRestAlert();
    },

    /** Termine immédiatement le repos (déclenche le retour à l'action). */
    skipRest(): void {
      this.stopRest();
      hapticMedium();
    },

    /** Ajoute (ou retire) des secondes au repos en cours. Borné à [5s, 10min]. */
    addRestSec(delta: number): void {
      if (this.restEndsAtMs <= 0) return;
      const remaining = Math.max(0, Math.ceil((this.restEndsAtMs - this.nowMs) / 1000));
      const next = Math.max(5, Math.min(600, remaining + delta));
      this.restEndsAtMs = this.nowMs + next * 1000;
      if (next > this.restTotalSec) this.restTotalSec = next;
      this._scheduleRestEndCallback(next);
      hapticLight();
    },

    pickRestPreset(sec: number): void {
      this.restPresetSec = sec;
      this.showRestPresets = false;
    },

    /** « Appliquer » : la cible du coach remplit la saisie. */
    applyCoach(exerciseId: string): void {
      const c = this.coachAdvice(exerciseId);
      if (!c) return;
      this.draft.weightKg = c.weightKg;
      this.draft.reps = c.reps;
      this.draft.rpe = c.rpe;
    },
  };
}
