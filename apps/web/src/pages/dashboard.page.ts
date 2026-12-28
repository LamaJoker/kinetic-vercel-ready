/**
 * Composant Alpine pour la page dashboard.
 * Enregistré dans main.ts via Alpine.data('dashboard', dashboard).
 */
import Alpine from 'alpinejs';
import {
  HOME_CARDS,
  STORAGE_KEYS,
  hiddenHomeCardsLabel,
  muscleBalance,
  workSetsOf,
} from '@kinetic/core';
import type { BalanceReport, DayDecision, HomeCardId } from '@kinetic/core';
import { getHiddenHomeCards, homeTopPlace, keepHomeTop, toggleHomeCard } from '../lib/home-cards';
import { readDevice } from '../lib/device-store';
import { getDeps } from '../deps';
import type { WorkoutSession, Exercise } from '../lib/training/types';
import { loadSessions, loadExercises, loadTemplates } from '../lib/training/storage';
import {
  buildTrainingSnapshot,
  formatVolume,
  relativeDayLabel,
  toNext,
  type NextSession,
  type TrainingSnapshot,
} from '../lib/training/next-session';
import { navigate } from '../router';
import { spokenDay } from '../lib/new-day';
import { loadActiveSession } from '../lib/training/active-session';
import { hapticLight } from '../lib/haptics';
import { ric } from '../lib/performance';
import { plural } from '../lib/plural';
import { isNativeShell } from '../lib/platform';
import { pendingShare } from '../lib/shared-link';
import type { UpdateNotice } from '../lib/app-update';
import {
  loadChallengeCard,
  loadCoachCard,
  loadFriendsFeedCard,
  loadMuscleMap,
  loadStrengthGoals,
  loadWeekPlan,
  loadWellness,
} from '../lib/lazy-component';
import type { PlanTodayDetail } from '../components/week-plan';

const PATTERN_LABELS: Record<'push' | 'pull' | 'legs', string> = {
  push: 'pousser',
  pull: 'tirer',
  legs: 'jambes',
};

/** Visite guidée en attente (onboarding terminé ou relancée depuis le profil). */
function firstRunTourQueued(): boolean {
  const state = readDevice(STORAGE_KEYS.FIRST_RUN_TOUR);
  return state === 'pending' || state === 'replay';
}

/** Version de l'app pas encore marquée « nouveautés vues » sur cet appareil. */
function whatsNewPending(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.WHATS_NEW_SEEN) !== import.meta.env.VITE_APP_VERSION;
  } catch {
    return false;
  }
}

/** Pourcentage arrondi et borné à [0, 100] (anneaux de progression). */
/** Transmet au store des objectifs les séances prévues par le programme (0 = aucun). */
function usePlanTarget(total: number): void {
  const goals = Alpine.store('goals') as
    | { usePlanTarget?: (n: number) => Promise<void> }
    | undefined;
  void goals?.usePlanTarget?.(total)?.catch((err: unknown) => {
    console.warn('[dashboard] objectif du programme non enregistré :', err);
  });
}

export function ringPercent(value: number, total: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / total) * 100)));
}

/**
 * Carte « Fil des amis » : son module (lot « lib-friends ») n'est chargé qu'avec un compte
 * connecté (pas invité, pas de session expirée) et le réseau. La carte elle-même se masque
 * ensuite s'il n'y a ni profil social, ni ami, ni rien dans le fil.
 */
export function friendsCardWanted(
  auth: { user?: { id?: string } | null; sessionExpired?: boolean } | null | undefined,
  online: boolean,
): boolean {
  const id = auth?.user?.id;
  return online && !!id && id !== 'guest' && auth?.sessionExpired !== true;
}

export function dashboard() {
  return {
    /** App installée par fichier : version plus récente publiée (lib/app-update.ts). */
    update: null as UpdateNotice | null,
    greeting: '',
    todayLabel: '',
    balance: null as BalanceReport | null,

    _allSessions: [] as WorkoutSession[],
    /** Aperçu « carte des muscles » : exercices (muscles) et composant chargé à la demande. */
    mmExercises: [] as Exercise[],
    muscleMapReady: false,
    /** Aperçu de l'objectif de force le plus proche (seulement s'il y a des objectifs). */
    goalsReady: false,
    training: null as TrainingSnapshot | null,
    /** Un programme est suivi ; undefined : pas encore lu, ou illisible. */
    _followed: undefined as boolean | undefined,
    /** Planning de la semaine du programme suivi (components/week-plan.ts, à la demande). */
    weekPlanReady: false,
    /** Une séance non terminée est enregistrée : le bouton la reprend au lieu d'en démarrer une. */
    hasActiveSession: false,
    /** Nom de la séance en cours (affiché par la carte du jour à la place de la séance proposée). */
    activeSessionName: '',
    /** Forme du jour et eau (components/wellness.ts, à la demande). */
    wellnessReady: false,
    /** Coach du jour, dans la carte de la séance (components/coach-card.ts, à la demande). */
    coachReady: false,
    /** Décision du coach du jour (components/coach-card.ts), null tant qu'elle n'est pas lue. */
    day: null as DayDecision | null,
    /** Défi le plus proche (components/challenges.ts, à la demande). */
    challengeReady: false,
    /** Fil des amis (lib/friends/feed-card.ts, à la demande, compte connecté). */
    friendsReady: false,
    /** « Ton bilan de novembre est prêt » (début de mois), « Ton année 2026 » (fin d'année). */
    recapTeaser: null as { title: string; href: string } | null,
    /** Place du haut de page, tenue par la carte du jour tant que les données se lisent. */
    place: homeTopPlace(),
    // Alpine attache $refs et $nextTick : typage minimal
    $refs: undefined as Record<string, HTMLElement> | undefined,
    $nextTick: undefined as ((run: () => void) => void) | undefined,
    /** Feuille « Personnaliser l'accueil » et cartes masquées (lib/home-cards.ts). */
    customizeOpen: false,
    hiddenCards: [] as HomeCardId[],

    get homeCardRows(): { id: HomeCardId; title: string; hint: string; shown: boolean }[] {
      return HOME_CARDS.map((c) => ({ ...c, shown: !this.hiddenCards.includes(c.id) }));
    },
    get hiddenCardsLabel(): string {
      return hiddenHomeCardsLabel(this.hiddenCards);
    },
    openCustomize(): void {
      this.hiddenCards = getHiddenHomeCards();
      this.customizeOpen = true;
    },
    closeCustomize(): void {
      this.customizeOpen = false;
    },
    toggleCard(id: HomeCardId): void {
      this.hiddenCards = toggleHomeCard(id);
    },

    startLabel(): string {
      if (this.hasActiveSession) return 'Reprendre la séance';
      return this.lighterAdvised ? 'Commencer la séance allégée' : 'Commencer la séance';
    },

    /** Place du coach du jour dans la carte : dès la 2e séance, pas pendant une séance. */
    get coachWanted(): boolean {
      return !this.hasActiveSession && (this.training?.totalSessions ?? 0) > 0;
    },
    /** Le coach conseille une séance allégée : c'est ce que fait le bouton principal. */
    get lighterAdvised(): boolean {
      return this.coachWanted && this.day?.conseil === true && this.day.verdict === 'allegee';
    },
    onCoachDay(e: CustomEvent<DayDecision | null>): void {
      this.day = e.detail;
    },

    /** Titre de la carte du jour : la séance en cours, sinon la séance proposée. */
    get todayTitle(): string {
      if (this.hasActiveSession && this.activeSessionName) return this.activeSessionName;
      return this.training?.next?.name ?? '';
    },

    /** Petite ligne au-dessus du titre de la carte du jour. */
    get todayKicker(): string {
      if (this.hasActiveSession) return 'Séance en cours';
      const t = this.training;
      if (!t || t.totalSessions === 0) return 'Ta première séance';
      if (t.daysSinceLast === 0) return 'Déjà entraîné aujourd’hui — prochaine séance';
      return t.next?.when ? `Prochaine séance : ${t.next.when}` : 'Séance du jour';
    },

    /** « 3 exercices, 10 séries » (rien sous une séance en cours : le bouton dit « Reprendre »). */
    get nextDetail(): string {
      const n = this.training?.next;
      if (!n || this.hasActiveSession) return '';
      return `${plural(n.exerciseCount, 'exercice')}, ${plural(n.setCount, 'série')}`;
    },
    get warmupHref(): string {
      return `/mobilite?seance=${encodeURIComponent(this.training?.next?.templateId ?? '')}`;
    },

    /** « Push A, hier · 4,2 t · 52 min » */
    get lastDetail(): string {
      const l = this.training?.last;
      if (!l) return '';
      const when = relativeDayLabel(this.training?.daysSinceLast ?? null);
      const dur = l.durationMin ? ` · ${l.durationMin} min` : '';
      return `${l.name}, ${when} · ${formatVolume(l.volumeKg)}${dur}`;
    },

    /** Séances faites cette semaine (centre de l'anneau). */
    get weekCount(): number {
      return this.training?.week.count ?? 0;
    },

    /**
     * Objectif hebdomadaire de séances : celui du programme suivi s'il y en a un (4 prévues →
     * « /4 »), sinon le réglage (3 par défaut). Un seul compteur sur l'accueil.
     */
    get weekTarget(): number {
      const goals = Alpine.store('goals') as { sessionTarget?: number } | undefined;
      const t = Number(goals?.sessionTarget);
      return Number.isFinite(t) && t > 0 ? t : 3;
    },

    /** Sous le compteur : d'où vient l'objectif. */
    get weekTargetHint(): string {
      const goals = Alpine.store('goals') as { fromProgram?: boolean } | undefined;
      return goals?.fromProgram ? 'prévues par ton programme' : 'ton objectif';
    },

    /** « /3 » sous le compteur de l'anneau. */
    get weekTargetLabel(): string {
      return `/${this.weekTarget}`;
    },

    /** Part de l'objectif hebdomadaire atteinte, 0 à 100. */
    get weekPercent(): number {
      return ringPercent(this.weekCount, this.weekTarget);
    },

    /** Anneaux façon Apple Fitness : variable CSS --p lue par .k-ring-value. */
    get weekRingStyle(): string {
      return `--p: ${this.weekPercent}`;
    },

    get recoveryRingStyle(): string {
      const v = Alpine.store('vitalite') as { progress?: number } | undefined;
      return `--p: ${ringPercent(v?.progress ?? 0, 100)}`;
    },

    get xpRingStyle(): string {
      const x = Alpine.store('xp') as { progressPercent?: number } | undefined;
      return `--p: ${ringPercent(x?.progressPercent ?? 0, 100)}`;
    },

    /** « mardi 15 décembre : entraîné », lu par les lecteurs d'écran. */
    weekDayLabel(day: { iso: string; trained: boolean }): string {
      return spokenDay(new Date(`${day.iso}T12:00`)) + (day.trained ? ' : entraîné' : '');
    },

    weekDayClass(day: { trained: boolean; isToday: boolean; isFuture: boolean }): string {
      if (day.trained) return 'bg-kinetic-neon text-kinetic-on-accent font-bold';
      if (day.isToday) return 'ring-2 ring-inset ring-kinetic-neon text-white font-bold';
      return 'bg-white/5 text-gray-500';
    },

    /** Programme suivi : ses séances de la semaine deviennent l'objectif de l'accueil. */
    onPlanToday(e: CustomEvent<PlanTodayDetail>): void {
      if (e.detail) usePlanTarget(e.detail.total);
    },

    /** Démarre la séance proposée (même mécanisme que « Programme du jour »). */
    startToday(): void {
      const d = this.day;
      this._start(this.lighterAdvised && d ? (d.semaine ? 'semaine' : d.choix) : null);
    },
    /** « Garder la séance normale » : le coach ne repose pas la question en séance. */
    startNormal(): void {
      this._start('normal');
    },
    _start(choice: string | null): void {
      try {
        if (choice && !this.hasActiveSession)
          sessionStorage.setItem(STORAGE_KEYS.DAY_CHOICE, choice);
        else sessionStorage.removeItem(STORAGE_KEYS.DAY_CHOICE);
      } catch {
        /* sessionStorage indisponible : Séances repose la question */
      }
      this.startNextSession();
    },
    startNextSession(): void {
      const next = this.training?.next;
      if (!next || this.hasActiveSession) {
        hapticLight();
        navigate('/seances');
        return;
      }
      try {
        sessionStorage.setItem(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE, next.templateId);
      } catch {
        /* sessionStorage indisponible : on ouvre simplement la page séances */
      }
      hapticLight();
      navigate('/seances');
    },

    get balanceWarning(): string | null {
      const b = this.balance;
      if (!b || !b.reliable) return null;
      if (b.underWorked) {
        return `Volume "${PATTERN_LABELS[b.underWorked]}" très bas sur 4 semaines — pense à équilibrer.`;
      }
      if (b.overWorked) {
        return `Beaucoup de « ${PATTERN_LABELS[b.overWorked]} » : varie les mouvements pour rester équilibré.`;
      }
      return null;
    },

    async init(): Promise<void> {
      const hour = new Date().getHours();
      this.greeting = hour < 12 ? 'Bonjour' : hour < 18 ? 'Bon après-midi' : 'Bonsoir';
      this.todayLabel = new Date().toLocaleDateString('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
      // Profil › « Personnaliser l'accueil » : /?personnaliser=1 ouvre la feuille (paramètre retiré).
      if (new URLSearchParams(window.location.search).get('personnaliser') === '1') {
        try {
          window.history.replaceState(window.history.state, '', window.location.pathname);
        } catch {
          /* ignore */
        }
        this.openCustomize();
      }

      void loadWellness().then(
        () => {
          this.wellnessReady = true;
          // Puis le coach du jour (moteur chargé à la demande).
          void loadCoachCard().then(
            () => {
              this.coachReady = true;
            },
            (err: unknown) => console.warn('[dashboard] coach indisponible :', err),
          );
        },
        (err: unknown) => console.warn('[dashboard] forme du jour indisponible :', err),
      );

      try {
        const deps = await getDeps();

        const storage = deps.storage;

        void loadActiveSession(storage).then((snap) => {
          this.hasActiveSession = !!snap;
          this.activeSessionName = snap?.session.name ?? '';
        });

        // Avatar : initiale du prénom saisi dans le profil (même sans compte)
        void storage
          .get<{ displayName?: string }>(STORAGE_KEYS.PROFILE)
          .then((profile) => {
            const auth = Alpine.store('auth') as
              | { setProfileName?: (name: string | undefined) => void }
              | undefined;
            auth?.setProfileName?.(profile?.displayName);
          })
          .catch(() => undefined);

        // Premier écran : tout est lu en parallèle, puis la carte du jour.
        const [sessions, templates, planned] = await Promise.all([
          loadSessions(storage),
          loadTemplates(storage),
          this._loadPlanned(storage),
        ]);
        this._allSessions = sessions;
        const snapshot = buildTrainingSnapshot(sessions, templates);
        this.training = { ...snapshot, next: planned ?? snapshot.next };

        // Le reste arrive ensuite, sans retarder la carte du jour.
        this._loadMotivation();
        this._loadMuscleMapPreview(storage);
        void this._loadWeekPlan();
        void this._loadGoalsPreview(storage);
        // Équilibre pousser / tirer / jambes : calcul sur tout l'historique, en tâche de fond.
        ric(
          () => {
            void this._buildBalanceReport(sessions).then((b) => {
              this.balance = b;
            });
          },
          { timeout: 2000 },
        );
      } catch (err) {
        console.error('[dashboard] init failed:', err);
      }
      // Séance ou profil reçus : rien d'autre ne s'ouvre par-dessus, le reste au prochain passage.
      const busy = pendingShare() !== null;
      // Visite guidée après l'onboarding ou « Revoir la visite » (module chargé seulement alors).
      const tour = !busy && firstRunTourQueued();
      if (tour) {
        void import('../lib/first-run-tour')
          .then((m) => m.startFirstRunTourIfQueued())
          .catch((err: unknown) => console.warn('[dashboard] visite indisponible :', err));
      }
      // App installée (APK, IPA) : une version plus récente est-elle publiée ?
      if (isNativeShell()) {
        void import('../lib/app-update')
          .then((m) => m.checkAppUpdate())
          .then((notice) => {
            this.update = notice;
          })
          .catch((err: unknown) => console.warn('[dashboard] mise à jour inconnue :', err));
      }
      // Nouveautés après une mise à jour (module chargé seulement si la version a changé).
      if (!busy && whatsNewPending()) {
        void import('../lib/whats-new')
          .then((m) => m.showWhatsNewIfNeeded(tour))
          .catch((err: unknown) => console.warn('[dashboard] nouveautés indisponibles :', err));
      }
    },

    /** « Plus tard » sur la carte de mise à jour : revient dans 3 jours. Noté avant qu'elle parte. */
    async snoozeUpdate(): Promise<void> {
      (await import('../lib/app-update')).snoozeAppUpdate();
      this.update = null;
    },

    /**
     * Après le premier affichage : défi le plus proche (dès une séance) et, les
     * 3 premiers jours du mois, la carte du bilan du mois écoulé (recap.domain
     * chargé seulement ces jours-là). Le haut de page est alors entier : sa place se retient.
     */
    _loadMotivation(): void {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      if (
        friendsCardWanted(Alpine.store('auth') as Parameters<typeof friendsCardWanted>[0], online)
      )
        void loadFriendsFeedCard().then(
          () => {
            this.friendsReady = true;
          },
          (err: unknown) => console.warn('[dashboard] fil des amis indisponible :', err),
        );
      if (this._allSessions.length > 0) {
        void loadChallengeCard().then(
          () => {
            this.challengeReady = true;
          },
          (err: unknown) => console.warn('[dashboard] défis indisponibles :', err),
        );
      }
      // Premiers jours du mois, et fin d'année (20 décembre - 10 janvier).
      const [month, day] = [new Date().getMonth(), new Date().getDate()];
      const due = day <= 3 || (month === 11 && day >= 20) || (month === 0 && day <= 10);
      void (due ? import('../lib/recap-teaser') : Promise.resolve(null))
        .then((m) => {
          this.recapTeaser = m && m.recapTeaser(new Date(), this._allSessions);
        })
        .catch((err: unknown) => console.warn('[dashboard] bilan indisponible :', err))
        .then(() => {
          this.place = '';
          this.$nextTick?.(() => {
            const height = this.$refs?.top?.offsetHeight;
            if (height) keepHomeTop(height); // rien : la page a été quittée entre-temps
          });
        });
    },

    /** Planning de la semaine, seulement si un programme est suivi. */
    async _loadWeekPlan(): Promise<void> {
      if (this._followed === undefined) return;
      try {
        if (!this._followed) {
          usePlanTarget(0);
          return;
        }
        await loadWeekPlan();
        this.weekPlanReady = true;
      } catch (err) {
        console.warn('[dashboard] planning indisponible :', err);
      }
    },

    /** Programme suivi : sa séance du jour, sinon la prochaine. Sans programme, rien à charger. */
    async _loadPlanned(storage: Parameters<typeof loadExercises>[0]): Promise<NextSession | null> {
      try {
        const [split, catalog] = await Promise.all([
          storage.get(STORAGE_KEYS.PROGRAM_ACTIVE),
          storage.get(STORAGE_KEYS.ACTIVE_PROGRAM),
        ]);
        this._followed = !!(split || catalog);
        if (!this._followed) return null;
        const { programSession } = await import('../lib/today-session');
        const day = await programSession(storage);
        return day && { ...toNext(day.session, 'program'), when: day.when };
      } catch (err) {
        console.warn('[dashboard] programme illisible :', err);
        return null;
      }
    },

    /**
     * Aperçu de la carte des muscles : seulement s'il y a eu une séance sur
     * 7 jours, et après le premier affichage (import() en tâche de fond).
     */
    _loadMuscleMapPreview(storage: Parameters<typeof loadExercises>[0]): void {
      const since = Date.now() - 7 * 86_400_000;
      if (!this._allSessions.some((s) => Date.parse(s.startedAt) >= since)) return;
      void Promise.all([loadExercises(storage), loadMuscleMap()])
        .then(([exercises]) => {
          this.mmExercises = exercises;
          this.muscleMapReady = true;
        })
        .catch((err: unknown) =>
          console.warn('[dashboard] aperçu des muscles indisponible :', err),
        );
    },

    /** Aperçu de l'objectif de force le plus proche, seulement s'il y a des objectifs. */
    async _loadGoalsPreview(storage: Parameters<typeof loadExercises>[0]): Promise<void> {
      try {
        const goals = await storage.get<unknown[]>(STORAGE_KEYS.STRENGTH_GOALS);
        if (!Array.isArray(goals) || goals.length === 0) return;
        await loadStrengthGoals();
        this.goalsReady = true;
      } catch (err) {
        console.warn('[dashboard] objectifs indisponibles :', err);
      }
    },

    async _buildBalanceReport(sessions: WorkoutSession[]): Promise<BalanceReport | null> {
      try {
        const deps = await getDeps();
        const exercises = await loadExercises(deps.storage);
        const musclesById = new Map(exercises.map((e: Exercise) => [e.id, e.muscles]));
        const sets = sessions.flatMap((s) =>
          s.entries.flatMap((entry) =>
            workSetsOf(entry.sets).map((set) => ({
              muscles: musclesById.get(entry.exerciseId) ?? [],
              performedAt: set.performedAt,
            })),
          ),
        );
        return muscleBalance(sets);
      } catch (err) {
        console.warn('[dashboard] _buildBalanceReport failed:', err);
        return null;
      }
    },
  };
}
