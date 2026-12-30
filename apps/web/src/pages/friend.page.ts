/**
 * Profil d'un ami (/ami?id=…) : pseudo, avatar, série, séances et tonnage du mois,
 * records récents, dernières séances avec 💪 — seulement ce qu'il a choisi de partager.
 * Retirer l'ami (avec confirmation) efface le partage dans les deux sens.
 */
import {
  formatSessionMinutes,
  formatSharedRecord,
  formatSharedSet,
  formatTonnage,
  friendDayLabel,
  safeAvatarColor,
  type SharedExercise,
  type SharedRecord,
} from '@kinetic/core';
import {
  FriendsError,
  friendsErrorMessage,
  type FriendProfile,
  type FriendsRemote,
  type SharedSessionView,
} from '../lib/friends/client';
import { friendsRemote } from '../lib/friends/client';
import { hapticSuccess, hapticTap } from '../lib/haptics';
import { notify } from '../lib/notify';
import { plural } from '../lib/plural';
import { friendPhotos } from '../lib/friends/photo';
import { react as reactTo, reactionButtons, type ReactionButton } from '../lib/friends/reactions';

export type FriendStatus = 'loading' | 'guest' | 'ready' | 'forbidden' | 'error';

export interface FriendPageDeps {
  remote(): FriendsRemote | null;
  now(): Date;
  search(): string;
  go(path: string): void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const defaultDeps: FriendPageDeps = {
  remote: () => friendsRemote(),
  now: () => new Date(),
  search: () => (typeof window !== 'undefined' ? window.location.search : ''),
  // import() : le routeur reste dans le lot de démarrage (FRIENDS_MODULES, vite.config.ts).
  go: (path) => void import('../router').then((m) => m.navigate(path)),
};

/** Identifiant d'ami lu dans `?id=` (uuid), sinon null. */
export function friendIdFromSearch(search: string): string | null {
  const id = new URLSearchParams(search).get('id') ?? '';
  return UUID_RE.test(id) ? id.toLowerCase() : null;
}

export function friendPage(deps: FriendPageDeps = defaultDeps) {
  return {
    status: 'loading' as FriendStatus,
    errorText: '',
    friend: null as FriendProfile | null,
    /** Photo de l'ami, s'il la montre. */
    photo: '',
    busy: {} as Record<string, boolean>,
    showRemove: false,
    removing: false,
    _remote: null as FriendsRemote | null,
    _initRun: null as Promise<void> | null,
    _id: null as string | null,

    /**
     * Alpine appelle init() de lui-même (x-data). Rappelé pendant un chargement : le même est
     * partagé, chaque RPC ne part qu'une fois.
     */
    init(): Promise<void> {
      if (this._initRun) return this._initRun;
      const run = this._init().finally(() => {
        this._initRun = null;
      });
      this._initRun = run;
      return run;
    },

    async _init(): Promise<void> {
      this._remote = deps.remote();
      this._id = friendIdFromSearch(deps.search());
      if (!this._remote) {
        this.status = 'guest';
        return;
      }
      if (!this._id) {
        this.status = 'forbidden';
        return;
      }
      await this.load();
    },

    async load(): Promise<void> {
      if (!this._remote || !this._id) return;
      this.status = 'loading';
      try {
        const friend = await this._remote.friendProfile(this._id);
        this.friend = friend;
        this.status = 'ready';
        void friendPhotos(this._remote, [friend]).then((photos) => {
          this.photo = photos[friend.user_id] ?? '';
        });
      } catch (err) {
        const kind = err instanceof FriendsError ? err.kind : 'unknown';
        this.status = kind === 'auth' ? 'guest' : kind === 'forbidden' ? 'forbidden' : 'error';
        this.errorText = friendsErrorMessage(err);
      }
    },

    get handle(): string {
      return this.friend?.handle ?? '';
    },

    /** Rond de l'ami : la photo qu'il montre, sinon son emoji (x-emoji). */
    get face(): string {
      return this.photo || (this.friend?.avatar_emoji ?? '');
    },

    get avatarStyle(): string {
      return `background-color: ${safeAvatarColor(this.friend?.avatar_color)}`;
    },

    get sharesNothing(): boolean {
      return this.friend !== null && this.friend.visibility === 'none';
    },

    get hasStats(): boolean {
      return this.friend?.stats != null;
    },

    get sharesSessions(): boolean {
      return this.friend?.visibility === 'sessions';
    },

    get streakLabel(): string {
      return String(this.friend?.stats?.streak ?? 0);
    },

    get monthSessions(): string {
      return String(this.friend?.stats?.sessionsThisMonth ?? 0);
    },

    get monthTonnage(): string {
      return formatTonnage(this.friend?.stats?.tonnageThisMonth ?? 0);
    },

    /** Les stats se rapportent-elles au mois en cours ? (sinon : « en octobre ») */
    get monthCaption(): string {
      const month = this.friend?.stats?.month ?? '';
      const now = deps.now();
      const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      if (!month || month === current) return 'ce mois-ci';
      const [y, m] = month.split('-').map(Number);
      const name = new Date(y!, (m ?? 1) - 1, 1).toLocaleDateString('fr-FR', { month: 'long' });
      return `en ${name}`;
    },

    get records(): SharedRecord[] {
      return this.friend?.stats?.recentRecords ?? [];
    },

    recordLine(r: SharedRecord): string {
      return formatSharedRecord(r);
    },

    get sinceLabel(): string {
      const t = Date.parse(this.friend?.since ?? '');
      if (!Number.isFinite(t)) return '';
      const d = new Date(t).toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
      return `Amis depuis le ${d}`;
    },

    recordDay(r: SharedRecord): string {
      return /^\d{4}-\d{2}-\d{2}$/.test(r.date)
        ? friendDayLabel(`${r.date}T12:00:00`, deps.now())
        : '';
    },

    dayLabel(iso: string): string {
      return friendDayLabel(iso, deps.now());
    },

    get sessions(): SharedSessionView[] {
      return this.friend?.sessions ?? [];
    },

    sessionLine(v: SharedSessionView): string {
      const s = v.session;
      const parts = [formatSessionMinutes(s.durationMin)];
      if (s.setCount) parts.push(plural(s.setCount, 'série'));
      if (s.tonnageKg) parts.push(formatTonnage(s.tonnageKg));
      return parts.join(' · ');
    },

    templateLine(v: SharedSessionView): string {
      const t = v.session.templateName;
      return t && t !== v.session.name ? t : '';
    },

    topExercises(v: SharedSessionView): SharedExercise[] {
      return v.session.topExercises;
    },

    exerciseLine(ex: SharedExercise): string {
      const best = formatSharedSet(ex.best);
      const sets = `${ex.sets} série${ex.sets > 1 ? 's' : ''}`;
      return best ? `${sets} · ${best}` : sets;
    },

    /** 💪 🔥 👏 (ou 💪 seul avant la migration 013) : poser, changer, retirer. */
    async react(v: SharedSessionView, emoji: string): Promise<void> {
      const remote = this._remote;
      if (!remote || this.busy[v.id]) return;
      hapticTap();
      this.busy = { ...this.busy, [v.id]: true };
      try {
        await reactTo(remote, v, emoji);
      } catch (err) {
        notify('error', friendsErrorMessage(err));
      } finally {
        this.busy = { ...this.busy, [v.id]: false };
      }
    },

    reactionButtons(v: SharedSessionView): ReactionButton[] {
      return reactionButtons(v);
    },

    askRemove(): void {
      this.showRemove = true;
    },

    cancelRemove(): void {
      this.showRemove = false;
    },

    async confirmRemove(): Promise<void> {
      if (!this._remote || !this._id || this.removing) return;
      this.removing = true;
      try {
        await this._remote.removeFriend(this._id);
        hapticSuccess();
        notify('success', `${this.handle || 'Cet ami'} a été retiré de tes amis.`);
        this.showRemove = false;
        deps.go('/amis');
      } catch (err) {
        notify('error', friendsErrorMessage(err));
      } finally {
        this.removing = false;
      }
    },
  };
}
