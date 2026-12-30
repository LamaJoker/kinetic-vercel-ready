/**
 * Page « Amis » (/amis) — docs/architecture/friends.md § 7.
 *
 * Écrans : compte requis (invité / déconnecté) → premier réglage (pseudo, avatar,
 * confidentialité « Rien » par défaut) → amis, demandes, fil des séances (avec 💪) et des
 * records récents des amis (lib/friends/feed.ts), mêlés et triés par date.
 * Invitation : code de 8 caractères, lien web, lien de l'app, QR (encodeur maison,
 * @kinetic/core), partage natif ou copie. Tout texte venant d'un ami est affiché en
 * x-text (jamais interprété).
 */
import {
  SOCIAL_AVATAR_COLORS,
  SOCIAL_AVATAR_EMOJIS,
  encodeQr,
  formatInviteCode,
  formatSessionMinutes,
  formatSharedSet,
  formatTonnage,
  friendDayLabel,
  handleError,
  inviteAppLink,
  inviteCodeFromSearch,
  inviteWebLink,
  normalizeHandle,
  normalizeInviteCode,
  qrSvg,
  safeAvatarColor,
  feedCoversWeek,
  weekBoard,
  type SharedExercise,
  type WeekBoard,
  type WeekMySession,
  type SocialVisibility,
} from '@kinetic/core';
import {
  friendsErrorMessage,
  FriendsError,
  type FeedCursor,
  type FeedItem,
  type FriendEntry,
  type FriendRequest,
  type FriendsRemote,
  type MyProfile,
  type SendRequestStatus,
  type SocialProfile,
} from '../lib/friends/client';
import { friendsRemote } from '../lib/friends/client';
import {
  NEVER_SHARED,
  VISIBILITY_OPTIONS,
  applyVisibility,
  rememberProfile,
  republishAll,
  visibilityTitle,
} from '../lib/friends/actions';
import {
  alignPhoto,
  forgetPhotoConsent,
  friendPhotos,
  readMyPhoto,
  togglePhoto,
} from '../lib/friends/photo';
import {
  forgetPendingInvite,
  peekPendingInvite,
  readFriendsState,
  rememberPendingInvite,
} from '../lib/friends/state';
import {
  copyText,
  publicSiteUrl,
  shareLink,
  type ShareOutcome,
  type ShareTarget,
} from '../lib/share-out';
import {
  loadFriendRecords,
  mergeFeed,
  recordText,
  type FeedEntry,
  type FeedRecordItem,
} from '../lib/friends/feed';
import { react as reactTo, reactionButtons, type ReactionButton } from '../lib/friends/reactions';
import { readMyWeekSessions, weekRowLabel, weekSubtitle } from '../lib/friends/week';
import { hapticSuccess, hapticTap, hapticWarning } from '../lib/haptics';
import { notify } from '../lib/notify';
import { plural } from '../lib/plural';

export type FriendsStatus = 'loading' | 'guest' | 'setup' | 'ready' | 'error';

export interface FriendsPageDeps {
  remote(): FriendsRemote | null;
  now(): Date;
  search(): string;
  clearSearch(): void;
  siteUrl(): string | null;
  share(target: ShareTarget): Promise<ShareOutcome>;
  copy(text: string): Promise<ShareOutcome>;
  republish(): void;
  online(): boolean;
  /** Mes séances de la semaine (défi), lues sur l'appareil. */
  mySessions(now: Date): Promise<WeekMySession[]>;
}

/** Au plus ce nombre de pages du fil chargées pour couvrir la semaine du défi. */
const WEEK_FEED_PAGES = 4;

export interface WeekRowView {
  key: string;
  rank: string;
  rankClass: string;
  name: string;
  nameClass: string;
  label: string;
  face: string;
  style: string;
  aria: string;
}

const defaultDeps: FriendsPageDeps = {
  remote: () => friendsRemote(),
  now: () => new Date(),
  search: () => (typeof window !== 'undefined' ? window.location.search : ''),
  clearSearch: () => {
    try {
      window.history.replaceState(window.history.state, '', '/amis');
    } catch {
      /* ignore */
    }
  },
  siteUrl: () => publicSiteUrl(),
  share: (t) => shareLink(t),
  copy: (text) => copyText(text),
  republish: republishAll,
  online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  mySessions: (now) => readMyWeekSessions(now),
};

const SEND_MESSAGES: Record<SendRequestStatus, string> = {
  pending: 'Demande envoyée ✓',
  accepted: "C'est fait : vous êtes amis ✓",
  already_requested: 'Demande déjà envoyée.',
  already_friends: 'Vous êtes déjà amis.',
  self: "C'est ton propre code.",
  unknown_code: 'Code inconnu. Vérifie les 8 caractères.',
};

/** Exemple montré tant qu'il n'y a pas d'ami : noms et chiffres inventés, dits comme tels. */
const LEA = { avatar_emoji: '🦁', avatar_color: '#0ea5e9' };
const SAM = { avatar_emoji: '⚡', avatar_color: '#f97316' };
const YOU = { avatar_emoji: '💪', avatar_color: '#6366f1' };
const EXAMPLE = {
  week: [
    { ...LEA, rank: '🥇', name: 'Léa', label: '3 séances · 12,4 t' },
    { ...YOU, rank: '🥈', name: 'Toi', label: '2 séances · 9,8 t' },
    { ...SAM, rank: '🥉', name: 'Sam', label: '1 séance · 5,2 t' },
  ],
  feed: [
    { ...LEA, badge: '🏆', title: 'Léa : record au squat barre 80 kg × 6', when: 'hier' },
    { ...SAM, badge: '💪', title: 'Sam : Tirage A, 17 séries en 58 min', when: 'il y a 2 j' },
  ],
  /** Sans compte, en tête de page. */
  duo: [LEA, YOU],
};

/** Textes d'explication de la page, affichés en x-text (gabarit plus léger). */
const FRIENDS_TEXTS = {
  guest:
    'Les amis passent par le cloud : pour ajouter quelqu’un et voir ses séances, connecte-toi. En mode invité, tes données restent uniquement sur cet appareil et rien n’est partagé.',
  offline: 'Les amis ont besoin du réseau. Tes séances restent enregistrées sur l’appareil.',
  noSearch:
    'Pas de recherche publique : seuls ceux à qui tu donnes ton code peuvent te demander en ami, et tu choisis d’accepter.',
  noFriends:
    'Partage ton code ou ton lien : ton ami l’ouvre, et tu acceptes sa demande (ou lui la tienne).',
  emptyFeed: 'Séances et records apparaissent ici quand tes amis choisissent de les partager.',
} as const;

export function friendsPage(deps: FriendsPageDeps = defaultDeps) {
  return {
    status: 'loading' as FriendsStatus,
    errorText: '',
    offline: false,
    hadInvite: false,

    me: null as MyProfile | null,
    friends: [] as FriendEntry[],
    incoming: [] as FriendRequest[],
    outgoing: [] as FriendRequest[],
    busy: {} as Record<string, boolean>,
    /** Photos montrées par mes amis et par moi : compte → image. */
    photos: {} as Record<string, string>,

    feed: [] as FeedItem[],
    feedNext: null as FeedCursor | null,
    feedLoading: false,
    feedError: '',
    /** Records récents des amis qui partagent leurs stats (friend_profile). */
    records: [] as FeedRecordItem[],
    recordsLoading: false,
    /** Mes séances de la semaine (défi). */
    weekMine: [] as WeekMySession[],

    // Premier réglage
    handleInput: '',
    emojiInput: SOCIAL_AVATAR_EMOJIS[0] as string,
    colorInput: SOCIAL_AVATAR_COLORS[0] as string,
    visibilityInput: 'none' as SocialVisibility,
    setupError: '',
    saving: false,

    // Invitation
    showInvite: false,
    codeInput: '',
    sendMessage: '',
    sending: false,
    pendingCode: null as string | null,

    // Confidentialité
    showPrivacy: false,
    privacyBusy: false,

    emojis: [...SOCIAL_AVATAR_EMOJIS] as string[],
    colors: [...SOCIAL_AVATAR_COLORS] as string[],
    /** Nom de la couleur, lu par les lecteurs d'écran (même ordre que la palette). */
    colorLabel(c: string): string {
      const names = 'indigo,violet,rose,rouge,orange,jaune,vert,turquoise,bleu,gris'.split(',');
      return names[this.colors.indexOf(c)] ?? 'autre couleur';
    },
    visibilityOptions: VISIBILITY_OPTIONS,
    neverShared: NEVER_SHARED,
    t: FRIENDS_TEXTS,
    example: EXAMPLE,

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
      const code = inviteCodeFromSearch(deps.search());
      if (code) {
        rememberPendingInvite(code);
        deps.clearSearch();
      }
      this._remote = deps.remote();
      this.hadInvite = peekPendingInvite() !== null;
      if (!this._remote) {
        this.status = 'guest';
        return;
      }
      void readMyPhoto();
      await this.load();
    },

    async load(): Promise<void> {
      const remote = this._remote;
      if (!remote) return;
      this.errorText = '';
      try {
        const list = await remote.listFriends();
        this.offline = false;
        rememberProfile(remote.userId, list.me);
        this.me = list.me;
        this.friends = list.friends;
        this.incoming = list.incoming;
        this.outgoing = list.outgoing;
        if (!list.me) {
          this.status = 'setup';
          if (!this.handleInput) this.handleInput = this._suggestedHandle();
          return;
        }
        this.status = 'ready';
        this.pendingCode = peekPendingInvite();
        void this.loadPhotos();
        void this.loadFeed(true).then(() => this._fillWeek());
        void this.loadRecords();
        void this.loadWeek();
      } catch (err) {
        this._fail(err);
      }
    },

    _fail(err: unknown): void {
      if (err instanceof FriendsError && err.kind === 'auth') {
        this.status = 'guest';
        return;
      }
      this.offline = err instanceof FriendsError && err.kind === 'offline';
      this.errorText = friendsErrorMessage(err);
      if (this.status === 'loading') this.status = 'error';
    },

    _suggestedHandle(): string {
      try {
        const store = (window as Window & { Alpine?: { store(n: string): unknown } }).Alpine?.store(
          'auth',
        ) as { profileName?: string; user?: { full_name?: string | null } };
        const name = store?.profileName || store?.user?.full_name || '';
        const h = normalizeHandle(name).slice(0, 24);
        return handleError(h) ? '' : h;
      } catch {
        return '';
      }
    },

    // ─── Premier réglage ────────────────────────────────────────────────────

    get handleHint(): string {
      return this.handleInput.trim() ? (handleError(this.handleInput) ?? '') : '';
    },

    pickEmoji(e: string): void {
      this.emojiInput = e;
      hapticTap();
    },

    pickColor(c: string): void {
      this.colorInput = c;
      hapticTap();
    },

    pickVisibility(v: SocialVisibility): void {
      this.visibilityInput = v;
      hapticTap();
    },

    async createProfile(): Promise<void> {
      const remote = this._remote;
      if (!remote || this.saving) return;
      const problem = handleError(this.handleInput);
      if (problem) {
        this.setupError = problem;
        hapticWarning();
        return;
      }
      this.saving = true;
      this.setupError = '';
      try {
        await forgetPhotoConsent();
        const me = await remote.ensureProfile(
          normalizeHandle(this.handleInput),
          this.emojiInput,
          this.colorInput,
        );
        rememberProfile(remote.userId, me);
        if (this.visibilityInput !== 'none') {
          me.visibility = await applyVisibility(remote, this.visibilityInput, deps.republish);
        }
        hapticSuccess();
        this.me = me;
        await this.load();
      } catch (err) {
        this.setupError = friendsErrorMessage(err);
      } finally {
        this.saving = false;
      }
    },

    // ─── Confidentialité ────────────────────────────────────────────────────

    get visibilityLabel(): string {
      return visibilityTitle(this.me?.visibility ?? 'none');
    },

    get sharesNothing(): boolean {
      return (this.me?.visibility ?? 'none') === 'none';
    },

    isVisibility(v: SocialVisibility): boolean {
      return (this.me?.visibility ?? 'none') === v;
    },

    openPrivacy(): void {
      this.showPrivacy = true;
    },

    closePrivacy(): void {
      this.showPrivacy = false;
    },

    async setVisibility(v: SocialVisibility): Promise<void> {
      const remote = this._remote;
      if (!remote || !this.me || this.privacyBusy || this.me.visibility === v) return;
      this.privacyBusy = true;
      try {
        this.me.visibility = await applyVisibility(remote, v, deps.republish);
        hapticSuccess();
        notify('success', `Partage : ${visibilityTitle(this.me.visibility)}`);
      } catch (err) {
        notify('error', friendsErrorMessage(err));
      } finally {
        this.privacyBusy = false;
      }
    },

    /** Le serveur garde les photos : on peut montrer la sienne. */
    get canShowPhoto(): boolean {
      return this.me?.photo_at !== undefined;
    },

    async sharePhoto(e: Event): Promise<void> {
      await togglePhoto(e);
      if (!this._remote || !this.me) return;
      this.me.photo_at = readFriendsState(this._remote.userId).photo.at ?? null;
      await this.loadPhotos();
    },

    // ─── Invitation ─────────────────────────────────────────────────────────

    get myCode(): string {
      return this.me?.invite_code ?? '';
    },

    get myCodeLabel(): string {
      return formatInviteCode(this.myCode);
    },

    get webLink(): string {
      const site = deps.siteUrl();
      return site && this.myCode ? inviteWebLink(site, this.myCode) : '';
    },

    get appLink(): string {
      return this.myCode ? inviteAppLink(this.myCode) : '';
    },

    /** Lien encodé dans le QR et partagé : le site s'il existe, sinon l'app. */
    get shareUrl(): string {
      return this.webLink || this.appLink;
    },

    qrSvg(): string {
      const m = this.shareUrl ? encodeQr(this.shareUrl) : null;
      return m ? qrSvg(m, 'QR code de mon invitation') : '';
    },

    openInvite(): void {
      this.showInvite = true;
      this.sendMessage = '';
      hapticTap();
    },

    closeInvite(): void {
      this.showInvite = false;
    },

    async shareInvite(): Promise<void> {
      if (!this.shareUrl) return;
      const outcome = await deps.share({
        title: 'Rejoins-moi sur Kinetic',
        text: `Ajoute-moi comme ami sur Kinetic avec mon code ${this.myCodeLabel}.`,
        url: this.shareUrl,
      });
      if (outcome === 'copied') notify('success', 'Lien copié ✓');
      if (outcome === 'failed') notify('error', 'Partage impossible : copie le code à la main.');
    },

    async copyCode(): Promise<void> {
      const outcome = await deps.copy(this.myCode);
      notify(
        outcome === 'copied' ? 'success' : 'error',
        outcome === 'copied' ? 'Code copié ✓' : 'Copie impossible.',
      );
    },

    get codeValid(): boolean {
      return normalizeInviteCode(this.codeInput) !== null;
    },

    async sendCode(): Promise<void> {
      const code = normalizeInviteCode(this.codeInput);
      if (!code) {
        this.sendMessage = 'Le code fait 8 caractères (lettres et chiffres).';
        return;
      }
      if (await this._send(code)) this.codeInput = '';
    },

    async _send(code: string): Promise<boolean> {
      const remote = this._remote;
      if (!remote || this.sending) return false;
      this.sending = true;
      this.sendMessage = '';
      try {
        const result = await remote.sendRequest(code);
        const who = result.profile ? ` (${result.profile.handle})` : '';
        this.sendMessage = SEND_MESSAGES[result.status] + (result.status === 'pending' ? who : '');
        const ok = result.status === 'pending' || result.status === 'accepted';
        if (ok) hapticSuccess();
        else hapticWarning();
        if (ok) await this.load();
        return ok;
      } catch (err) {
        this.sendMessage = friendsErrorMessage(err);
        return false;
      } finally {
        this.sending = false;
      }
    },

    get pendingCodeLabel(): string {
      return this.pendingCode ? formatInviteCode(this.pendingCode) : '';
    },

    async acceptPending(): Promise<void> {
      const code = this.pendingCode;
      if (!code) return;
      await this._send(code);
      forgetPendingInvite();
      this.pendingCode = null;
      if (this.sendMessage) notify('info', this.sendMessage);
    },

    dismissPending(): void {
      forgetPendingInvite();
      this.pendingCode = null;
    },

    // ─── Demandes ───────────────────────────────────────────────────────────

    isBusy(id: string): boolean {
      return this.busy[id] === true;
    },

    async _act(
      id: string,
      run: (r: FriendsRemote) => Promise<unknown>,
      done: string,
    ): Promise<void> {
      const remote = this._remote;
      if (!remote || this.busy[id]) return;
      this.busy = { ...this.busy, [id]: true };
      try {
        await run(remote);
        hapticSuccess();
        notify('success', done);
        await this.load();
      } catch (err) {
        notify('error', friendsErrorMessage(err));
        if (err instanceof FriendsError && err.kind === 'gone') await this.load();
      } finally {
        this.busy = { ...this.busy, [id]: false };
      }
    },

    accept(r: FriendRequest): Promise<void> {
      return this._act(
        r.user_id,
        (x) => x.respond(r.user_id, true),
        `${r.handle} est maintenant ton ami ✓`,
      );
    },

    decline(r: FriendRequest): Promise<void> {
      return this._act(r.user_id, (x) => x.respond(r.user_id, false), 'Demande refusée.');
    },

    cancel(r: FriendRequest): Promise<void> {
      return this._act(r.user_id, (x) => x.removeFriend(r.user_id), 'Demande annulée.');
    },

    // ─── Fil ────────────────────────────────────────────────────────────────

    async loadFeed(reset = false): Promise<void> {
      const remote = this._remote;
      if (!remote || this.feedLoading) return;
      if (!reset && !this.feedNext) return;
      this.feedLoading = true;
      this.feedError = '';
      try {
        const page = await remote.feed(reset ? null : this.feedNext);
        this.feed = reset ? page.items : [...this.feed, ...page.items];
        this.feedNext = page.next;
      } catch (err) {
        this.feedError = friendsErrorMessage(err);
      } finally {
        this.feedLoading = false;
      }
    },

    loadMore(): Promise<void> {
      return this.loadFeed(false);
    },

    /** Records des amis (un appel par ami qui partage ses stats) ; échec = fil sans records. */
    async loadRecords(): Promise<void> {
      const remote = this._remote;
      if (!remote) return;
      this.recordsLoading = true;
      try {
        this.records = await loadFriendRecords(remote, this.friends);
      } catch {
        this.records = [];
      } finally {
        this.recordsLoading = false;
      }
    },

    // ─── Défi de la semaine ─────────────────────────────────────────────────

    /** Mes séances de la semaine ; échec = défi sans moi plutôt qu'une erreur. */
    async loadWeek(): Promise<void> {
      try {
        this.weekMine = await deps.mySessions(deps.now());
      } catch {
        this.weekMine = [];
      }
    },

    /** Charge le fil jusqu'à lundi (quelques pages au plus) pour classer toute la semaine. */
    async _fillWeek(): Promise<void> {
      for (let i = 1; i < WEEK_FEED_PAGES && !this._weekCovered() && !this.feedError; i++) {
        await this.loadFeed(false);
      }
    },

    _weekCovered(): boolean {
      return feedCoversWeek(this.feed, this.feedNext !== null, deps.now());
    },

    get _week(): WeekBoard {
      return weekBoard({
        now: deps.now(),
        me: this.me,
        mySessions: this.weekMine,
        friends: this.friends,
        feed: this.feed,
      });
    },

    /** Défi affiché : au moins un ami classé, fil chargé jusqu'à lundi. */
    get weekShown(): boolean {
      return (
        this.status === 'ready' &&
        !this.feedError &&
        this.friends.some((f) => f.visibility === 'sessions') &&
        this._weekCovered()
      );
    },

    get weekSubtitle(): string {
      return weekSubtitle(this._week);
    },

    get weekRows(): WeekRowView[] {
      const medals = ['', '🥇', '🥈', '🥉'];
      return this._week.rows.map((r) => {
        const label = weekRowLabel(r.sessions, r.tonnageKg);
        const name = r.me ? `${r.handle} (toi)` : r.handle;
        const top = r.sessions > 0 && r.rank <= 3;
        return {
          key: r.user_id,
          rank: top ? medals[r.rank]! : String(r.rank),
          rankClass: top ? '' : 'text-gray-500',
          name,
          nameClass: r.me ? 'text-white font-semibold' : 'text-white',
          label,
          face: this.face(r),
          style: `background-color: ${safeAvatarColor(r.avatar_color)}`,
          aria: `${r.rank}${r.rank === 1 ? 'er' : 'e'} : ${name}, ${label}`,
        };
      });
    },

    /** Sans compte ou sans ami : un exemple de ce que la page montrera. */
    get showExample(): boolean {
      return this.status === 'guest' || (this.status === 'ready' && !this.friends.length);
    },

    /** « Rien pour l'instant » : des amis, tout est chargé, sans séance ni record, sans erreur. */
    get feedEmpty(): boolean {
      return (
        this.friends.length > 0 &&
        !this.feedLoading &&
        !this.recordsLoading &&
        !this.feedError &&
        this.entries.length === 0
      );
    },

    /** Fil affiché : séances et records mêlés, du plus récent au plus ancien, sans doublon. */
    get entries(): FeedEntry[] {
      return mergeFeed(this.feed, this.records, this.feedNext !== null);
    },

    /** « Paul : record au squat 120 kg × 5 » */
    recordLine(item: FeedRecordItem): string {
      return `${item.handle} : ${recordText(item.rec)}`;
    },

    /** 💪 🔥 👏 (ou 💪 seul avant la migration 013) : poser, changer, retirer. */
    async react(item: FeedItem, emoji: string): Promise<void> {
      const remote = this._remote;
      if (!remote || this.busy[item.id]) return;
      hapticTap();
      this.busy = { ...this.busy, [item.id]: true };
      try {
        await reactTo(remote, item, emoji);
      } catch (err) {
        notify('error', friendsErrorMessage(err));
      } finally {
        this.busy = { ...this.busy, [item.id]: false };
      }
    },

    reactionButtons(item: FeedItem): ReactionButton[] {
      return reactionButtons(item);
    },

    // ─── Affichage ──────────────────────────────────────────────────────────

    /** Rond d'une personne : la photo qu'elle montre, sinon son emoji (x-emoji). */
    face(p: Pick<SocialProfile, 'user_id' | 'avatar_emoji'> | null): string {
      return p ? (this.photos[p.user_id] ?? p.avatar_emoji) : '';
    },

    async loadPhotos(): Promise<void> {
      const { _remote: remote, me } = this;
      if (!remote || !me) return;
      await alignPhoto(remote, me);
      this.photos = await friendPhotos(remote, [me, ...this.friends]);
    },

    avatarStyle(p: Pick<SocialProfile, 'avatar_color'> | null): string {
      return `background-color: ${safeAvatarColor(p?.avatar_color)}`;
    },

    get setupAvatarStyle(): string {
      return `background-color: ${safeAvatarColor(this.colorInput)}`;
    },

    colorStyle(c: string): string {
      return `background-color: ${safeAvatarColor(c)}`;
    },

    dayLabel(iso: string): string {
      return friendDayLabel(iso, deps.now());
    },

    sessionLine(item: FeedItem): string {
      const s = item.session;
      const parts = [formatSessionMinutes(s.durationMin)];
      if (s.setCount) parts.push(plural(s.setCount, 'série'));
      if (s.tonnageKg) parts.push(formatTonnage(s.tonnageKg));
      return parts.join(' · ');
    },

    templateLine(item: FeedItem): string {
      const t = item.session.templateName;
      return t && t !== item.session.name ? t : '';
    },

    topExercises(item: FeedItem): SharedExercise[] {
      return item.session.topExercises.slice(0, 3);
    },

    exerciseLine(ex: SharedExercise): string {
      const best = formatSharedSet(ex.best);
      const sets = `${ex.sets} série${ex.sets > 1 ? 's' : ''}`;
      return best ? `${sets} · ${best}` : sets;
    },

    friendHref(id: string): string {
      return `/ami?id=${encodeURIComponent(id)}`;
    },

    friendVisibility(f: FriendEntry): string {
      if (f.visibility === 'sessions') return 'Partage ses stats et ses séances';
      if (f.visibility === 'stats') return 'Partage ses stats';
      return 'Ne partage rien pour l’instant';
    },

    retry(): Promise<void> {
      this.status = 'loading';
      return this.load();
    },
  };
}
