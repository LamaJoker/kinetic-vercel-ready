/**
 * Mobility Domain — onglet Récup › Mobilité : échauffer, gagner de l'amplitude sur un
 * exercice, souplesse générale, retour au calme.
 *
 * Ce fichier porte les TYPES, les accès au contenu et la vérification de cohérence du
 * contenu. Le contenu lui-même (mouvements, routines, tests, sources, textes) est dans
 * `mobility-library.domain.ts`, rangé dans le même lot à la demande (LAZY_CORE_COMPANIONS).
 *
 * Principes tirés des dossiers de recherche (références dans MOBILITY_SOURCES) :
 *  - échauffement de type RAMP : général → dynamique → activation → séries d'approche ;
 *  - statique avant la séance : au plus 30 s par muscle (60 s cumulées), jamais en dernier ;
 *  - souplesse : c'est le total de minutes par muscle et par semaine qui compte ;
 *  - aucune promesse de prévention des blessures.
 *
 * Pur — aucune dépendance, aucun I/O.
 */

import {
  MOBILITY_DRILLS,
  MOBILITY_GOALS,
  MOBILITY_PATTERN_LABELS,
  MOBILITY_ROUTINES,
  MOBILITY_SOURCES,
  ROM_TESTS,
} from './mobility-library.domain.js';

export type MobilityGoal = 'echauffer' | 'amplitude' | 'souplesse' | 'calme';

export type MobilityDrillCategory =
  | 'general'
  | 'dynamique'
  | 'activation'
  | 'mobilisation'
  | 'statique'
  | 'pnf'
  | 'en-charge'
  | 'calme';

export type MobilityJoint =
  | 'cheville'
  | 'genou'
  | 'hanche'
  | 'lombaires'
  | 'thoracique'
  | 'epaule'
  | 'coude-poignet';

/**
 * Même vocabulaire que MuscleRegion (muscle-map.domain) — redéclaré ici pour ne pas
 * importer ce lot ; un test vérifie l'inclusion.
 */
export type MobilityRegion =
  | 'chest'
  | 'shoulders'
  | 'biceps'
  | 'forearms'
  | 'core'
  | 'quads'
  | 'adductors'
  | 'calves'
  | 'traps'
  | 'upper_back'
  | 'lats'
  | 'rear_delts'
  | 'triceps'
  | 'lower_back'
  | 'glutes'
  | 'hamstrings';

/** Schémas de mouvement préparés (nommé ainsi : `MovementPattern` existe déjà ailleurs). */
export type MobilityPattern =
  | 'squat'
  | 'hinge'
  | 'fente'
  | 'hip-thrust'
  | 'poussee-h'
  | 'poussee-v'
  | 'tirage-v'
  | 'tirage-h';

/** A = méta-analyse / RS d'ECR ; B = RS sans MA, ECR, fiabilité, revue ; C = consensus, praticien. */
export type MobilityEvidence = 'A' | 'B' | 'C';

export type MobilityLevel = 'debutant' | 'intermediaire' | 'avance';

export type MobilityEquipment =
  | 'aucun'
  | 'elastique'
  | 'baton'
  | 'rouleau'
  | 'banc'
  | 'barre-fixe'
  | 'barre'
  | 'haltere'
  | 'kettlebell'
  | 'mur'
  | 'sangle'
  | 'cardio'
  | 'marche';

export type MobilitySourceKey =
  | 'jeffreys2007'
  | 'abad2011'
  | 'ribeiro2020'
  | 'mccrary2015'
  | 'fradkin2010'
  | 'fradkin2006'
  | 'lauersen2014'
  | 'kay2012'
  | 'simic2013'
  | 'behm2016'
  | 'behm2023'
  | 'opplert2018'
  | 'wiewelhove2019'
  | 'afonso2021'
  | 'alizadeh2023'
  | 'kay2023'
  | 'osullivan2012'
  | 'konrad2024'
  | 'konrad2024fr'
  | 'konrad2022'
  | 'konrad2025'
  | 'thomas2018'
  | 'ingram2025'
  | 'freitas2018'
  | 'weppler2010'
  | 'garber2011'
  | 'sharman2006'
  | 'vanhooren2018'
  | 'powden2015'
  | 'mayorga2014'
  | 'mayorga2014tt'
  | 'johnson2012'
  | 'vigotsky2016'
  | 'kim2015'
  | 'fong2011'
  | 'pallares2021'
  | 'warneke2024'
  | 'bennell1998'
  | 'banwell2019'
  | 'gill2020'
  | 'fleisig2022'
  | 'shimizu2022';

export interface MobilityDose {
  /** Séries (≥ 1). */
  sets: number;
  /** Répétitions par série (exclusif de `sec`). */
  reps?: number;
  /**
   * Durée d'un maintien ou d'un passage, en secondes (exclusif de `reps`). Pour le
   * contracté-relâché : durée d'un cycle complet (contraction, relâchement, maintien).
   */
  sec?: number;
  /** true → côté gauche puis côté droit (la dose vaut pour chaque côté). */
  perSide: boolean;
  /** Repos entre séries, en secondes (0 par défaut). */
  restSec?: number;
  /** Ex. « 3 s en descente ». */
  tempo?: string;
}

export interface MobilityDrill {
  /** kebab-case, préfixé par catégorie (gen-, dyn-, act-, mob-, st-, pnf-, ch-, calme-). */
  id: string;
  /** ≤ 40 caractères. */
  name: string;
  /** Nom usuel en salle ou chez le kiné, souvent anglais (« Couch stretch »), ≤ 40 caractères. */
  alias?: string;
  /** Schéma public/exercises/<illustration>.svg (« mob-… » à deux poses, ou schéma d'exercice). */
  illustration?: string;
  category: MobilityDrillCategory;
  joints: MobilityJoint[];
  /** Muscles étirés ou activés (le premier = principal). */
  regions: MobilityRegion[];
  /** Schémas de mouvement qu'il prépare. */
  prepares: MobilityPattern[];
  /** Ids du catalogue d'exercices visés en priorité (sq, bp, ohp…). */
  prepIds?: string[];
  /** Dose par défaut. */
  dose: MobilityDose;
  /** 3 à 5 phrases courtes. */
  cues: string[];
  /** 1 à 3 erreurs fréquentes. */
  mistakes: string[];
  /** Signaux d'arrêt propres au mouvement (sinon règles générales). */
  stop?: string[];
  /** Contre-indication ou précaution propre au mouvement. */
  caution?: string;
  level: MobilityLevel;
  equipment: MobilityEquipment[];
  /** Niveau de preuve de la MÉTHODE dans ce contexte (pas du geste précis). */
  evidence: MobilityEvidence;
  /** ≥ 1 clé de MOBILITY_SOURCES. */
  sources: MobilitySourceKey[];
}

export interface MobilityRoutineStep {
  drillId: string;
  /** Surcharge de la dose par défaut (version complète). */
  dose?: Partial<MobilityDose>;
  /** Surcharge supplémentaire en version courte (ex. cardio 120 s au lieu de 300 s). */
  shortDose?: Partial<MobilityDose>;
  /** Étape sautée en version courte. */
  optional?: boolean;
  /** Variante possible (ex. PNF à la place du statique). */
  altDrillId?: string;
  /** Ex. « seulement si ta cheville limite ta descente ». */
  note?: string;
}

export interface MobilityRoutine {
  id: string;
  goal: MobilityGoal;
  name: string;
  /** « Squat profond », « Haut du corps »… */
  target: string;
  /** Pour la sélection (échauffer / amplitude). */
  patterns: MobilityPattern[];
  /** 1-2 phrases : quand et pourquoi. */
  intro: string;
  /** Ordre IMPOSÉ (général → dynamique → activation → [statique court ≤ 30 s] → dynamique). */
  steps: MobilityRoutineStep[];
  /** Échauffer : dernière carte « séries d'approche dans ta séance ». */
  approachHint?: boolean;
  /** Amplitude / souplesse : « 3 à 5 fois par semaine ». */
  frequency?: string;
  /** Rappel affiché en fin de fiche (ex. « descends en amplitude complète »). */
  reminder?: string;
  /**
   * Amplitude avec plus de 60 s de maintien étiré sur un même muscle : à faire après la
   * séance ou un autre jour (affiche MOBILITY_AFTER_SESSION_HINT). Obligatoire dans ce
   * cas, vérifié par validateMobilityLibrary.
   */
  afterSessionOnly?: boolean;
  /** Souplesse : nombre de séances par semaine [min, max] qui donne le volume visé. */
  weeklySessions?: [number, number];
  sources: MobilitySourceKey[];
}

export type RomMeasure =
  | { kind: 'cm'; min: number; max: number; higherIsBetter: boolean }
  /**
   * Angle en degrés, mesurable avec le téléphone posé sur le segment (inclinomètre) :
   * « tibia » = inclinaison du tibia par rapport à la verticale (0° = tibia vertical),
   * « bras » = élévation du bras depuis le bras le long du corps (0° à 180°).
   */
  | { kind: 'deg'; min: number; max: number; higherIsBetter: boolean; sensor: RomSensor }
  /** Notes : la valeur la plus haute est la meilleure. */
  | { kind: 'grade'; grades: { value: number; label: string }[] };

/** Façon de mesurer un angle avec le téléphone (voir inclinometer.domain). */
export type RomSensor = 'tibia' | 'bras';

export interface RomInterpretation {
  label: string;
  when: string;
  evidence: MobilityEvidence;
  /** false → affiché comme « repère indicatif », jamais comme une norme. */
  verified: boolean;
}

export interface RomTest {
  id: string;
  name: string;
  joint: MobilityJoint;
  perSide: boolean;
  measure: RomMeasure;
  /** 3 à 6 étapes. */
  protocol: string[];
  interpret: RomInterpretation[];
  /** Écart gauche/droite signalé, dans l'unité du test (cm ou degrés, indicatif). */
  asymmetryCm?: number;
  correctiveRoutineId: string;
  correctiveDrillIds: string[];
  /** Retest entre [min, max] jours. */
  retestDays: [number, number];
  sources: MobilitySourceKey[];
}

export type MobilitySourceType =
  | 'MA'
  | 'RS'
  | 'ECR'
  | 'RN'
  | 'position'
  | 'fiabilite'
  | 'transversale'
  | 'praticien';

export interface MobilitySource {
  key: MobilitySourceKey;
  /** Citation courte : auteurs, revue, volume. */
  citation: string;
  year: number;
  type: MobilitySourceType;
  doi?: string;
  pmid?: string;
  url?: string;
  /** false → l'app affiche « non vérifié ». */
  verified: boolean;
  /** Ce qu'on en retient, en une ou deux phrases (rédigé par nous). */
  takeaway: string;
}

export interface MobilityGoalInfo {
  goal: MobilityGoal;
  label: string;
  /** Phrase d'explication honnête affichée sous le filtre. */
  intro: string;
  sources: MobilitySourceKey[];
}

export interface MobilitySafety {
  disclaimer: string;
  contraindications: string[];
  stopSignals: string[];
  rules: string[];
  sources: MobilitySourceKey[];
}

/** Données utilisateur (synchronisées, AUCUNE migration : KV générique). */
export interface MobilityLogEntry {
  id: string;
  routineId: string;
  version: 'courte' | 'complete';
  /** ISO. */
  doneAt: string;
  durationSec: number;
  stepsDone: number;
  stepsTotal: number;
  seanceTemplateId?: string;
  updatedAt: string;
}

export interface RomTestEntry {
  id: string;
  testId: string;
  /** AAAA-MM-JJ. */
  date: string;
  left?: number;
  right?: number;
  value?: number;
  note?: string;
  updatedAt: string;
}

// ─── Accès au contenu ───────────────────────────────────────────────────────

export function getMobilityDrill(id: string): MobilityDrill | null {
  return MOBILITY_DRILLS.find((d) => d.id === id) ?? null;
}

export function getMobilityRoutine(id: string): MobilityRoutine | null {
  return MOBILITY_ROUTINES.find((r) => r.id === id) ?? null;
}

export function getMobilitySource(key: string): MobilitySource | null {
  return MOBILITY_SOURCES.find((s) => s.key === key) ?? null;
}

export function getRomTest(id: string): RomTest | null {
  return ROM_TESTS.find((t) => t.id === id) ?? null;
}

export function mobilityRoutinesByGoal(goal: MobilityGoal): MobilityRoutine[] {
  return MOBILITY_ROUTINES.filter((r) => r.goal === goal);
}

/** Dose d'une étape : dose du mouvement, surcharge de l'étape, puis surcharge « courte ». */
export function stepDose(
  drill: MobilityDrill,
  step: MobilityRoutineStep,
  version: 'courte' | 'complete',
): MobilityDose {
  const full = { ...drill.dose, ...step.dose };
  return version === 'courte' ? { ...full, ...step.shortDose } : full;
}

// ─── Cohérence du contenu (utilisée par les tests) ───────────────────────────

export interface MobilityLibrary {
  sources: readonly MobilitySource[];
  drills: readonly MobilityDrill[];
  routines: readonly MobilityRoutine[];
  tests: readonly RomTest[];
  goals: readonly MobilityGoalInfo[];
}

/** Statique avant une séance : au plus 30 s par maintien, 60 s cumulées par muscle. */
export const WARMUP_STATIC_MAX_SEC = 30;
export const WARMUP_STATIC_MAX_TOTAL_SEC = 60;
/** Souplesse : au moins 5 min par muscle et par semaine (thomas2018). */
export const FLEXIBILITY_MIN_WEEKLY_SEC = 300;

const STATIC_CATEGORIES: readonly MobilityDrillCategory[] = ['statique', 'pnf'];

/** Maintien en position étirée : statique, contracté-relâché, ou position tenue en charge. */
function isHold(d: MobilityDrill, dose: MobilityDose): boolean {
  return STATIC_CATEGORIES.includes(d.category) || (d.category === 'en-charge' && !!dose.sec);
}

/**
 * Secondes de maintien étiré par muscle (par côté) pour une version de la routine. Une
 * variante (`altDrillId`) compte si elle charge davantage le muscle que l'étape d'origine.
 */
export function routineHoldSecByRegion(
  r: MobilityRoutine,
  version: 'courte' | 'complete',
  find: (id: string) => MobilityDrill | null | undefined = getMobilityDrill,
): Map<MobilityRegion, number> {
  const out = new Map<MobilityRegion, number>();
  for (const s of r.steps) {
    if (version === 'courte' && s.optional) continue;
    const perRegion = new Map<MobilityRegion, number>();
    const candidates: MobilityRoutineStep[] = s.altDrillId ? [s, { drillId: s.altDrillId }] : [s];
    for (const candidate of candidates) {
      const d = find(candidate.drillId);
      if (!d) continue;
      const dose = stepDose(d, candidate, version);
      if (!isHold(d, dose)) continue;
      for (const region of d.regions) {
        perRegion.set(region, Math.max(perRegion.get(region) ?? 0, (dose.sec ?? 0) * dose.sets));
      }
    }
    for (const [region, sec] of perRegion) out.set(region, (out.get(region) ?? 0) + sec);
  }
  return out;
}

function isPositiveInt(n: unknown): boolean {
  return typeof n === 'number' && Number.isInteger(n) && n > 0;
}

function doseErrors(where: string, dose: MobilityDose): string[] {
  const out: string[] = [];
  if (!isPositiveInt(dose.sets)) out.push(`${where} : séries invalides`);
  const hasReps = dose.reps !== undefined;
  const hasSec = dose.sec !== undefined;
  if (hasReps === hasSec) out.push(`${where} : il faut reps OU sec`);
  if (hasReps && !isPositiveInt(dose.reps)) out.push(`${where} : reps invalides`);
  if (hasSec && !isPositiveInt(dose.sec)) out.push(`${where} : durée invalide`);
  if (dose.restSec !== undefined && !(dose.restSec >= 0)) out.push(`${where} : repos invalide`);
  return out;
}

function duplicates(ids: readonly string[]): string[] {
  return ids.filter((id, i) => ids.indexOf(id) !== i);
}

function sourcesErrors(where: string, keys: readonly string[], known: Set<string>): string[] {
  if (keys.length === 0) return [`${where} : aucune source`];
  return keys.filter((k) => !known.has(k)).map((k) => `${where} : source inconnue ${k}`);
}

function blank(s: string | undefined): boolean {
  return !s || s.trim().length === 0;
}

function drillErrors(d: MobilityDrill, known: Set<string>): string[] {
  const w = `mouvement ${d.id}`;
  const out = [...doseErrors(w, d.dose), ...sourcesErrors(w, d.sources, known)];
  if (blank(d.name) || d.name.length > 40) out.push(`${w} : nom vide ou trop long`);
  if (d.alias !== undefined && (blank(d.alias) || d.alias.length > 40))
    out.push(`${w} : nom usuel vide ou trop long`);
  if (d.illustration !== undefined && !/^[a-z0-9-]+$/.test(d.illustration))
    out.push(`${w} : schéma invalide`);
  if (d.cues.length < 3 || d.cues.length > 5) out.push(`${w} : 3 à 5 consignes`);
  if (d.mistakes.length < 1 || d.mistakes.length > 3) out.push(`${w} : 1 à 3 erreurs`);
  if ([...d.cues, ...d.mistakes, ...(d.stop ?? [])].some(blank)) out.push(`${w} : texte vide`);
  if (d.caution !== undefined && blank(d.caution)) out.push(`${w} : précaution vide`);
  if (d.joints.length === 0 || d.regions.length === 0) out.push(`${w} : zones manquantes`);
  if (d.equipment.length === 0) out.push(`${w} : matériel manquant`);
  return out;
}

/** Règles RAMP d'une routine d'échauffement, pour une version donnée. */
function warmupErrors(
  r: MobilityRoutine,
  drills: Map<string, MobilityDrill>,
  version: 'courte' | 'complete',
): string[] {
  const w = `routine ${r.id} (${version})`;
  const out: string[] = [];
  const steps = r.steps.filter((s) => version === 'complete' || !s.optional);
  const items = steps.flatMap((s) => {
    const d = drills.get(s.drillId);
    return d ? [{ d, dose: stepDose(d, s, version) }] : [];
  });
  if (items[0]?.d.category !== 'general') out.push(`${w} : doit commencer par le général`);
  // RAMP : le général ouvre, puis un mouvement dynamique avant toute activation ou maintien.
  if (items.slice(1).some(({ d }) => d.category === 'general'))
    out.push(`${w} : le général ne vient qu'en premier`);
  if (items.length > 1 && items[1]!.d.category !== 'dynamique')
    out.push(`${w} : un mouvement dynamique doit suivre le général`);
  if (!r.approachHint) out.push(`${w} : rappel des séries d'approche manquant`);
  let lastStatic = -1;
  let lastDynamic = -1;
  items.forEach(({ d, dose }, i) => {
    if (d.category === 'dynamique') lastDynamic = i;
    if (!STATIC_CATEGORIES.includes(d.category)) return;
    lastStatic = i;
    if (d.category === 'pnf') out.push(`${w} : pas de PNF avant la séance`);
    if ((dose.sec ?? 0) > WARMUP_STATIC_MAX_SEC) out.push(`${w} : statique > 30 s`);
    if ((dose.sec ?? 0) * dose.sets > WARMUP_STATIC_MAX_TOTAL_SEC)
      out.push(`${w} : statique > 60 s cumulées`);
  });
  if (lastStatic >= 0 && lastStatic > lastDynamic)
    out.push(`${w} : le statique doit être suivi d'un mouvement dynamique`);
  for (const [region, sec] of routineHoldSecByRegion(r, version, (id) => drills.get(id))) {
    if (sec > WARMUP_STATIC_MAX_TOTAL_SEC) out.push(`${w} : statique > 60 s sur ${region}`);
  }
  return out;
}

function routineErrors(
  r: MobilityRoutine,
  drills: Map<string, MobilityDrill>,
  known: Set<string>,
): string[] {
  const w = `routine ${r.id}`;
  const out = sourcesErrors(w, r.sources, known);
  if (blank(r.name) || blank(r.target) || blank(r.intro)) out.push(`${w} : texte vide`);
  if (r.steps.length === 0 || r.steps.every((s) => s.optional))
    out.push(`${w} : aucune étape obligatoire`);
  for (const s of r.steps) {
    const d = drills.get(s.drillId);
    if (!d) {
      out.push(`${w} : mouvement inconnu ${s.drillId}`);
      continue;
    }
    if (s.altDrillId !== undefined && !drills.has(s.altDrillId))
      out.push(`${w} : variante inconnue ${s.altDrillId}`);
    if (s.note !== undefined && blank(s.note)) out.push(`${w} : note vide`);
    out.push(...doseErrors(`${w} › ${s.drillId}`, stepDose(d, s, 'complete')));
    out.push(...doseErrors(`${w} › ${s.drillId} (courte)`, stepDose(d, s, 'courte')));
  }
  if (r.goal === 'echauffer') {
    out.push(...warmupErrors(r, drills, 'complete'), ...warmupErrors(r, drills, 'courte'));
  }
  const holds = routineHoldSecByRegion(r, 'complete', (id) => drills.get(id));
  const longHold = [...holds.values()].some((sec) => sec > WARMUP_STATIC_MAX_TOTAL_SEC);
  // Souplesse et retour au calme se font déjà après la séance ; l'amplitude peut se glisser avant.
  if (longHold && r.goal === 'amplitude' && !r.afterSessionOnly)
    out.push(`${w} : plus de 60 s de statique par muscle, à marquer « après la séance »`);
  if (r.goal === 'souplesse') out.push(...flexibilityErrors(r, drills));
  return out;
}

/** Souplesse : la version courte, au rythme minimal annoncé, atteint 5 min par muscle. */
function flexibilityErrors(r: MobilityRoutine, drills: Map<string, MobilityDrill>): string[] {
  const w = `routine ${r.id}`;
  const weekly = r.weeklySessions;
  if (!weekly) return [`${w} : nombre de séances par semaine manquant`];
  const [a, b] = weekly;
  if (!isPositiveInt(a) || !isPositiveInt(b) || a > b)
    return [`${w} : séances par semaine invalides`];
  const out: string[] = [];
  for (const [region, sec] of routineHoldSecByRegion(r, 'courte', (id) => drills.get(id))) {
    if (sec * a < FLEXIBILITY_MIN_WEEKLY_SEC)
      out.push(`${w} : moins de 5 min par semaine sur ${region}`);
  }
  return out;
}

function testErrors(
  t: RomTest,
  routines: Set<string>,
  drills: Map<string, MobilityDrill>,
  known: Set<string>,
): string[] {
  const w = `test ${t.id}`;
  const out = sourcesErrors(w, t.sources, known);
  if (blank(t.name)) out.push(`${w} : nom vide`);
  if (t.protocol.length < 3 || t.protocol.length > 6) out.push(`${w} : 3 à 6 étapes`);
  if (t.protocol.some(blank)) out.push(`${w} : étape vide`);
  if (t.interpret.length === 0) out.push(`${w} : aucun repère`);
  if (t.interpret.some((i) => blank(i.label) || blank(i.when))) out.push(`${w} : repère vide`);
  if (!routines.has(t.correctiveRoutineId)) out.push(`${w} : routine corrective inconnue`);
  for (const id of t.correctiveDrillIds) {
    if (!drills.has(id)) out.push(`${w} : mouvement correctif inconnu ${id}`);
  }
  const [a, b] = t.retestDays;
  if (!isPositiveInt(a) || !isPositiveInt(b) || a > b) out.push(`${w} : délai de retest invalide`);
  const m = t.measure;
  if (m.kind === 'grade' ? m.grades.length < 2 : !(m.min < m.max))
    out.push(`${w} : mesure invalide`);
  if (t.asymmetryCm !== undefined && !(t.asymmetryCm > 0)) out.push(`${w} : écart invalide`);
  return out;
}

/**
 * Vérifie le contenu : ids uniques, références existantes, doses cohérentes, textes
 * non vides, règles d'échauffement (statique ≤ 30 s, ≤ 60 s cumulées, jamais en dernier,
 * pas de PNF). Renvoie la liste des erreurs (vide si tout va bien).
 */
export function validateMobilityLibrary(lib: Partial<MobilityLibrary> = {}): string[] {
  const sources = lib.sources ?? MOBILITY_SOURCES;
  const drillList = lib.drills ?? MOBILITY_DRILLS;
  const routineList = lib.routines ?? MOBILITY_ROUTINES;
  const tests = lib.tests ?? ROM_TESTS;
  const goals = lib.goals ?? MOBILITY_GOALS;
  const known = new Set<string>(sources.map((s) => s.key));
  const drills = new Map(drillList.map((d) => [d.id, d]));
  const routineIds = new Set(routineList.map((r) => r.id));
  const out: string[] = [];
  for (const [what, ids] of [
    ['source', sources.map((s) => s.key)],
    ['mouvement', drillList.map((d) => d.id)],
    ['routine', routineList.map((r) => r.id)],
    ['test', tests.map((t) => t.id)],
  ] as const) {
    for (const id of duplicates(ids)) out.push(`${what} en double : ${id}`);
  }
  for (const s of sources) {
    if (blank(s.citation) || blank(s.takeaway)) out.push(`source ${s.key} : texte vide`);
  }
  for (const d of drillList) out.push(...drillErrors(d, known));
  const aliases = drillList.flatMap((d) => (d.alias ? [d.alias.toLowerCase()] : []));
  for (const a of duplicates(aliases)) out.push(`nom usuel en double : ${a}`);
  for (const r of routineList) out.push(...routineErrors(r, drills, known));
  for (const t of tests) out.push(...testErrors(t, routineIds, drills, known));
  for (const g of goals) {
    out.push(...sourcesErrors(`objectif ${g.goal}`, g.sources, known));
    if (!routineList.some((r) => r.goal === g.goal)) out.push(`objectif ${g.goal} : vide`);
  }
  return out;
}

// ─── Lecteur guidé ──────────────────────────────────────────────────────────

export type MobilityVersion = 'courte' | 'complete';

/** Une étape du lecteur : une série d'un mouvement, d'un côté (ou des deux). */
export interface MobilityPlayerStep {
  /** Rang dans le lecteur (0 = première). */
  index: number;
  /** Rang de l'étape dans la routine (pour regrouper « Fait » et l'historique). */
  stepIndex: number;
  drillId: string;
  name: string;
  /** Série courante (1 = première) et nombre de séries. */
  set: number;
  sets: number;
  side: 'G' | 'D' | null;
  /** Durée chronométrée, ou null pour une étape à répétitions. */
  sec: number | null;
  reps: number | null;
  /** Pause avant l'étape : 5 s « Prépare-toi », 3 s au changement de côté, repos entre séries. */
  transitionSec: number;
  /** Consigne clé affichée pendant l'étape. */
  cue: string;
  /** Note de la routine (« seulement si ta cheville limite… »). */
  note?: string;
}

/** Secondes estimées par répétition, pour la durée d'une étape à répétitions. */
export const MOBILITY_REP_SEC = 3;
/** Pause « Prépare-toi » avant chaque nouveau mouvement. */
export const MOBILITY_PREP_SEC = 5;
/** Pause au changement de côté (et minimum entre deux séries). */
export const MOBILITY_SIDE_SEC = 3;

/** Étapes de la routine retenues pour une version (les optionnelles sautent en courte). */
export function routineSteps(r: MobilityRoutine, version: MobilityVersion): MobilityRoutineStep[] {
  return r.steps.filter((s) => version === 'complete' || !s.optional);
}

/**
 * Déplie une routine pour le lecteur : séries × côtés, dans l'ordre imposé.
 * Ordre d'un mouvement « par côté » en 2 séries : S1 G, S1 D, S2 G, S2 D.
 */
export function buildPlayerSteps(
  r: MobilityRoutine,
  version: MobilityVersion,
  find: (id: string) => MobilityDrill | null | undefined = getMobilityDrill,
): MobilityPlayerStep[] {
  const out: MobilityPlayerStep[] = [];
  r.steps.forEach((s, stepIndex) => {
    if (version === 'courte' && s.optional) return;
    const d = find(s.drillId);
    if (!d) return;
    const dose = stepDose(d, s, version);
    const sides: Array<'G' | 'D' | null> = dose.perSide ? ['G', 'D'] : [null];
    for (let set = 1; set <= dose.sets; set++) {
      sides.forEach((side, k) => {
        const transitionSec =
          set === 1 && k === 0
            ? MOBILITY_PREP_SEC
            : k > 0
              ? MOBILITY_SIDE_SEC
              : Math.max(dose.restSec ?? 0, MOBILITY_SIDE_SEC);
        out.push({
          index: out.length,
          stepIndex,
          drillId: d.id,
          name: d.name,
          set,
          sets: dose.sets,
          side,
          sec: dose.sec ?? null,
          reps: dose.sec !== undefined ? null : (dose.reps ?? null),
          transitionSec,
          cue: d.cues[0] ?? '',
          ...(s.note ? { note: s.note } : {}),
        });
      });
    }
  });
  return out;
}

/** Durée d'une étape du lecteur, transition comprise (répétitions : 3 s chacune). */
export function playerStepSec(p: MobilityPlayerStep): number {
  return p.transitionSec + (p.sec ?? (p.reps ?? 0) * MOBILITY_REP_SEC);
}

/** Durée estimée d'une routine, en secondes (transitions et changements de côté compris). */
export function routineDurationSec(
  r: MobilityRoutine,
  version: MobilityVersion,
  find: (id: string) => MobilityDrill | null | undefined = getMobilityDrill,
): number {
  return buildPlayerSteps(r, version, find).reduce((t, p) => t + playerStepSec(p), 0);
}

/** « 2 × 10 par côté », « 30 s », « 2 × 60 s par côté ». */
export function formatMobilityDose(dose: MobilityDose): string {
  const unit =
    dose.sec !== undefined
      ? dose.sec >= 60 && dose.sec % 60 === 0
        ? `${dose.sec / 60} min`
        : `${dose.sec} s`
      : `${dose.reps ?? 0}`;
  const base = dose.sets > 1 ? `${dose.sets} × ${unit}` : unit;
  return dose.perSide ? `${base} par côté` : base;
}

/**
 * Avertissement d'un statique (ou contracté-relâché) long : au-delà de 60 s par muscle,
 * il gêne la force juste après (kay2012, behm2016). Null si rien à signaler.
 */
export function staticWarning(dose: MobilityDose, category: MobilityDrillCategory): string | null {
  if (!STATIC_CATEGORIES.includes(category)) return null;
  if ((dose.sec ?? 0) * dose.sets <= WARMUP_STATIC_MAX_TOTAL_SEC) return null;
  return 'Au-delà de 60 s par muscle, fais-le plutôt après la séance.';
}

// ─── Schéma de mouvement d'un exercice (filtre « Prépare », échauffement suggéré) ───

/** Ids du catalogue (exercises.v1.json) par schéma ; trap_dl est à la fois squat et hinge. */
export const MOBILITY_PATTERN_EXERCISES: Readonly<Record<MobilityPattern, readonly string[]>> = {
  squat: [
    'sq',
    'fsq',
    'box_sq',
    'pause_sq',
    'zercher',
    'gobsquat',
    'legpress',
    'hacksquat',
    'pistol',
    'jump_squat',
    'trap_dl',
  ],
  hinge: [
    'dl',
    'rdl',
    'sumo',
    'rack_pull',
    'goodmorning',
    'slrdl',
    'pull_through',
    'kettleswing',
    'back_ext',
    'hyper_ext',
    'powerclean',
    'nordicham',
    'legcurl',
    'trap_dl',
  ],
  fente: ['lunges', 'rev_lunge', 'bss', 'stepup'],
  'hip-thrust': ['hipthrust', 'cable_glute', 'glute_kick'],
  'poussee-h': [
    'bp',
    'ibp',
    'declinebp',
    'floor_press',
    'cgbp',
    'jm_press',
    'dbbp',
    'dbibp',
    'db_fly',
    'fly',
    'lowfly',
    'highfly',
    'chest_mach',
    'pecdeck',
    'pushup',
    'dip',
    'ring_dip',
  ],
  'poussee-v': [
    'ohp',
    'pushpress',
    'db_ohp',
    'arnold',
    'machohp',
    'hspu',
    'log_press',
    'kb_press',
    'landmine_p',
    'snatch',
    'kb_snatch',
    'db_snatch',
    'kb_thruster',
    'tgu',
  ],
  'tirage-v': ['pullup', 'ctb', 'muscleup', 'lat', 'strpulldown', 'pullover'],
  'tirage-h': [
    'row',
    'pendlay',
    'tbrow',
    'sarow',
    'cableRow',
    'chestRow',
    'invrow',
    'ring_row',
    'landmine_r',
    'facepull',
  ],
};

/** Repli d'un exercice perso : schéma déduit de son premier muscle. */
const PATTERN_BY_MUSCLE: Readonly<Record<string, MobilityPattern>> = {
  quads: 'squat',
  calves: 'squat',
  hamstrings: 'hinge',
  posterior: 'hinge',
  lower_back: 'hinge',
  glutes: 'hip-thrust',
  chest: 'poussee-h',
  shoulders: 'poussee-v',
  back: 'tirage-h',
  lats: 'tirage-h',
  upper_back: 'tirage-h',
};

/** Tous les schémas d'un exercice du catalogue (trap_dl : squat et hinge), sinon le repli. */
export function exercisePatterns(id: string, muscles: readonly string[] = []): MobilityPattern[] {
  const found = (Object.keys(MOBILITY_PATTERN_EXERCISES) as MobilityPattern[]).filter((p) =>
    MOBILITY_PATTERN_EXERCISES[p].includes(id),
  );
  if (found.length > 0) return found;
  const byMuscle = muscles[0] !== undefined ? PATTERN_BY_MUSCLE[muscles[0]] : undefined;
  return byMuscle ? [byMuscle] : [];
}

/**
 * Schéma principal d'un exercice, ou null (isolation des bras, gainage, cardio) : un
 * exercice perso se rabat sur son premier muscle.
 */
export function patternOfExercise(
  id: string,
  muscles: readonly string[] = [],
): MobilityPattern | null {
  return exercisePatterns(id, muscles)[0] ?? null;
}

// ─── Journal des routines faites ─────────────────────────────────────────────

/** Plafond du journal synchronisé. */
export const MOBILITY_LOG_MAX = 300;
/** Part minimale des étapes faites pour enregistrer une routine. */
export const MOBILITY_LOG_MIN_RATIO = 0.5;

/** Ajoute (ou remplace, même id) une entrée ; tri du plus récent au plus ancien, plafonné. */
export function appendMobilityLog(
  log: readonly MobilityLogEntry[],
  entry: MobilityLogEntry,
  max = MOBILITY_LOG_MAX,
): MobilityLogEntry[] {
  return [...log.filter((e) => e.id !== entry.id), entry]
    .sort((a, b) => (a.doneAt < b.doneAt ? 1 : a.doneAt > b.doneAt ? -1 : 0))
    .slice(0, Math.max(0, max));
}

/** Journal lu depuis le stockage : entrées valides seulement, du plus récent au plus ancien. */
export function normalizeMobilityLog(raw: unknown): MobilityLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const ok = raw.filter(
    (e): e is MobilityLogEntry =>
      !!e &&
      typeof e === 'object' &&
      typeof (e as MobilityLogEntry).id === 'string' &&
      typeof (e as MobilityLogEntry).routineId === 'string' &&
      typeof (e as MobilityLogEntry).doneAt === 'string' &&
      Number.isFinite((e as MobilityLogEntry).durationSec),
  );
  return [...ok].sort((a, b) => (a.doneAt < b.doneAt ? 1 : a.doneAt > b.doneAt ? -1 : 0));
}

/** Vrai si assez d'étapes ont été faites pour enregistrer la routine (au moins la moitié). */
export function shouldLogMobility(stepsDone: number, stepsTotal: number): boolean {
  return stepsTotal > 0 && stepsDone / stepsTotal >= MOBILITY_LOG_MIN_RATIO;
}

function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export interface MobilityLogSummary {
  /** Routines faites sur les 7 derniers jours (aujourd'hui compris). */
  count: number;
  /** Minutes sur les 7 derniers jours (arrondies). */
  minutes: number;
  /** Jours d'affilée avec au moins une routine, jusqu'à aujourd'hui (ou hier). */
  streakDays: number;
  /** Minutes sur 7 jours par objectif. */
  minutesByGoal: Record<MobilityGoal, number>;
}

/** Résumé de la semaine (7 derniers jours, heure locale) et série de jours. */
export function mobilityLogSummary(
  log: readonly MobilityLogEntry[],
  now: Date,
  find: (id: string) => MobilityRoutine | null | undefined = getMobilityRoutine,
): MobilityLogSummary {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const days = new Set<string>();
  const byGoal: Record<MobilityGoal, number> = {
    echauffer: 0,
    amplitude: 0,
    souplesse: 0,
    calme: 0,
  };
  let count = 0;
  let sec = 0;
  for (const e of log) {
    const t = new Date(e.doneAt);
    if (Number.isNaN(t.getTime())) continue;
    days.add(dayKey(t));
    if (t < start || t > now) continue;
    count++;
    sec += e.durationSec;
    const goal = find(e.routineId)?.goal;
    if (goal) byGoal[goal] += e.durationSec;
  }
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streakDays = 0;
  while (days.has(dayKey(cursor))) {
    streakDays++;
    cursor.setDate(cursor.getDate() - 1);
  }
  const min = (s: number) => Math.round(s / 60);
  return {
    count,
    minutes: min(sec),
    streakDays,
    minutesByGoal: {
      echauffer: min(byGoal.echauffer),
      amplitude: min(byGoal.amplitude),
      souplesse: min(byGoal.souplesse),
      calme: min(byGoal.calme),
    },
  };
}

export interface MobilityWeek {
  /** Lundi de la semaine (AAAA-MM-JJ, heure locale). */
  start: string;
  /** Routines faites dans la semaine. */
  count: number;
  /** Minutes de la semaine (arrondies). */
  minutes: number;
}

/** Lundi (heure locale, minuit) de la semaine d'une date. */
function mondayOf(d: Date): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() - ((out.getDay() + 6) % 7));
  return out;
}

/**
 * Semaines (du lundi au dimanche, heure locale) de la plus ancienne à la semaine en cours :
 * routines et minutes de chacune, semaines vides comprises. Entrées futures ignorées.
 */
export function mobilityWeeks(
  log: readonly MobilityLogEntry[],
  now: Date,
  weeks = 12,
): MobilityWeek[] {
  const n = Math.max(1, Math.floor(weeks));
  const current = mondayOf(now);
  const starts: Date[] = [];
  for (let i = n - 1; i >= 0; i--) {
    starts.push(new Date(current.getFullYear(), current.getMonth(), current.getDate() - 7 * i));
  }
  const sec = new Array<number>(n).fill(0);
  const count = new Array<number>(n).fill(0);
  for (const e of log) {
    const t = new Date(e.doneAt);
    if (Number.isNaN(t.getTime()) || t > now || t < starts[0]!) continue;
    const key = dayKey(mondayOf(t));
    const i = starts.findIndex((s) => dayKey(s) === key);
    if (i < 0) continue;
    count[i]!++;
    sec[i]! += Math.max(0, e.durationSec);
  }
  return starts.map((s, i) => ({
    start: dayKey(s),
    count: count[i]!,
    minutes: Math.round(sec[i]! / 60),
  }));
}

export interface MobilityTotals {
  /** Routines enregistrées. */
  count: number;
  /** Minutes au total (arrondies). */
  minutes: number;
  /** Plus longue série de jours d'affilée avec au moins une routine. */
  bestStreak: number;
  /** Jour de la première routine (AAAA-MM-JJ), ou null. */
  since: string | null;
}

/** Bilan de tout le journal : total, plus longue série de jours, première routine. */
export function mobilityTotals(log: readonly MobilityLogEntry[]): MobilityTotals {
  const days = new Set<string>();
  let sec = 0;
  let count = 0;
  for (const e of log) {
    const t = new Date(e.doneAt);
    if (Number.isNaN(t.getTime())) continue;
    days.add(dayKey(t));
    sec += Math.max(0, e.durationSec);
    count++;
  }
  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const k of sorted) {
    const [y, m, d] = k.split('-').map(Number);
    const cur = new Date(y!, m! - 1, d!);
    const next = prev ? new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1) : null;
    run = next && dayKey(next) === k ? run + 1 : 1;
    best = Math.max(best, run);
    prev = cur;
  }
  return { count, minutes: Math.round(sec / 60), bestStreak: best, since: sorted[0] ?? null };
}

/**
 * Durée à enregistrer pour une routine menée dans le lecteur : temps écoulé hors pause,
 * borné au double de la durée estimée des étapes atteintes. Le temps passé hors de l'app
 * (appel, autre app) ne fait avancer le lecteur que d'une étape : il ne compte pas au-delà.
 */
export function mobilitySessionSec(
  steps: readonly MobilityPlayerStep[],
  reachedIndex: number,
  elapsedSec: number,
): number {
  const reached = steps.slice(0, Math.max(0, reachedIndex) + 1);
  const cap = 2 * reached.reduce((t, p) => t + playerStepSec(p), 0);
  return Math.max(0, Math.round(Math.min(Number.isFinite(elapsedSec) ? elapsedSec : 0, cap)));
}

/** Secondes de mobilité enregistrées le jour de `now` (heure locale). */
export function mobilityDaySec(log: readonly MobilityLogEntry[], now: Date): number {
  const today = dayKey(now);
  return log.reduce((t, e) => {
    const d = new Date(e.doneAt);
    return !Number.isNaN(d.getTime()) && dayKey(d) === today ? t + e.durationSec : t;
  }, 0);
}

// ─── Échauffement suggéré pour une séance ────────────────────────────────────

/** Un exercice de la séance : id du catalogue, muscles (repli d'un exercice perso), séries. */
export interface WarmupExercise {
  id: string;
  muscles?: readonly string[];
  sets?: number;
}

export interface WarmupOptions {
  version: MobilityVersion;
  /** Articulations à travailler (tests d'amplitude) : un statique court ciblé au plus. */
  limitingJoints?: readonly MobilityJoint[];
}

export interface WarmupSuggestion {
  /** Routine d'échauffement de base (journal, « Pourquoi ? »). */
  routineId: string;
  /** Schéma principal en tête, puis les secondaires retenus. */
  patterns: MobilityPattern[];
  /** Étapes de la version demandée (les optionnelles sont déjà retirées en courte). */
  steps: MobilityRoutineStep[];
  estimatedSec: number;
  /** Explications lisibles du choix. */
  reasons: string[];
  /** Carte finale « séries d'approche » (faux pour une séance de cardio seul). */
  approachHint: boolean;
}

/** Plafond de mouvements hors montée en température, par version. */
export const WARMUP_MAX_DRILLS: Readonly<Record<MobilityVersion, number>> = {
  courte: 5,
  complete: 7,
};
/** Mouvements ajoutés au plus pour les schémas secondaires, par version. */
const WARMUP_MAX_EXTRA: Readonly<Record<MobilityVersion, number>> = { courte: 1, complete: 2 };
/** Part minimale du score total pour qu'un schéma secondaire compte. */
const WARMUP_SECONDARY_SHARE = 0.25;
/** Statique ajouté pour une articulation limitante : 1 × 20 s (par côté). */
const WARMUP_LIMIT_STATIC_SEC = 20;

const WARMUP_BASE: Readonly<Record<MobilityPattern, string>> = {
  squat: 'echauffer-squat',
  fente: 'echauffer-squat',
  'hip-thrust': 'echauffer-squat',
  hinge: 'echauffer-hinge',
  'poussee-h': 'echauffer-poussee-h',
  'poussee-v': 'echauffer-overhead',
  'tirage-v': 'echauffer-tirage',
  'tirage-h': 'echauffer-tirage',
};

const PATTERN_FAMILY: Readonly<Record<MobilityPattern, 'bas' | 'poussee' | 'tirage'>> = {
  squat: 'bas',
  hinge: 'bas',
  fente: 'bas',
  'hip-thrust': 'bas',
  'poussee-h': 'poussee',
  'poussee-v': 'poussee',
  'tirage-v': 'tirage',
  'tirage-h': 'tirage',
};

/** Ce que chaque schéma sollicite, pour les raisons affichées. */
const PATTERN_FOCUS: Readonly<Record<MobilityPattern, string>> = {
  squat: 'chevilles et hanches',
  hinge: 'hanches et arrière des cuisses',
  fente: 'hanches et chevilles',
  'hip-thrust': 'hanches et fessiers',
  'poussee-h': 'épaules et haut du dos',
  'poussee-v': 'épaules et haut du dos',
  'tirage-v': 'épaules et omoplates',
  'tirage-h': 'omoplates et haut du dos',
};

/** Noms courts des schémas (« Pour ta séance Push A : poussée horizontale… »). */
export const MOBILITY_PATTERN_SHORT: Readonly<Record<MobilityPattern, string>> = {
  squat: 'squat',
  hinge: 'charnière de hanche',
  fente: 'fente',
  'hip-thrust': 'hip thrust',
  'poussee-h': 'poussée horizontale',
  'poussee-v': 'poussée verticale',
  'tirage-v': 'tirage vertical',
  'tirage-h': 'tirage horizontal',
};

const JOINT_REASON: Readonly<Record<MobilityJoint, string>> = {
  cheville: 'ta cheville',
  genou: 'ton genou',
  hanche: 'ta hanche',
  lombaires: 'ton bas du dos',
  thoracique: 'ton haut du dos',
  epaule: 'ton épaule',
  'coude-poignet': 'ton poignet',
};

/** Séance de cardio seul : 5 min progressives, sans séries d'approche. */
export const WARMUP_CARDIO_NOTE = 'Séance cardio : 5 min progressives suffisent.';

const isConditioning = (e: WarmupExercise): boolean => (e.muscles ?? []).includes('conditioning');

/**
 * Échauffement suggéré à partir des exercices d'une séance (ordre du modèle). Pur et
 * déterministe : schéma principal = premier exercice classé (il recevra les séries
 * d'approche), secondaires ≥ 25 % du score, routine de base complétée d'un ou deux
 * mouvements, statique court seulement pour une articulation limitante.
 */
export function suggestWarmup(
  exercises: readonly WarmupExercise[],
  opts: WarmupOptions,
): WarmupSuggestion {
  const version = opts.version;
  const classified = exercises.flatMap((e) => {
    const p = patternOfExercise(e.id, e.muscles ?? []);
    return p ? [{ p, sets: e.sets ?? 3 }] : [];
  });

  if (classified.length === 0 && exercises.length > 0 && exercises.every(isConditioning)) {
    const steps: MobilityRoutineStep[] = [{ drillId: 'gen-cardio', dose: { sec: 300 } }];
    const routine = { ...getMobilityRoutine('echauffer-complet')!, steps };
    return {
      routineId: 'echauffer-complet',
      patterns: [],
      steps,
      estimatedSec: routineDurationSec(routine, version),
      reasons: [WARMUP_CARDIO_NOTE],
      approachHint: false,
    };
  }

  const score = new Map<MobilityPattern, number>();
  classified.forEach(({ p, sets }, rank) => {
    score.set(p, (score.get(p) ?? 0) + sets * (rank === 0 ? 3 : rank === 1 ? 2 : 1));
  });
  const total = [...score.values()].reduce((a, b) => a + b, 0);
  const primary = classified[0]?.p ?? null;
  const secondaries = [...score.entries()]
    .filter(([p, s]) => p !== primary && s >= total * WARMUP_SECONDARY_SHARE)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([p]) => p);

  const familyScore = { bas: 0, poussee: 0, tirage: 0 };
  for (const [p, s] of score) familyScore[PATTERN_FAMILY[p]] += s;
  const mixed = Object.values(familyScore).every((s) => s >= total * WARMUP_SECONDARY_SHARE);

  const reasons: string[] = [];
  let routineId: string;
  if (!primary) {
    routineId = 'echauffer-complet';
    reasons.push('Aucun exercice reconnu : échauffement corps complet.');
  } else if (mixed && total > 0) {
    routineId = 'echauffer-complet';
    reasons.push('Bas du corps, poussée et tirage : échauffement corps complet.');
  } else {
    const lower = [primary, ...secondaries].some((p) => p === 'squat' || p === 'fente');
    routineId = primary === 'hip-thrust' && !lower ? 'echauffer-hinge' : WARMUP_BASE[primary];
    reasons.push(`${MOBILITY_PATTERN_LABELS[primary]} en premier → ${PATTERN_FOCUS[primary]}`);
  }
  const base = getMobilityRoutine(routineId)!;
  const steps: MobilityRoutineStep[] = routineSteps(base, version).map((s) => ({ ...s }));
  const drillCount = () =>
    steps.filter((s) => getMobilityDrill(s.drillId)?.category !== 'general').length;
  /** Avant le dynamique de rappel s'il termine la routine, sinon à la fin. */
  const insertAt = () => {
    const last = getMobilityDrill(steps[steps.length - 1]?.drillId ?? '');
    return last?.category === 'dynamique' ? steps.length - 1 : steps.length;
  };

  let extra = 0;
  for (const p of secondaries) {
    if (routineId === 'echauffer-complet' || base.patterns.includes(p)) continue;
    const label = `${MOBILITY_PATTERN_LABELS[p]} aussi → ${PATTERN_FOCUS[p]}`;
    if (extra >= WARMUP_MAX_EXTRA[version] || drillCount() >= WARMUP_MAX_DRILLS[version]) {
      reasons.push(label);
      continue;
    }
    const add = MOBILITY_DRILLS.find(
      (d) =>
        (d.category === 'dynamique' || d.category === 'activation') &&
        d.prepares.includes(p) &&
        !steps.some((s) => s.drillId === d.id),
    );
    if (!add) {
      reasons.push(label);
      continue;
    }
    steps.splice(insertAt(), 0, { drillId: add.id });
    extra++;
    reasons.push(`${label} (+ ${add.name.toLowerCase()})`);
  }

  const patterns = primary ? [primary, ...secondaries] : [];
  for (const joint of opts.limitingJoints ?? []) {
    if (addLimitStatic(steps, base, joint, patterns, version)) {
      reasons.push(`Statique court ajouté : ${JOINT_REASON[joint]} limite.`);
      break;
    }
  }

  const routine = { ...base, steps };
  return {
    routineId,
    patterns,
    steps,
    estimatedSec: routineDurationSec(routine, version),
    reasons,
    approachHint: true,
  };
}

/**
 * Ajoute (ou rend obligatoire) UN statique de 1 × 20 s pour l'articulation, juste avant
 * le dernier mouvement dynamique (jamais en dernier, jamais juste après le général), sans
 * dépasser 60 s de maintien par muscle. Faux si aucune place sûre.
 */
function addLimitStatic(
  steps: MobilityRoutineStep[],
  base: MobilityRoutine,
  joint: MobilityJoint,
  patterns: readonly MobilityPattern[],
  version: MobilityVersion,
): boolean {
  const fits = (d: MobilityDrill) =>
    d.category === 'statique' &&
    d.joints.includes(joint) &&
    d.prepares.some((p) => patterns.includes(p));
  const fromBase = base.steps.map((s) => getMobilityDrill(s.drillId)).find((d) => d && fits(d));
  const drill = fromBase ?? MOBILITY_DRILLS.find(fits);
  if (!drill) return false;
  const without = steps.filter((s) => s.drillId !== drill.id);
  let lastDyn = -1;
  without.forEach((s, i) => {
    if (getMobilityDrill(s.drillId)?.category === 'dynamique') lastDyn = i;
  });
  if (lastDyn < 2) return false;
  const step: MobilityRoutineStep = {
    drillId: drill.id,
    dose: { sets: 1, sec: WARMUP_LIMIT_STATIC_SEC },
    note: `Parce que ${JOINT_REASON[joint]} limite.`,
  };
  const next = [...without.slice(0, lastDyn), step, ...without.slice(lastDyn)];
  const holds = routineHoldSecByRegion({ ...base, steps: next }, version);
  if ([...holds.values()].some((sec) => sec > WARMUP_STATIC_MAX_TOTAL_SEC)) return false;
  steps.splice(0, steps.length, ...next);
  return true;
}
