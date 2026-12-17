/**
 * Profil › « Une idée, un souci ? » : un message court (idée, souci, autre), avec en
 * option les infos techniques (version, plateforme, écran) et le comptage anonyme des
 * écrans, partagé par la feuille de partage du téléphone (SMS, WhatsApp, mail…) ou
 * ouvert comme ticket GitHub. Rien n'est envoyé sans geste de l'utilisateur.
 *
 * Le comptage des écrans (opt-in) se règle ici aussi : lib/usage-stats.ts.
 * Bilan des conseils du coach (v9.52.0) : lu à l'ouverture de la feuille (lot du coach à la
 * demande), joint seulement si la case est cochée — des nombres, rien d'identifiant.
 */
import { Capacitor } from '@capacitor/core';
import {
  FEEDBACK_KINDS,
  feedbackIssueUrl,
  feedbackMessage,
  topScreens,
  usageSummary,
  type FeedbackInput,
  type FeedbackKind,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { shareLink } from '../lib/friends/share';
import { notify } from '../lib/notify';
import { readUsage, setUsageEnabled, usageEnabled } from '../lib/usage-stats';

const REPO_URL = 'https://github.com/LamaJoker/kinetic-vercel-ready';

function platformLabel(): string {
  const p = Capacitor.getPlatform();
  return p === 'ios' ? 'iPhone (app)' : p === 'android' ? 'Android (app)' : 'Navigateur';
}

export function feedbackCard() {
  return {
    sheetOpen: false,
    kind: 'idea' as FeedbackKind,
    text: '',
    withTech: true,
    withUsage: true,
    /** Bilan du coach : décoché par défaut (case à cocher, jamais joint d'office). */
    withCoach: false,
    coachLines: [] as string[],
    usageOn: false,
    usageLabel: '',
    sending: false,
    /** Écran d'où la feuille a été ouverte (joint aux infos techniques). */
    _screen: '/profile',

    init(): void {
      this._refreshUsage();
    },

    _refreshUsage(): void {
      this.usageOn = usageEnabled();
      const stats = this.usageOn ? readUsage() : null;
      this.usageLabel = this.usageOn
        ? usageSummary(stats) || 'Aucun écran compté pour l’instant.'
        : 'Désactivé : rien n’est compté.';
    },

    get kinds(): { id: FeedbackKind; label: string; checked: string }[] {
      return FEEDBACK_KINDS.map((k) => ({
        ...k,
        checked: k.id === this.kind ? 'true' : 'false',
      }));
    },

    get canSend(): boolean {
      return this.text.trim().length >= 3 && !this.sending;
    },

    get placeholder(): string {
      return this.kind === 'bug'
        ? 'Ce que tu faisais, ce qui s’est passé, ce que tu attendais…'
        : this.kind === 'idea'
          ? 'Ce qui te manque, ce qui serait plus simple…'
          : 'Ton message';
    },

    /** Écrans les plus ouverts, pour l'aperçu (« /seances : 42 »). */
    get topLines(): string[] {
      return topScreens(this.usageOn ? readUsage() : null, 5).map(
        (t) => `${t.screen} : ${t.count}`,
      );
    },

    openSheet(): void {
      this._screen = typeof location !== 'undefined' ? location.pathname : '/profile';
      this._refreshUsage();
      this.sheetOpen = true;
      void this._loadCoach();
    },

    async _loadCoach(): Promise<void> {
      try {
        const [deps, coach] = await Promise.all([getDeps(), import('../lib/coach')]);
        this.coachLines = coach.coachOutcomeLines(
          await coach.readCoachOutcomes(deps.storage, new Date()),
        );
      } catch (err) {
        console.warn('[feedback] bilan du coach indisponible :', err);
        this.coachLines = [];
      }
    },
    closeSheet(): void {
      if (!this.sending) this.sheetOpen = false;
    },
    setKind(id: FeedbackKind): void {
      this.kind = id;
    },

    _input(): FeedbackInput {
      return {
        kind: this.kind,
        text: this.text,
        tech: this.withTech
          ? {
              version: String(import.meta.env.VITE_APP_VERSION ?? '?'),
              platform: platformLabel(),
              screen: this._screen,
            }
          : undefined,
        usage: this.withUsage && this.usageOn ? readUsage() : null,
        coach: this.withCoach ? this.coachLines : null,
      };
    },

    /** Aperçu exact de ce qui sera partagé. */
    get preview(): string {
      return feedbackMessage(this._input());
    },

    async send(): Promise<void> {
      if (!this.canSend) return;
      this.sending = true;
      try {
        const outcome = await shareLink({
          title: 'Kinetic — retour',
          text: this.preview,
          url: '',
        });
        if (outcome === 'failed') {
          notify('error', 'Partage impossible ici : utilise « Ouvrir un ticket GitHub ».');
          return;
        }
        notify(
          'success',
          outcome === 'copied'
            ? 'Message copié : colle-le dans un SMS ou un mail. Merci !'
            : 'Merci pour ton retour !',
        );
        this.text = '';
        this.sheetOpen = false;
      } finally {
        this.sending = false;
      }
    },

    get issueUrl(): string {
      return feedbackIssueUrl(REPO_URL, this._input());
    },

    toggleUsage(): void {
      setUsageEnabled(!usageEnabled());
      this._refreshUsage();
      notify(
        'success',
        this.usageOn
          ? 'Comptage des écrans activé (reste sur cet appareil).'
          : 'Comptage coupé, compteurs effacés.',
      );
    },
  };
}
