/**
 * Profil › « Amis et partage » : confidentialité modifiable à tout moment, nouveau code
 * d'invitation, accès à la page Amis. Un seul appel (liste) à l'ouverture, et seulement
 * avec une session ; en invité, la section explique qu'un compte est nécessaire.
 */
import { formatInviteCode, type SocialVisibility } from '@kinetic/core';
import {
  FriendsError,
  friendsErrorMessage,
  type FriendsRemote,
  type MyProfile,
} from '@kinetic/adapters-web';
import { friendsRemote } from '../lib/friends/client';
import {
  NEVER_SHARED,
  VISIBILITY_OPTIONS,
  applyVisibility,
  rememberProfile,
  republishAll,
  visibilityTitle,
} from '../lib/friends/actions';
import { alignPhoto, forgetPhotoConsent, togglePhoto } from '../lib/friends/photo';
import { clearFriendsState, readFriendsState } from '../lib/friends/state';
import { hapticSuccess, hapticWarning } from '../lib/haptics';
import { notify } from '../lib/notify';

export type SharingStatus = 'loading' | 'guest' | 'none' | 'ready' | 'offline';

export interface FriendsSharingDeps {
  remote(): FriendsRemote | null;
  republish(): void;
}

const defaultDeps: FriendsSharingDeps = {
  remote: () => friendsRemote(),
  republish: republishAll,
};

export function friendsSharing(deps: FriendsSharingDeps = defaultDeps) {
  return {
    status: 'loading' as SharingStatus,
    me: null as MyProfile | null,
    busy: false,
    confirmRegen: false,
    confirmLeave: false,
    options: VISIBILITY_OPTIONS,
    neverShared: NEVER_SHARED,
    _remote: null as FriendsRemote | null,
    _initRun: null as Promise<void> | null,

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
      if (!this._remote) {
        this.status = 'guest';
        return;
      }
      try {
        const list = await this._remote.listFriends();
        rememberProfile(this._remote.userId, list.me);
        this.me = list.me;
        this.status = list.me ? 'ready' : 'none';
        if (list.me) void alignPhoto(this._remote, list.me);
      } catch (err) {
        if (err instanceof FriendsError && err.kind === 'auth') {
          this.status = 'guest';
          return;
        }
        this.status = 'offline';
      }
    },

    /** Réglage connu sur l'appareil (affiché hors-ligne). */
    get localLabel(): string {
      const id = this._remote?.userId;
      return id ? visibilityTitle(readFriendsState(id).visibility) : visibilityTitle('none');
    },

    get summary(): string {
      return this.me
        ? `${this.me.handle} · je partage : ${visibilityTitle(this.me.visibility)}`
        : '';
    },

    get codeLabel(): string {
      return this.me ? formatInviteCode(this.me.invite_code) : '';
    },

    isVisibility(v: SocialVisibility): boolean {
      return this.me?.visibility === v;
    },

    async setVisibility(v: SocialVisibility): Promise<void> {
      if (!this._remote || !this.me || this.busy || this.me.visibility === v) return;
      this.busy = true;
      try {
        this.me.visibility = await applyVisibility(this._remote, v, deps.republish);
        hapticSuccess();
        notify('success', `Partage : ${visibilityTitle(this.me.visibility)}`);
      } catch (err) {
        notify('error', friendsErrorMessage(err));
      } finally {
        this.busy = false;
      }
    },

    /** Le serveur garde les photos : on peut leur montrer la sienne. */
    get canShowPhoto(): boolean {
      return this.me?.photo_at !== undefined;
    },

    sharePhoto: togglePhoto,

    askRegen(): void {
      this.confirmRegen = true;
      hapticWarning();
    },

    cancelRegen(): void {
      this.confirmRegen = false;
    },

    async regenerate(): Promise<void> {
      if (!this._remote || !this.me || this.busy) return;
      this.busy = true;
      try {
        this.me.invite_code = await this._remote.regenerateInviteCode();
        this.confirmRegen = false;
        hapticSuccess();
        notify('success', 'Nouveau code créé : l’ancien ne fonctionne plus.');
      } catch (err) {
        notify('error', friendsErrorMessage(err));
      } finally {
        this.busy = false;
      }
    },

    askLeave(): void {
      this.confirmLeave = true;
      hapticWarning();
    },

    cancelLeave(): void {
      this.confirmLeave = false;
    },

    /** « Quitter les amis » : profil, amitiés, demandes, partages et 💪 effacés du serveur. */
    async leave(): Promise<void> {
      if (!this._remote || this.busy) return;
      this.busy = true;
      try {
        await this._remote.deleteProfile();
        clearFriendsState(this._remote.userId);
        await forgetPhotoConsent().catch(() => undefined);
        this.me = null;
        this.status = 'none';
        this.confirmLeave = false;
        hapticSuccess();
        notify('success', 'Tu as quitté les amis : tout ce qui était partagé est effacé.');
      } catch (err) {
        notify('error', friendsErrorMessage(err));
      } finally {
        this.busy = false;
      }
    },
  };
}
