/**
 * Retours des testeurs : message « Une idée / un souci ? » prêt à partager, et
 * comptage anonyme des écrans ouverts (opt-in, reste sur l'appareil).
 *
 * Rien n'est envoyé automatiquement : le comptage ne contient que des noms d'écrans
 * et des nombres (aucune donnée de santé, aucun identifiant) ; il n'est joint au
 * message que si l'utilisateur le coche, et c'est lui qui choisit où l'envoyer.
 * Pur, zéro I/O.
 */

export type FeedbackKind = 'idea' | 'bug' | 'other';

export const FEEDBACK_KINDS: ReadonlyArray<{ id: FeedbackKind; label: string }> = [
  { id: 'idea', label: 'Une idée' },
  { id: 'bug', label: 'Un souci' },
  { id: 'other', label: 'Autre chose' },
];

export interface UsageStats {
  version: 1;
  /** Début du comptage (ISO). */
  since: string;
  /** Écran (chemin sans paramètres) → nombre d'ouvertures. */
  screens: Record<string, number>;
}

/** Au-delà, les écrans les moins ouverts ne sont plus comptés (taille bornée). */
const MAX_SCREENS = 60;

/** Chemin d'écran normalisé : sans requête ni ancre, identifiants masqués. */
export function screenKey(path: string): string {
  const clean = String(path || '/')
    .split(/[?#]/)[0]!
    .replace(/\/+$/, '');
  const parts = clean
    .split('/')
    .filter(Boolean)
    .map((p) => (/\d/.test(p) && p.length > 6 ? ':id' : p.toLowerCase()));
  return `/${parts.join('/')}`.slice(0, 60);
}

export function parseUsageStats(raw: unknown): UsageStats | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<UsageStats>;
  if (r.version !== 1 || typeof r.since !== 'string' || !r.screens) return null;
  const screens: Record<string, number> = {};
  for (const [k, v] of Object.entries(r.screens)) {
    const n = Math.floor(Number(v));
    if (k.startsWith('/') && n > 0) screens[k] = n;
  }
  return { version: 1, since: r.since, screens };
}

/** Une ouverture d'écran de plus. */
export function recordScreen(stats: UsageStats | null, path: string, now: string): UsageStats {
  const base = stats ?? { version: 1 as const, since: now, screens: {} };
  const key = screenKey(path);
  const screens = { ...base.screens, [key]: (base.screens[key] ?? 0) + 1 };
  const keys = Object.keys(screens);
  if (keys.length > MAX_SCREENS) {
    const drop = keys.sort((a, b) => screens[a]! - screens[b]!)[0]!;
    if (drop !== key) delete screens[drop];
  }
  return { version: 1, since: base.since, screens };
}

/** Écrans les plus ouverts, du plus au moins utilisé. */
export function topScreens(
  stats: UsageStats | null,
  n = 10,
): Array<{ screen: string; count: number }> {
  if (!stats) return [];
  return Object.entries(stats.screens)
    .map(([screen, count]) => ({ screen, count }))
    .sort((a, b) => b.count - a.count || a.screen.localeCompare(b.screen))
    .slice(0, n);
}

/** « 128 ouvertures d'écran depuis le 2 déc. » ; vide sans comptage. */
export function usageSummary(stats: UsageStats | null): string {
  if (!stats) return '';
  const total = Object.values(stats.screens).reduce((a, b) => a + b, 0);
  if (total === 0) return 'Aucun écran compté pour l’instant.';
  const d = new Date(stats.since);
  const when = Number.isNaN(d.getTime())
    ? ''
    : ` depuis le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`;
  return `${total} ouverture${total > 1 ? 's' : ''} d’écran${when}`;
}

export interface FeedbackInput {
  kind: FeedbackKind;
  text: string;
  /** Infos techniques (version, plateforme, écran) : jointes si fournies. */
  tech?: { version: string; platform: string; screen: string } | undefined;
  /** Comptage anonyme : joint si fourni. */
  usage?: UsageStats | null | undefined;
  /**
   * Bilan des conseils du coach (coachOutcomeLines : des nombres, ni date, ni exercice,
   * ni valeur de santé) : joint si fourni, pour régler les seuils avec les bêta-testeurs.
   */
  coach?: readonly string[] | null | undefined;
}

/** Message prêt à partager (texte brut, lisible dans un SMS ou un mail). */
export function feedbackMessage(input: FeedbackInput): string {
  const kind = FEEDBACK_KINDS.find((k) => k.id === input.kind)?.label ?? 'Retour';
  const lines = [`Kinetic — ${kind}`, '', input.text.trim().slice(0, 4000)];
  if (input.tech) {
    lines.push(
      '',
      `Version ${input.tech.version} · ${input.tech.platform} · écran ${screenKey(input.tech.screen)}`,
    );
  }
  const top = topScreens(input.usage ?? null, 8);
  if (top.length) {
    lines.push('', `Écrans les plus ouverts (${usageSummary(input.usage ?? null)}) :`);
    for (const t of top) lines.push(`• ${t.screen} : ${t.count}`);
  }
  const coach = (input.coach ?? []).slice(0, 6);
  if (coach.length) {
    lines.push('', 'Bilan du coach (anonyme) :');
    for (const l of coach) lines.push(`• ${l.slice(0, 200)}`);
  }
  return lines.join('\n');
}

/** Lien « Nouvelle issue » GitHub prérempli (titre court, corps = message). */
export function feedbackIssueUrl(repoUrl: string, input: FeedbackInput): string {
  const kind = FEEDBACK_KINDS.find((k) => k.id === input.kind)?.label ?? 'Retour';
  const first = input.text.trim().split('\n')[0]!.slice(0, 70);
  const title = `${kind} : ${first || 'sans titre'}`;
  // Corps tronqué AVANT l'encodage (jamais une séquence %XX coupée) : URL < 8 Ko.
  const body = feedbackMessage(input).slice(0, 2500);
  return `${repoUrl.replace(/\/+$/, '')}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
