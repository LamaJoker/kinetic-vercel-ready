/**
 * Coach transversal — textes (gabarits fermés), étiquettes et lexique interdit.
 *
 * Compagnon de coach.domain (même lot à la demande, LAZY_CORE_COMPANIONS) : le moteur ne
 * fabrique aucune phrase lui-même, il appelle ces gabarits avec des nombres déjà calculés.
 * Ton : tutoiement, prudent (« tu as indiqué », « tes mesures de la montre indiquent »,
 * « Kinetic estime », « c'est une piste, pas une certitude »), jamais de vocabulaire
 * médical ni d'état nommé. `COACH_FORBIDDEN` est vérifié par les tests de propriétés sur
 * tout texte produit.
 *
 * Pur, aucune I/O, aucun appel au chargement du module.
 */

export type CoachNature = 'mesure' | 'declaration' | 'interpretation';
export type CoachFiabilite = 'haute' | 'moyenne' | 'basse' | 'non_evaluable';
export type CoachFamille = 'performance' | 'physiologie' | 'sommeil' | 'ressenti' | 'contexte';
export type CoachNiveau =
  | 'stable'
  | 'observation'
  | 'piste'
  | 'adaptation'
  | 'contradiction'
  | 'insuffisant';
export type AdaptationChoix =
  | 'normal'
  | 'garder'
  | 'moins_une_serie'
  | 'moins_de_series'
  | 'rpe_moins_1'
  | 'alleger_10';

/** Pastilles de « Pourquoi ? ». */
export const NATURE_LABELS: Readonly<Record<CoachNature, string>> = {
  mesure: 'Mesure',
  declaration: 'Déclaré',
  interpretation: 'Interprétation',
};

export const FIABILITE_LABELS: Readonly<Record<CoachFiabilite, string>> = {
  haute: 'fiabilité haute',
  moyenne: 'fiabilité moyenne',
  basse: 'fiabilité basse',
  non_evaluable: 'méthode non publiée',
};

export const FAMILLE_LABELS: Readonly<Record<CoachFamille, string>> = {
  performance: 'Charges',
  physiologie: 'Mesures de la montre',
  sommeil: 'Sommeil',
  ressenti: 'Ressenti',
  contexte: 'Contexte',
};

/**
 * Mots et expressions jamais affichés par le coach (comparaison sans accents ni
 * majuscules, sur une sous-chaîne). « professionnel de santé » n'apparaît que dans la
 * phrase de persistance (`COACH_PRO_TEXT`).
 */
export const COACH_FORBIDDEN: readonly string[] = [
  'surentrainement',
  'overtraining',
  'surmenage',
  'syndrome',
  'maladie',
  'malade',
  'infection',
  'pathologie',
  'diagnostic',
  'diagnostiquer',
  'symptome',
  'trouble',
  'deficience',
  'carence',
  'insuffisance',
  'risque cardiaque',
  'arythmie',
  'inflammation',
  'blessure',
  'burn-out',
  'burnout',
  'epuisement',
  'depression',
  'anxiete',
  'danger',
  'alerte',
  'urgent',
  'detecte',
  'deload recommande',
  'fatigue accumulee',
  'ton corps',
  'recuperation incomplete',
];

/** Texte sans accents, en minuscules (comparaison avec `COACH_FORBIDDEN`). */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Mots interdits présents dans `text` (vide : texte correct). */
export function forbiddenIn(text: string): string[] {
  const t = foldText(text);
  return COACH_FORBIDDEN.filter((w) => t.includes(w));
}

// ─── Formatage ───────────────────────────────────────────────────────────────

/** « 6,2 » ; entier si `digits` = 0. */
export function fmt(n: number, digits = 0): string {
  const f = 10 ** digits;
  return String(Math.round(n * f) / f).replace('.', ',');
}

/** « +4 », « −6 » (signe typographique), « 0 ». */
export function signed(n: number, digits = 0): string {
  const f = 10 ** digits;
  const r = Math.round(n * f) / f;
  if (r === 0) return '0';
  return r > 0 ? `+${fmt(r, digits)}` : `−${fmt(-r, digits)}`;
}

/** « 5 h 50 » */
export function fmtMinutes(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? `${h} h` : `${h} h ${String(r).padStart(2, '0')}`;
}

const MONTHS = [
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

/** « 3 nov. » depuis « 2026-11-03 ». */
export function fmtDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ''}`.trim();
}

/** Nom d'exercice affichable (court, sans retour à la ligne). */
export function exerciseLabel(name: string | undefined, id: string): string {
  const n = (name ?? '').replace(/\s+/g, ' ').trim();
  return (n || id).slice(0, 40);
}

// ─── Constats ────────────────────────────────────────────────────────────────

export const CT = {
  perfBaisseDeux: (ex: string, pct: number): string =>
    `Ta charge estimée sur ${ex} est ${fmt(pct)} % sous tes dernières séances, deux fois de suite.`,
  perfBaisseExercices: (n: number): string =>
    `Ta charge estimée est sous tes dernières séances sur ${n} exercices de ta dernière séance.`,
  perfBaisseUne: (ex: string, pct: number): string =>
    `Ta charge estimée sur ${ex} est ${fmt(pct)} % sous tes dernières séances, une seule fois : à confirmer.`,
  perfHausse: (ex: string, pct: number): string =>
    `Ta charge estimée progresse sur ${ex} (${signed(pct)} % par rapport à tes dernières séances).`,
  perfRecord: (ex: string): string =>
    `Meilleure charge estimée de tes dernières semaines sur ${ex}.`,
  rpeHausse: (ex: string): string =>
    `Sur ${ex}, la même charge t'a paru plus dure deux fois de suite (RPE notée plus haute d'au moins 1 point).`,
  vfcBasse: (pct: number, index: string): string =>
    `Tes mesures de la montre indiquent une VFC (${index}) sous ta zone habituelle sur 7 jours : ${signed(pct)} % par rapport à tes 4 dernières semaines.`,
  vfcHaute: (pct: number, index: string): string =>
    `Tes mesures de la montre indiquent une VFC (${index}) au-dessus de ta zone habituelle sur 7 jours : ${signed(pct)} % par rapport à tes 4 dernières semaines.`,
  fcrHaute: (bpm: number): string =>
    `Tes mesures de la montre indiquent une FC au repos plus haute que d'habitude : ${signed(bpm)} bpm en moyenne sur 7 jours.`,
  sommeilCourt: (n: number, mean: number): string =>
    `Tes ${n} dernières nuits mesurées sont courtes : ${fmtMinutes(mean)} en moyenne.`,
  sommeilPlusCourt: (n: number, mean: number, deltaMin: number): string =>
    `Tes ${n} dernières nuits mesurées sont plus courtes que d'habitude : ${fmtMinutes(mean)} en moyenne, ${fmtMinutes(deltaMin)} de moins que tes 4 dernières semaines.`,
  formeBasse: (score: number): string =>
    `Tu as indiqué une forme basse aujourd'hui (${score}/100).`,
  formeBonne: (score: number): string => `Tu as indiqué être en forme aujourd'hui (${score}/100).`,
  energieBasse: (n: number, of: number): string =>
    `Tu as indiqué une énergie basse sur ${n} de tes ${of} derniers check-ins.`,
  courbatures: (): string => `Tu as indiqué des courbatures fortes aujourd'hui.`,
  deficit: (kcal: number): string =>
    `Kinetic estime que tu manges environ ${fmt(kcal)} kcal par jour sous ta maintenance depuis 2 semaines.`,
  proteines: (gPerKg: number): string =>
    `Tes protéines notées tournent autour de ${fmt(gPerKg, 1)} g par kg de poids, sous le repère de 1,6 g/kg.`,
  pertePoids: (kgPerWeek: number): string =>
    `Ton poids baisse d'environ ${fmt(kgPerWeek, 1)} kg par semaine, plus de 1 % de ton poids.`,
  bbBas: (pts: number): string =>
    `Le Body Battery de ta montre est plus bas que d'habitude (${signed(pts)} points) : score de la montre, méthode non publiée, non compté.`,
  stressHaut: (pts: number): string =>
    `Le stress indiqué par ta montre est plus haut que d'habitude (${signed(pts)} points) : score de la montre, méthode non publiée, non compté.`,
  vfcPasAssez: (n: number, need: number): string =>
    `Pas encore assez de mesures de VFC de la même source pour comparer (${n} sur ${need}).`,
  sourcesVfc: (now: string, before: string): string =>
    `Tes mesures de VFC viennent de deux sources (${before}, puis ${now}) qui ne se comparent pas : la comparaison repart avec ${now}.`,
} as const;

/** « Garmin », « Health Connect », « Apple Santé ». */
export const SOURCE_NAMES: Readonly<Record<'sante' | 'hc' | 'garmin', string>> = {
  sante: 'Apple Santé',
  hc: 'Health Connect',
  garmin: 'Garmin',
};

// ─── Ce qui manque ───────────────────────────────────────────────────────────

export const MANQUE = {
  performance: '5 séances d’un même exercice sur 6 semaines',
  vfcReference: '2 semaines de VFC avec la même montre',
  vfcSemaine: '4 mesures de VFC sur les 7 derniers jours',
  fcr: '2 semaines de FC au repos avec la même montre',
  sommeil: '2 nuits mesurées sur les 3 dernières',
  ressenti: 'un check-in « Forme du jour » récent',
} as const;

// ─── Synthèse ────────────────────────────────────────────────────────────────

export const ST = {
  insuffisantTitre: 'Pas assez de données pour croiser',
  insuffisant: (manque: readonly string[]): string =>
    manque.length
      ? `Pour croiser tes données, il manque : ${manque.join(' ; ')}.`
      : 'Pour croiser tes données, il manque encore quelques jours de mesures.',
  contradictionTitre: 'Tes données ne vont pas dans le même sens',
  contradictionVfcPerf:
    'Ta VFC est un peu basse, mais tes charges progressent. Les données ne vont pas dans le même sens : rien à changer pour l’instant.',
  contradiction:
    'Certains signaux vont vers la fatigue, d’autres non. Les données ne vont pas dans le même sens : rien à changer pour l’instant.',
  adaptationTitre: 'Plusieurs signaux vont dans le même sens',
  adaptationFin:
    'Tu peux adapter la séance d’aujourd’hui, ou la garder telle quelle. C’est une piste, pas une certitude.',
  declarationTitre: 'Tu as indiqué une forme basse',
  declaration: 'Tu peux adapter la séance d’aujourd’hui, ou la garder telle quelle.',
  pisteTitre: 'Quelques signaux à garder en tête',
  pisteFin:
    'Ce n’est pas assez net pour changer ta séance. Leviers simples : un peu plus de sommeil et des repas réguliers.',
  observationTitre: 'À surveiller',
  observation: 'Un seul signal ne suffit pas pour conclure.',
  stableTitre: 'Rien de particulier',
  stable: 'Tes données sont dans ta zone habituelle.',
  contexte: (phrases: readonly string[]): string => `À noter : ${phrases.join(' ')}`,
} as const;

/** Phrase de persistance (P6) : jamais en rouge, jamais en notification. */
export const COACH_PRO_TEXT =
  'Ces signaux reviennent depuis environ deux semaines. Si tu te sens fatigué sans raison claire, en parler à un professionnel de santé ou du sport peut t’aider à y voir plus clair.';

/** Ligne « Limites » de « Pourquoi ? ». */
export const COACH_LIMITES: readonly string[] = [
  'Les montres estiment la VFC, la FC au repos et le sommeil : Kinetic compare tes mesures à elles-mêmes, jamais à une valeur absolue.',
  'Les phases de sommeil des montres sont peu précises : non utilisées.',
  'Body Battery et stress sont des scores de la montre (méthode non publiée) : affichés, jamais comptés.',
  'La RPE est pré-remplie à 8 si tu ne la changes pas : la charge estimée en dépend.',
];

/** Pied de « Pourquoi ? ». */
export const COACH_FOOTER = 'Ce sont des repères, pas un avis médical.';

// ─── Feuille « Pourquoi ? » (page Séances) ───────────────────────────────────

/** D'où vient le fait (clé : `CoachSource` de coach.domain). */
export const SOURCE_LABELS: Readonly<Record<string, string>> = {
  seances: 'tes séances',
  checkin: 'ton check-in',
  pesees: 'tes pesées',
  nutrition: 'ton journal alimentaire',
  'montre:garmin': 'montre (Garmin)',
  'montre:hc': 'montre (Health Connect)',
  'montre:sante': 'montre (Apple Santé)',
  kinetic: 'calcul de Kinetic',
};

export const CONFIANCE_LABELS: Readonly<Record<string, string>> = {
  faible: 'confiance faible',
  moderee: 'confiance modérée',
  bonne: 'bonne confiance',
};

const UNITS: Readonly<Record<string, string>> = { pts: ' points', '%': ' %' };
const span = (du: string, au: string): string =>
  du === au ? `le ${fmtDay(au)}` : `du ${fmtDay(du)} au ${fmtDay(au)}`;
const releves = (n: number): string => `${n} relevé${n > 1 ? 's' : ''}`;

export const WHY = {
  titre: 'Pourquoi ?',
  periode: (du: string, au: string, n: number): string =>
    `Période : ${span(du, au)} (${releves(n)})`,
  reference: (du: string, au: string, n: number): string =>
    `Comparé à : ${span(du, au)} (${releves(n)})`,
  /** Écart et bruit habituel (bruit 0 : repère fixe, sans variation habituelle). */
  ecart: (valeur: number, unite: string, bruit: number): string => {
    const u = UNITS[unite] ?? ` ${unite}`;
    return bruit > 0
      ? `Écart : ${signed(valeur, 1)}${u} (variation habituelle : ${fmt(bruit, 1)}${u})`
      : `Écart au repère : ${signed(valeur, 1)}${u}`;
  },
  nonCompte: 'non compté',
  manque: 'Ce qui manque pour croiser',
  aSavoir: 'À savoir',
  limites: 'Limites',
} as const;

// ─── Options d'adaptation ────────────────────────────────────────────────────

export const OPTION_TEXTS: Readonly<Record<AdaptationChoix, { libelle: string; detail: string }>> =
  {
    garder: {
      libelle: 'Même charge',
      detail: 'Tu gardes la charge et les reps de ta dernière séance, sans en ajouter.',
    },
    moins_une_serie: {
      libelle: 'Une série de moins',
      detail: 'Même plan, une série de travail en moins sur chaque exercice.',
    },
    moins_de_series: {
      libelle: 'Même charge, moins de séries',
      detail: 'Tu gardes ta charge et tu retires un tiers à la moitié des séries.',
    },
    rpe_moins_1: {
      libelle: 'Une rep en réserve de plus',
      detail: 'Même charge, RPE visée 1 point plus bas : tu t’arrêtes une rep plus tôt.',
    },
    alleger_10: {
      libelle: '−10 % et une série de moins',
      detail: 'Charge allégée de 10 % : la séance ne compte pas comme référence pour la suite.',
    },
    normal: {
      libelle: 'Séance normale',
      detail: 'Tu gardes le plan prévu.',
    },
  };

/** Puce ajoutée au plan adapté (« Pourquoi ce poids ? »). */
export const ADAPT_DETAIL: Readonly<Record<Exclude<AdaptationChoix, 'normal'>, string>> = {
  garder: 'Séance adaptée à ta demande : même charge que la dernière fois.',
  moins_une_serie: 'Séance adaptée à ta demande : une série de moins.',
  moins_de_series:
    'Semaine allégée : même charge que la dernière fois, un tiers à la moitié des séries en moins.',
  rpe_moins_1: 'Séance adaptée à ta demande : une rep en réserve de plus.',
  alleger_10: 'Séance adaptée à ta demande : −10 % et une série de moins.',
};

/** Charge déjà réduite par le plan (décharge, reprise) : pas « la même que la dernière fois ». */
export const ADAPT_REDUCED: Readonly<Partial<Record<AdaptationChoix, string>>> = {
  garder: 'Séance adaptée à ta demande : la charge est déjà réduite, rien à ajouter.',
  moins_de_series: 'Semaine allégée : un tiers à la moitié des séries en moins.',
};

/** −10 % impossible au pas de l'exercice (lightenWeight) : seule une série saute. */
export const ADAPT_KEPT =
  'Séance adaptée à ta demande : une série de moins. Le cran en dessous serait trop léger : on garde la charge.';

// ─── Libellés des données (« Pourquoi ? ») ───────────────────────────────────

export const DL = {
  e1rmDernieres: (ex: string): string => `Charge estimée ${ex}, dernières séances`,
  e1rmReference: (ex: string, n: number): string =>
    `Charge estimée ${ex}, médiane des ${n} séances d’avant`,
  seriesNotees: (ex: string): string => `Séries notées ${ex}`,
  vfcSemaine: (index: string, source: string): string =>
    `VFC (${index}, ${source}), moyenne 7 jours`,
  reference: (du: string, au: string): string => `Ta moyenne du ${du} au ${au}`,
  fcrSemaine: (source: string): string => `FC au repos (${source}), moyenne 7 jours`,
  ecart: 'Écart avec ta variation habituelle',
  nuits: (n: number): string => `Sommeil mesuré, ${n} dernières nuits (estimation de la montre)`,
  nuitsReference: 'Ta moyenne sur 4 semaines',
  checkIn: 'Check-in du jour',
  scoreForme: 'Score de forme (estimation Kinetic)',
  scoreSansSommeil: 'Score de forme sans le sommeil (estimation Kinetic, nuit déjà mesurée)',
  energie: 'Énergie notée, derniers check-ins',
  apports: 'Apports notés, moyenne',
  maintenance: 'Maintenance estimée',
  proteines: 'Protéines notées, moyenne',
  poids: 'Tendance du poids',
  bb: 'Body Battery, moyenne 7 jours (score de la montre)',
  stress: 'Stress, moyenne 7 jours (score de la montre)',
} as const;

// ─── Accueil et Récupération (lot 3) ─────────────────────────────────────────

/**
 * Phrase courte sous le titre de la synthèse (ligne de l'accueil, carte « Lecture croisée ») :
 * jamais alarmiste ; `stable` rassure, `insuffisant` dit ce qui manque.
 */
export const COURT = {
  stable: 'Tes données sont dans ta zone habituelle.',
  observation: 'Un seul signal : rien à changer pour l’instant.',
  piste: 'Pas assez net pour changer ta séance.',
  adaptation: 'Ta séance pourra te proposer de l’adapter.',
  contradiction: 'Rien à changer pour l’instant.',
  insuffisant: (manque: readonly string[]): string =>
    manque.length > 1
      ? `Il manque : ${manque[0]}, et ${manque.length - 1} autre${manque.length > 2 ? 's' : ''} donnée${manque.length > 2 ? 's' : ''} (voir « Pourquoi ? »).`
      : manque.length
        ? `Il manque : ${manque[0]}.`
        : 'Il manque encore quelques jours de mesures.',
} as const;

/** Carte « Lecture croisée » : état d'une famille sans constat. */
export const ETAT = {
  calme: 'Dans ta zone habituelle.',
  contexte: 'Rien à noter.',
  manque: (m: readonly string[]): string =>
    m.length ? `Pas assez de données : il manque ${m.join(' ; ')}.` : 'Pas assez de données.',
} as const;

/** Nature et source d'une famille sans constat (carte « Lecture croisée »). */
export const FAMILLE_SOURCES: Readonly<Record<CoachFamille, string>> = {
  performance: 'Déclaré · tes séances',
  physiologie: 'Mesure (estimation) · ta montre',
  sommeil: 'Mesure (estimation) · ta montre',
  ressenti: 'Déclaré · ton check-in',
  contexte: 'Déclaré · ton journal alimentaire et tes pesées · non compté',
};
