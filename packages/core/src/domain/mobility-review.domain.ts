/**
 * Mobility Review — relecture professionnelle du contenu Mobilité, avec traçabilité.
 *
 * Une source scientifique ne dit pas qu'un professionnel a validé le CHOIX d'un mouvement,
 * son EXÉCUTION, ses CONSIGNES, sa DOSE et ses CONTRE-INDICATIONS. Chaque élément relu est
 * donc enregistré ici : qui (nom, profession, n° RPPS facultatif), quand, verdict, et
 * l'EMPREINTE du contenu relu. Si le texte change ensuite, l'empreinte ne correspond plus :
 * la relecture devient « à relire » d'elle-même, jamais affichée comme une validation.
 *
 * Une relecture n'est enregistrée qu'avec l'accord écrit de la personne (son nom s'affiche
 * dans l'application). Aucune donnée inventée : la liste est vide tant que personne n'a relu.
 *
 * Pur — aucune dépendance, aucun I/O. Rangé avec mobility.domain (lot « core-mobility »).
 */

import {
  MOBILITY_AFTER_SESSION_HINT,
  MOBILITY_DRILLS,
  MOBILITY_ROUTINES,
  ROM_TESTS,
  MOBILITY_APPROACH_HINT,
  MOBILITY_GOALS,
  MOBILITY_KEY_MESSAGES,
  MOBILITY_SAFETY,
} from './mobility-library.domain.js';

/** Ce qui se relit : un mouvement, une routine, un test d'amplitude ou un texte général. */
export type MobilityReviewKind = 'mouvement' | 'routine' | 'test' | 'general';

/** Professions acceptées pour une relecture affichée dans l'application. */
export type MobilityReviewerProfession =
  | 'kinesitherapeute'
  | 'medecin'
  | 'medecin-du-sport'
  | 'enseignant-apa'
  | 'preparateur-physique';

export const MOBILITY_REVIEWER_PROFESSION_LABELS: Readonly<
  Record<MobilityReviewerProfession, string>
> = {
  kinesitherapeute: 'kinésithérapeute',
  medecin: 'médecin',
  'medecin-du-sport': 'médecin du sport',
  'enseignant-apa': 'enseignant en activité physique adaptée',
  'preparateur-physique': 'préparateur physique',
};

/**
 * Verdict : « valide » (affiché tel quel), « a-corriger » (le contenu doit changer, puis
 * être relu à nouveau), « a-retirer » (le mouvement ne devrait pas figurer dans l'app).
 */
export type MobilityReviewVerdict = 'valide' | 'a-corriger' | 'a-retirer';

export interface MobilityReview {
  kind: MobilityReviewKind;
  /** Identifiant de l'élément (id du mouvement, de la routine, du test, ou « securite »). */
  id: string;
  /** Empreinte du contenu relu (mobilityContentFingerprint), copiée depuis la fiche. */
  fingerprint: string;
  reviewer: {
    /** Prénom et nom, tels que la personne accepte de les voir affichés. */
    name: string;
    profession: MobilityReviewerProfession;
    /** N° RPPS (11 chiffres), facultatif. */
    rpps?: string;
  };
  /** Date de la relecture, AAAA-MM-JJ. */
  date: string;
  verdict: MobilityReviewVerdict;
  /** Remarque de la personne, reprise telle quelle. */
  comment?: string;
}

/**
 * Relectures enregistrées. VIDE tant qu'aucun professionnel n'a relu : l'application
 * affiche alors « pas encore relu par un professionnel de santé ». Ajouter une ligne par
 * élément relu, depuis la fiche remplie (docs/mobilite-relecture/).
 */
export const MOBILITY_REVIEWS: readonly MobilityReview[] = [];

/** Éléments généraux relus comme un tout (id de MobilityReview, kind « general »). */
export const MOBILITY_GENERAL_ITEMS = ['securite', 'messages'] as const;

// ─── Empreinte ──────────────────────────────────────────────────────────────

/** JSON à clés triées : même contenu → même texte, quel que soit l'ordre d'écriture. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Empreinte courte (FNV-1a 32 bits, 8 caractères hexadécimaux) du contenu relu. Le moindre
 * changement (consigne, dose, précaution, source…) la change : la relecture devient périmée.
 * Ce n'est pas une signature de sécurité, seulement un repère « ce texte-là a été relu ».
 */
export function mobilityContentFingerprint(content: unknown): string {
  const text = stableJson(content);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Contenu relu pour un élément général. */
function generalContent(id: string): unknown {
  if (id === 'securite') return MOBILITY_SAFETY;
  if (id === 'messages') {
    return {
      goals: MOBILITY_GOALS,
      keyMessages: MOBILITY_KEY_MESSAGES,
      approach: MOBILITY_APPROACH_HINT,
      afterSession: MOBILITY_AFTER_SESSION_HINT,
    };
  }
  return null;
}

/** Contenu relu d'un élément, ou null s'il n'existe pas (plus). */
export function mobilityReviewContent(kind: MobilityReviewKind, id: string): unknown {
  switch (kind) {
    case 'mouvement':
      return MOBILITY_DRILLS.find((d) => d.id === id) ?? null;
    case 'routine':
      return MOBILITY_ROUTINES.find((r) => r.id === id) ?? null;
    case 'test':
      return ROM_TESTS.find((t) => t.id === id) ?? null;
    case 'general':
      return generalContent(id);
  }
}

/** Tous les éléments à relire, dans l'ordre de la fiche. */
export function mobilityReviewItems(): { kind: MobilityReviewKind; id: string }[] {
  return [
    ...MOBILITY_GENERAL_ITEMS.map((id) => ({ kind: 'general' as const, id })),
    ...MOBILITY_DRILLS.map((d) => ({ kind: 'mouvement' as const, id: d.id })),
    ...MOBILITY_ROUTINES.map((r) => ({ kind: 'routine' as const, id: r.id })),
    ...ROM_TESTS.map((t) => ({ kind: 'test' as const, id: t.id })),
  ];
}

// ─── Statut affiché ─────────────────────────────────────────────────────────

export type MobilityReviewStatus =
  | { status: 'non-relu' }
  /** Relu, mais le contenu a changé depuis : à faire relire de nouveau. */
  | { status: 'perime'; review: MobilityReview }
  | { status: 'a-corriger' | 'a-retirer' | 'valide'; review: MobilityReview };

/** Relecture la plus récente d'un élément (à date égale, la dernière de la liste). */
function latestReview(
  kind: MobilityReviewKind,
  id: string,
  reviews: readonly MobilityReview[],
): MobilityReview | null {
  let best: MobilityReview | null = null;
  for (const r of reviews) {
    if (r.kind !== kind || r.id !== id) continue;
    if (!best || r.date >= best.date) best = r;
  }
  return best;
}

export function mobilityReviewStatus(
  kind: MobilityReviewKind,
  id: string,
  reviews: readonly MobilityReview[] = MOBILITY_REVIEWS,
): MobilityReviewStatus {
  const review = latestReview(kind, id, reviews);
  const content = mobilityReviewContent(kind, id);
  if (!review || content === null) return { status: 'non-relu' };
  if (review.fingerprint !== mobilityContentFingerprint(content)) {
    return { status: 'perime', review };
  }
  return { status: review.verdict, review };
}

function frenchDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const months = [
    'janv.',
    'févr.',
    'mars',
    'avr.',
    'mai',
    'juin',
    'juil.',
    'août',
    'sept.',
    'oct.',
    'nov.',
    'déc.',
  ];
  return `${d} ${months[(m ?? 1) - 1]} ${y}`;
}

/**
 * Ligne affichée sous un élément. Seule une relecture « valide » ET à jour cite la personne ;
 * tout le reste dit honnêtement que le contenu n'est pas (ou plus) validé.
 */
export function mobilityReviewLine(
  kind: MobilityReviewKind,
  id: string,
  reviews: readonly MobilityReview[] = MOBILITY_REVIEWS,
): string {
  const s = mobilityReviewStatus(kind, id, reviews);
  if (s.status === 'valide') {
    const who = s.review.reviewer;
    return `Relu par ${who.name}, ${MOBILITY_REVIEWER_PROFESSION_LABELS[who.profession]}, le ${frenchDate(s.review.date)}.`;
  }
  if (s.status === 'perime')
    return 'Modifié depuis sa relecture : en attente d’une nouvelle relecture.';
  return 'Pas encore relu par un professionnel de santé.';
}

// ─── Contrôle des relectures enregistrées ───────────────────────────────────

const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * Erreurs des relectures enregistrées (vide = tout est cohérent) : élément inconnu,
 * empreinte mal formée, date invalide ou future, personne non identifiée, doublon.
 * Une relecture PÉRIMÉE n'est pas une erreur ici (voir staleMobilityReviews).
 */
export function validateMobilityReviews(
  reviews: readonly MobilityReview[] = MOBILITY_REVIEWS,
  today: string = new Date().toISOString().slice(0, 10),
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of reviews) {
    const w = `relecture ${r.kind} ${r.id}`;
    if (mobilityReviewContent(r.kind, r.id) === null) out.push(`${w} : élément inconnu`);
    if (!/^[0-9a-f]{8}$/.test(r.fingerprint)) out.push(`${w} : empreinte invalide`);
    if (!ISO_DAY.test(r.date)) out.push(`${w} : date invalide`);
    else if (r.date > today) out.push(`${w} : date dans le futur`);
    if (r.reviewer.name.trim().length < 3) out.push(`${w} : nom de la personne manquant`);
    if (!(r.reviewer.profession in MOBILITY_REVIEWER_PROFESSION_LABELS))
      out.push(`${w} : profession inconnue`);
    if (r.reviewer.rpps !== undefined && !/^\d{11}$/.test(r.reviewer.rpps))
      out.push(`${w} : n° RPPS invalide (11 chiffres)`);
    if (r.verdict !== 'valide' && !r.comment?.trim())
      out.push(`${w} : commentaire requis pour « ${r.verdict} »`);
    const key = `${r.kind}:${r.id}:${r.date}:${r.reviewer.name}`;
    if (seen.has(key)) out.push(`${w} : en double`);
    seen.add(key);
  }
  return out;
}

/** Relectures dont le contenu a changé depuis (à refaire relire). */
export function staleMobilityReviews(
  reviews: readonly MobilityReview[] = MOBILITY_REVIEWS,
): MobilityReview[] {
  return mobilityReviewItems().flatMap(({ kind, id }) => {
    const s = mobilityReviewStatus(kind, id, reviews);
    return s.status === 'perime' ? [s.review] : [];
  });
}

/** Bilan : combien d'éléments sont validés, à corriger, à retirer, périmés, non relus. */
export function mobilityReviewSummary(
  reviews: readonly MobilityReview[] = MOBILITY_REVIEWS,
): Record<MobilityReviewStatus['status'], number> & { total: number } {
  const counts = { 'non-relu': 0, perime: 0, 'a-corriger': 0, 'a-retirer': 0, valide: 0 };
  const items = mobilityReviewItems();
  for (const { kind, id } of items) counts[mobilityReviewStatus(kind, id, reviews).status]++;
  return { ...counts, total: items.length };
}
