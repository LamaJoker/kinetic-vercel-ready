import { bringIntoView } from '../lib/scroll-guard';
import { ROLE_COLORS } from '../lib/palette';
import {
  frDate,
  frNumber,
  MEASUREMENT_BOUNDS_CM,
  MIN_LOG_DATE,
  STORAGE_KEYS,
  compareMeasurements,
  defaultMeasurementPair,
  historyWindow,
  measurementDue,
  measurementTimeline,
  metricHistory,
  sameDayByDate,
  type SameDayWeight,
  localDayDate,
  localIsoDay,
  logDateError,
  measurementIssue,
  periodStartDay,
  placeByDate,
  sortByDate,
  readMeasurementInput,
  stepMeasurement,
} from '@kinetic/core';
import { hapticLight, hapticSuccess } from '../lib/haptics';
import { notifyWriteFailed } from '../lib/write-errors';
import { getDeps } from '../deps';
import { BODY_CHANGED_EVENT } from '../components/body-fat';
import type { ScrubData } from '../lib/chart-scrub';
import { notify } from '../lib/notify';
import { onNewDay } from '../lib/new-day';
import { loadPhotos } from '../lib/photos';
import { loadUserProfile } from '../lib/user/storage';

export interface MeasurementEntry {
  id: string;
  date: string;
  neck?: number;
  shoulders?: number;
  chest?: number;
  waist?: number;
  hips?: number;
  leftBicep?: number;
  rightBicep?: number;
  leftThigh?: number;
  rightThigh?: number;
  leftCalf?: number;
  rightCalf?: number;
  note?: string;
  /** Date de modification (fusion de la synchro : la plus récente l'emporte). */
  updatedAt?: string;
}

type MetricKey =
  | 'neck'
  | 'shoulders'
  | 'chest'
  | 'waist'
  | 'hips'
  | 'leftBicep'
  | 'rightBicep'
  | 'leftThigh'
  | 'rightThigh'
  | 'leftCalf'
  | 'rightCalf';

interface MetricDef {
  key: MetricKey;
  label: string;
  color: string;
}

/** Libellés complets (détail d'une date, historique d'une mesure) : ceux du formulaire. */
const FULL_LABELS: Record<MetricKey, string> = {
  neck: 'Cou',
  shoulders: 'Épaules',
  chest: 'Poitrine',
  waist: 'Taille',
  hips: 'Hanches',
  leftBicep: 'Bras gauche',
  rightBicep: 'Bras droit',
  leftThigh: 'Cuisse gauche',
  rightThigh: 'Cuisse droite',
  leftCalf: 'Mollet gauche',
  rightCalf: 'Mollet droit',
};

/** Libellés plus explicites dans les messages d'erreur (« taille » désigne aussi la hauteur). */
const ISSUE_LABELS: Partial<Record<MetricKey, string>> = { waist: 'Tour de taille' };

type IssueGroup = 'upper' | 'arms' | 'trunk' | 'legs';
/** Groupe du formulaire de chaque tour (message d'erreur affiché sous le groupe). */
const ISSUE_GROUP: Record<MetricKey, IssueGroup> = {
  neck: 'upper',
  shoulders: 'upper',
  chest: 'upper',
  leftBicep: 'arms',
  rightBicep: 'arms',
  waist: 'trunk',
  hips: 'trunk',
  leftThigh: 'legs',
  rightThigh: 'legs',
  leftCalf: 'legs',
  rightCalf: 'legs',
};

/** Dates de l'historique montrées avant « Tout afficher ». */
export const HISTORY_LIMIT = 6;

/** Une valeur du détail d'une date, déjà formatée (« 84,6 cm », « −0,6 cm »). */
export interface DayDetailRow {
  key: string;
  label: string;
  value: string;
  /** Écart avec la mesure précédente de la zone ; « 1re mesure » sinon. */
  delta: string;
}

/** Une date de l'historique, prête à afficher (dépliable). */
export interface HistoryDayView {
  id: string;
  date: string;
  note: string;
  entry: MeasurementEntry;
  rows: DayDetailRow[];
}

/** Une valeur de l'historique de la mesure active, déjà formatée. */
export interface MetricHistoryView {
  id: string;
  date: string;
  value: string;
  /** « −0,6 cm · −1,8 cm depuis le début » ; « Première mesure » pour la plus ancienne. */
  change: string;
}

/**
 * Affiche le formulaire tout de suite : sur iPhone, le clavier ne s'ouvre que si le champ est
 * visible pendant le toucher, avant qu'Alpine n'applique `x-show`.
 */
function showFormNow(): void {
  document.getElementById('mens-form-body')?.style?.removeProperty('display');
}

/** Écart signé au dixième : « +1,2 », « −0,5 », « 0,0 ». */
function signed(d: number): string {
  const abs = frNumber(Math.abs(d), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (abs === '0,0') return abs;
  return (d > 0 ? '+' : '\u2212') + abs;
}

const fr1 = (v: number): string => frNumber(v, { maximumFractionDigits: 1 });

// Couleurs des séries : rôles de la palette (lib/palette.ts), suivent le mode clair.
// Ordre du corps, de haut en bas (tuiles, formulaire et détail d'une date).
const METRICS: readonly MetricDef[] = [
  { key: 'neck', label: 'Cou', color: ROLE_COLORS.warning },
  { key: 'shoulders', label: 'Épaules', color: ROLE_COLORS.success },
  { key: 'chest', label: 'Poitrine', color: ROLE_COLORS.warning },
  { key: 'leftBicep', label: 'Bras G', color: ROLE_COLORS.warning },
  { key: 'rightBicep', label: 'Bras D', color: ROLE_COLORS.warning },
  { key: 'waist', label: 'Taille', color: ROLE_COLORS.accent },
  { key: 'hips', label: 'Hanches', color: ROLE_COLORS.info },
  { key: 'leftThigh', label: 'Cuisse G', color: ROLE_COLORS.accent },
  { key: 'rightThigh', label: 'Cuisse D', color: ROLE_COLORS.accent },
  { key: 'leftCalf', label: 'Mollet G', color: ROLE_COLORS.success },
  { key: 'rightCalf', label: 'Mollet D', color: ROLE_COLORS.success },
] as const;

/** Résumé replié d'une date : les zones principales d'abord (Poitrine, Taille…), le cou en dernier. */
const SUMMARY_ORDER: readonly MetricKey[] = [
  'chest',
  'waist',
  'hips',
  'shoulders',
  'leftBicep',
  'rightBicep',
  'leftThigh',
  'rightThigh',
  'leftCalf',
  'rightCalf',
  'neck',
];

/** Rappels proposés (jours) : toutes les 2 ou 4 semaines ; 14 j par défaut. */
const REMIND_CHOICES = [
  { v: 14, l: '2 sem.' },
  { v: 28, l: '4 sem.' },
] as const;

/** Préférences propres à l'appareil (localStorage, jamais synchronisées) : zone et rappel. */
interface MensPrefs {
  m?: string;
  r?: number;
}

function readPrefs(): MensPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEYS.MENS_PREFS) ?? 'null') as unknown;
    return v && typeof v === 'object' ? (v as MensPrefs) : {};
  } catch {
    return {};
  }
}

function writePrefs(patch: MensPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEYS.MENS_PREFS, JSON.stringify({ ...readPrefs(), ...patch }));
  } catch {
    /* stockage indisponible (navigation privée) : le choix vaut pour cette visite */
  }
}

const STORAGE_KEY = STORAGE_KEYS.MEASUREMENTS_ENTRIES;

/** Mesure ↔ champ du formulaire (propriétés plates pour x-model). */
const FORM_FIELDS: ReadonlyArray<readonly [MetricKey, string]> = [
  ['neck', 'fNeck'],
  ['shoulders', 'fShoulders'],
  ['chest', 'fChest'],
  ['leftBicep', 'fLeftBicep'],
  ['rightBicep', 'fRightBicep'],
  ['waist', 'fWaist'],
  ['hips', 'fHips'],
  ['leftThigh', 'fLeftThigh'],
  ['rightThigh', 'fRightThigh'],
  ['leftCalf', 'fLeftCalf'],
  ['rightCalf', 'fRightCalf'],
];

/** Nom de la zone dans les libellés des boutons − / + (« Diminuer la taille de 0,5 cm »). */
const ARIA_NAMES: Record<MetricKey, string> = {
  neck: 'le cou',
  shoulders: 'les épaules',
  chest: 'la poitrine',
  leftBicep: 'le bras gauche',
  rightBicep: 'le bras droit',
  waist: 'la taille',
  hips: 'les hanches',
  leftThigh: 'la cuisse gauche',
  rightThigh: 'la cuisse droite',
  leftCalf: 'le mollet gauche',
  rightCalf: 'le mollet droit',
};

/**
 * Où placer le ruban, affiché sous chaque mesure : mêmes repères à chaque fois (repères
 * osseux et « au plus large », debout, ruban horizontal). La taille dépend du sexe du
 * profil (`waistHowTo`, protocole US Navy de l'estimation de masse grasse).
 */
export const MEASURE_HINTS: Record<Exclude<MetricKey, 'waist'>, string> = {
  neck: 'Juste sous la pomme d’Adam, ruban un peu incliné vers l’avant, regard droit.',
  shoulders: 'Au plus large des épaules, bras le long du corps, en fin d’expiration.',
  chest: 'Au niveau des mamelons, ruban passant sous les aisselles, en fin d’expiration.',
  leftBicep: 'Bras détendu le long du corps, au plus large du biceps (mi-hauteur).',
  rightBicep: 'Bras détendu le long du corps, au plus large du biceps (mi-hauteur).',
  hips: 'Au plus large des fesses, pieds joints, ruban horizontal.',
  leftThigh: 'Juste sous le pli de la fesse, poids sur les deux jambes.',
  rightThigh: 'Juste sous le pli de la fesse, poids sur les deux jambes.',
  leftCalf: 'Au plus large du mollet, debout, poids sur les deux jambes.',
  rightCalf: 'Au plus large du mollet, debout, poids sur les deux jambes.',
};

/** Un champ du formulaire, prêt pour le x-for du gabarit. */
export interface FormFieldView {
  key: MetricKey;
  /** Propriété liée (x-model). */
  prop: string;
  /** id du champ (f-mensurations-1 … 11, ordre du corps). */
  id: string;
  label: string;
  min: number;
  max: number;
  minus: string;
  plus: string;
  /** Bouton et figure du mannequin, et ce que lit un lecteur d'écran. */
  where: string;
}

/** Groupes du formulaire (message d'erreur affiché sous chaque groupe). */
const GROUP_LABELS: ReadonlyArray<readonly [IssueGroup, string]> = [
  ['upper', 'Haut du corps'],
  ['arms', 'Bras'],
  ['trunk', 'Taille et hanches'],
  ['legs', 'Jambes'],
];

const FORM_GROUPS: ReadonlyArray<{ id: IssueGroup; label: string; fields: FormFieldView[] }> =
  GROUP_LABELS.map(([id, label]) => ({
    id,
    label,
    fields: FORM_FIELDS.flatMap(([key, prop], i) => {
      if (ISSUE_GROUP[key] !== id) return [];
      const [min, max] = MEASUREMENT_BOUNDS_CM[key] ?? [1, 300];
      return [
        {
          key,
          prop,
          id: `f-mensurations-${i + 1}`,
          label: FULL_LABELS[key],
          min,
          max,
          minus: `Diminuer ${ARIA_NAMES[key]} de 0,5 cm`,
          plus: `Augmenter ${ARIA_NAMES[key]} de 0,5 cm`,
          where: `Où placer le ruban : ${FULL_LABELS[key]}`,
        },
      ];
    }),
  }));

/** Une ligne de la comparaison entre deux dates, déjà formatée. */
export interface CompareRowView {
  key: string;
  label: string;
  /** « 84 → 82,2 cm » */
  value: string;
  /** « −1,8 cm » ; '' si l'écart n'est pas calculable. */
  delta: string;
}

/**
 * Tracé lissé (interpolation cubique monotone) : passe par chaque mesure
 * sans dépasser les valeurs réelles.
 */
export function smoothLine(pts: ReadonlyArray<readonly [number, number]>): string {
  const n = pts.length;
  if (n === 0) return '';
  const f = (v: number) => v.toFixed(1);
  if (n < 3) return pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${f(x)} ${f(y)}`).join(' ');
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = pts[i + 1]![0] - pts[i]![0];
    d.push(h > 0 ? (pts[i + 1]![1] - pts[i]![1]) / h : 0);
  }
  const m: number[] = [d[0]!];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2);
  m.push(d[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i]!;
      m[i + 1] = t * b * d[i]!;
    }
  }
  let path = `M ${f(pts[0]![0])} ${f(pts[0]![1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const h = x1 - x0;
    if (h <= 0) {
      path += ` L ${f(x1)} ${f(y1)}`;
      continue;
    }
    path += ` C ${f(x0 + h / 3)} ${f(y0 + (m[i]! * h) / 3)} ${f(x1 - h / 3)} ${f(y1 - (m[i + 1]! * h) / 3)} ${f(x1)} ${f(y1)}`;
  }
  return path;
}

/** Jour « AAAA-MM-JJ » d'une abscisse de courbe (Date.parse d'un jour = minuit UTC). */
function utcDay(x: number): string {
  return new Date(x).toISOString().slice(0, 10);
}

/** Année affichée seulement hors de l'année en cours (« 11 nov. » / « 16 sept. 2025 »). */
function yearOption(iso: string): { year?: 'numeric' } {
  return (localDayDate(iso) ?? new Date(iso)).getFullYear() !== new Date().getFullYear()
    ? { year: 'numeric' }
    : {};
}
/**
 * Anciennes photos de cette page (avant la page Photos de progrès) : affichées en
 * lecture seule, suppression possible, jamais migrées. La page Photos les montre aussi
 * et y écrit, dans leur propre entrée, la pose, la date et le poids choisis
 * (lib/photos.ts › updateLegacyPhoto) : champs gardés tels quels ici.
 */
const PHOTOS_KEY = STORAGE_KEYS.MEASUREMENTS_PHOTOS;

/** Métadonnées d'une ancienne photo (PHOTOS_KEY ; image inline dans le tout premier format). */
interface PhotoMeta {
  id: string;
  date: string; // ISO date (YYYY-MM-DD)
  takenAt: string; // ISO timestamp
  note?: string;
}

/** Ancienne photo complète en mémoire (base64 inline ou chargé depuis sa clé séparée) */
export interface ProgressPhoto extends PhotoMeta {
  base64: string; // data:image/jpeg;base64,…
}

/** Clé IDB individuelle pour le base64 d'une photo */
function photoDataKey(id: string): string {
  return STORAGE_KEYS.MEASUREMENT_PHOTO_DATA(id);
}

function val(entry: MeasurementEntry, key: MetricKey): number | undefined {
  return (entry as unknown as Record<string, unknown>)[key] as number | undefined;
}

type ProgressPhotoLike = { id: string };

/** Géométrie de la courbe de mensurations (viewBox 320 × 150), partagée par le tracé et le parcours au doigt. */
export function mensurationsChartGeometry(pts: ReadonlyArray<{ x: number; y: number }>) {
  const W = 320,
    H = 150,
    padL = 4,
    padR = 34,
    padY = 10,
    labelH = 18;
  const ys = pts.map((p) => p.y);
  const pad = Math.max(0.5, (Math.max(...ys) - Math.min(...ys)) * 0.08);
  // Bornes arrondies à un pas « rond » pour que les repères tombent sur des valeurs nettes.
  const rawMin = Math.min(...ys) - pad;
  const rawMax = Math.max(...ys) + pad;
  const span = rawMax - rawMin;
  const step = span <= 4 ? 0.5 : span <= 10 ? 1 : 5;
  const minY = Math.floor(rawMin / step) * step;
  let maxY = Math.ceil(rawMax / step) * step;
  // Nombre pair de pas : le repère du milieu tombe lui aussi sur un multiple du pas.
  if (Math.round((maxY - minY) / step) % 2 === 1) maxY += step;
  const minX = pts[0]?.x ?? 0;
  const maxX = pts.at(-1)?.x ?? 0;
  const dx = Math.max(1, maxX - minX);
  const dy = Math.max(0.1, maxY - minY);
  const chartH = H - labelH;
  const plotW = W - padL - padR;
  const sx = (d: number) => padL + ((d - minX) / dx) * plotW;
  const sy = (y: number) => chartH - padY - ((y - minY) / dy) * (chartH - padY * 2);
  return { W, H, padL, padR, padY, chartH, step, minY, maxY, dy, sx, sy };
}

export function mensurations() {
  return {
    entries: [] as MeasurementEntry[],
    activeMetric: 'chest' as MetricKey,
    period: 90,
    metrics: METRICS as MetricDef[],
    /** Options du contrôle segmenté de période (valeur en jours). */
    periods: [
      { v: 30, l: '30 j' },
      { v: 90, l: '90 j' },
      { v: 365, l: '1 an' },
      { v: 9999, l: 'Tout' },
    ] as Array<{ v: number; l: string }>,

    /** Champs du formulaire par groupe (ordre du corps), pour le x-for du gabarit. */
    formGroups: FORM_GROUPS,
    remindChoices: REMIND_CHOICES,
    /** Rappel de mesure (jours), mémorisé sur l'appareil : 14 ou 28. */
    remindDays: 14,
    /** Sexe du profil : consigne du tour de taille (US Navy : nombril / plus étroit). */
    sex: 'male' as 'male' | 'female',

    // ── Comparer deux dates ───────────────────────────────────
    /** Dates choisies dans les menus ('' : paire par défaut, recalculée avec l'historique). */
    _cmpFrom: '',
    _cmpTo: '',

    // ── Photos ────────────────────────────────────────────────
    /** Nombre de photos de la page Photos de progrès (PROGRESS_PHOTOS). */
    progressPhotoCount: 0,
    /** Anciennes photos de cette page (lecture seule). */
    photos: [] as ProgressPhoto[],
    /** Format d'origine des anciennes photos : image inline (aucune migration, réécrit tel quel). */
    /** Anciennes photos telles que stockées (réécrites telles quelles à la suppression). */
    _photoMeta: [] as PhotoMeta[],
    selectedPhotoId: null as string | null,

    /** Photo ouverte (0 ou 1 élément) — pas de fonction fléchée dans le template. */
    get selectedPhotos(): ProgressPhotoLike[] {
      return (this.photos as ProgressPhotoLike[]).filter((p) => p.id === this.selectedPhotoId);
    },

    // ── Historique détaillé ───────────────────────────────────
    /** Pesées par jour (poids, masse grasse saisie) : montrées avec les mesures du même jour. */
    weightsByDay: {} as Record<string, SameDayWeight>,
    /** Dates de l'historique dépliées. */
    openDays: [] as string[],
    /** Historique complet (sinon les HISTORY_LIMIT plus récentes). */
    showAllHistory: false,
    /** Mesure dont l'historique est affiché en entier ('' : aucune, toutes bornées). */
    metricHistoryAllFor: '' as MetricKey | '',
    /** « Modifier » de l'historique : boutons modifier / supprimer de chaque date. */
    listEditing: false,

    // Form bindings (flat — Alpine x-model requires direct properties)
    fNeck: null as number | null,
    fShoulders: null as number | null,
    fChest: null as number | null,
    fWaist: null as number | null,
    fHips: null as number | null,
    fLeftBicep: null as number | null,
    fRightBicep: null as number | null,
    fLeftThigh: null as number | null,
    fRightThigh: null as number | null,
    fLeftCalf: null as number | null,
    fRightCalf: null as number | null,
    fNote: '',
    /** Date des mesures (jour local), indépendante des valeurs ; aujourd'hui par défaut. */
    fDate: localIsoDay(new Date()),
    minDate: MIN_LOG_DATE,
    /** Identifiant de l'entrée en cours de modification (`null` : nouvelle saisie). */
    editingId: null as string | null,
    /** Saisie ouverte par « + Mesures ». */
    entryOpen: false,
    /** Mesure dont le mannequin montre le ruban en grand ('' : aucune). */
    tapeFor: '' as MetricKey | '',
    /** Mesures relues (avant : ni formulaire vide ni bouton, rien ne saute). */
    entriesRead: false,
    /** De quoi montrer la page est lu (page-components.ts). */
    ready: false,
    /** Date pour laquelle la fusion avec des mesures existantes attend confirmation. */
    pendingMergeDate: '',
    /** Annulation possible quelques secondes après une suppression ou une fusion. */
    undoEntries: null as MeasurementEntry[] | null,
    undoLabel: '',
    _undoTimer: null as ReturnType<typeof setTimeout> | null,
    _stopNewDay: null as (() => void) | null,

    get maxDate(): string {
      return localIsoDay(new Date());
    },
    get dateError(): string | null {
      return logDateError(this.fDate, localIsoDay(new Date()));
    },
    get canSave(): boolean {
      return this.hasFormData && !this.dateError && !this.measureIssue;
    },
    /** Premier tour saisi hors de sa plage, avec son message (null si tout est plausible). */
    get firstIssue(): { key: MetricKey; msg: string } | null {
      const form = this as unknown as Record<string, unknown>;
      for (const [key, f] of FORM_FIELDS) {
        const msg = measurementIssue(key, form[f]);
        if (msg) return { key, msg };
      }
      return null;
    },
    /** Message du tour fautif (845 cm) : « Tour de taille — 845 cm, … » ; sinon chaîne vide. */
    get measureIssue(): string {
      const issue = this.firstIssue;
      return issue ? `${ISSUE_LABELS[issue.key] ?? FULL_LABELS[issue.key]} — ${issue.msg}` : '';
    },
    /** Groupe du formulaire du tour fautif : le message s'affiche juste sous ce groupe. */
    get issueGroup(): IssueGroup | '' {
      const issue = this.firstIssue;
      return issue ? ISSUE_GROUP[issue.key] : '';
    },
    /** aria-invalid de chaque tour (« true » pour le seul tour fautif). */
    get fieldInvalid(): Record<MetricKey, 'true' | 'false'> {
      const bad = this.firstIssue?.key;
      return Object.fromEntries(
        FORM_FIELDS.map(([k]) => [k, k === bad ? 'true' : 'false']),
      ) as Record<MetricKey, 'true' | 'false'>;
    },
    /** aria-describedby du tour fautif vers le message de son groupe (absent ailleurs). */
    /** Consigne du champ (`<id>-hint`), puis le message d'erreur de son groupe s'il en a un. */
    get fieldDescribedBy(): Partial<Record<MetricKey, string>> {
      const bad = this.firstIssue?.key;
      const ids: Partial<Record<MetricKey, string>> = {};
      for (const g of FORM_GROUPS) for (const f of g.fields) ids[f.key] = `${f.id}-hint`;
      if (bad) ids[bad] = `${ids[bad]} m-issue-${ISSUE_GROUP[bad]}`;
      return ids;
    },
    /** Mesures déjà saisies à la date choisie (hors entrée en cours de modification). */
    get mergeTarget(): MeasurementEntry | null {
      return this.entries.find((e) => e.date === this.fDate && e.id !== this.editingId) ?? null;
    },
    get askMerge(): boolean {
      return !!this.mergeTarget && this.pendingMergeDate === this.fDate;
    },
    get mergeMessage(): string {
      const t = this.mergeTarget;
      if (!t) return '';
      // « le 2 déc. » finit déjà par un point : pas de « .. ».
      const d = this.formatDate(t.date);
      return `Des mesures existent déjà le ${d}${d.endsWith('.') ? '' : '.'} Les compléter ? Les valeurs saisies remplacent celles de ce jour-là ; les autres dates ne changent pas.`;
    },
    /** Formulaire replié tant qu'on ne saisit rien ; sans aucune mesure, il est la page. */
    get formShown(): boolean {
      return (
        this.entryOpen || this.editingId !== null || (this.entriesRead && this.entries.length === 0)
      );
    },

    get formTitle(): string {
      return this.editingId ? 'Modifier la mesure' : 'Nouvelle mesure';
    },

    // ── Computed ─────────────────────────────────────────────

    /** Mesures de la période : comparaison de jours LOCAUX (« AAAA-MM-JJ »), pas d'heures UTC. */
    get filteredEntries(): MeasurementEntry[] {
      if (this.period >= 9999) return this.entries;
      const from = periodStartDay(this.period);
      return this.entries.filter((e) => e.date.slice(0, 10) >= from);
    },

    get activeMetricDef(): MetricDef {
      return (
        (this.metrics as MetricDef[]).find((m) => m.key === this.activeMetric) ??
        (this.metrics as MetricDef[])[0]!
      );
    },

    /**
     * Suffixe de l'évolution de la mesure active : « sur 90 jours », « depuis le début »,
     * ou « depuis le 7 oct. » quand ses valeurs couvrent moins que la période.
     */
    get periodLabel(): string {
      if (this.period >= 9999) return 'depuis le début';
      const first = this.chartPoints()[0];
      if (first) {
        const day = utcDay(first.x);
        const start = periodStartDay(this.period);
        if (Date.parse(day) - Date.parse(start) > 2 * 86_400_000) {
          return `depuis le ${this.formatDate(day)}`;
        }
      }
      return this.period === 365 ? 'sur 1 an' : 'sur ' + this.period + ' jours';
    },

    /** En-tête des tuiles : période des écarts (« Écart sur 90 j », « Écart depuis le début »). */
    get tilesPeriodLabel(): string {
      if (this.period >= 9999) return 'Écart depuis le début';
      return 'Écart sur ' + (this.period === 365 ? '1 an' : this.period + ' j');
    },

    /**
     * Sans écart sur la période : « Pas encore mesuré », « Dernière valeur relevée »,
     * ou sa date quand elle est plus ancienne que la période (« Dernière valeur le 12 mai »).
     */
    get lastValueText(): string {
      const last = this._lastOf(this.activeMetric);
      if (!last) return 'Pas encore mesuré';
      if (this.period < 9999 && last.date < periodStartDay(this.period)) {
        return `Dernière valeur le ${this.formatDate(last.date)}`;
      }
      return 'Dernière valeur relevée';
    },

    /** Rappel de mesure : dernière date, jours écoulés, mesure attendue. */
    get due(): ReturnType<typeof measurementDue> {
      return measurementDue(this.entries, localIsoDay(new Date()), this.remindDays);
    },

    /** « Dernière mesure il y a 18 jours » ('' sans mesure). */
    get lastMeasuredText(): string {
      const n = this.due.daysSince;
      if (n === null) return '';
      if (n === 0) return "Dernière mesure aujourd'hui";
      if (n === 1) return 'Dernière mesure hier';
      return `Dernière mesure il y a ${n} jours`;
    },

    /** Repères de la courbe active, déjà formatés (« 92,5 cm »). */
    get chartStats(): { start: string; min: string; max: string } {
      const pts = this.chartPoints();
      if (pts.length === 0) return { start: '—', min: '—', max: '—' };
      const ys = pts.map((p) => p.y);
      return {
        start: this.formatCm(pts[0]!.y) + ' cm',
        min: this.formatCm(Math.min(...ys)) + ' cm',
        max: this.formatCm(Math.max(...ys)) + ' cm',
      };
    },

    get hasFormData(): boolean {
      return !!(
        this.fNeck ||
        this.fShoulders ||
        this.fChest ||
        this.fWaist ||
        this.fHips ||
        this.fLeftBicep ||
        this.fRightBicep ||
        this.fLeftThigh ||
        this.fRightThigh ||
        this.fLeftCalf ||
        this.fRightCalf
      );
    },

    // ── Per-metric helpers ────────────────────────────────────

    /** 37.099999 → « 37,1 » ; null → « — » */
    formatCm(value: number | null): string {
      if (value === null || !Number.isFinite(value)) return '—';
      return frNumber(value, { maximumFractionDigits: 1 });
    },

    /** Évolution signée sur la période : « +1,2 », « −0,5 », « 0,0 » ; '' sans données. */
    formatDelta(key: MetricKey): string {
      const d = this.metricDelta(key);
      return d === null ? '' : signed(d);
    },

    currentValue(key: MetricKey): number | null {
      return this._lastOf(key)?.value ?? null;
    },

    /** Dernière valeur d'une zone et sa date (entrées triées par date). */
    _lastOf(key: MetricKey): { value: number; date: string } | null {
      for (let i = this.entries.length - 1; i >= 0; i--) {
        const e = this.entries[i]!;
        const v = val(e, key);
        if (v !== undefined) return { value: v, date: e.date.slice(0, 10) };
      }
      return null;
    },

    // ── Choix de la zone, saisie rapide ───────────────────────

    /** Toucher une tuile : sa courbe, zone retenue sur l'appareil, défilement jusqu'au résultat. */
    selectMetric(key: MetricKey): void {
      this.activeMetric = key;
      writePrefs({ m: key });
      bringIntoView('mens-active-title');
    },

    toggleEntry(): void {
      if (this.entryOpen) this.entryOpen = false;
      else this.startEntry();
    },

    /** « + Mesures » : amène le premier champ à l'écran et l'active (clavier ouvert). */
    startEntry(): void {
      this.entryOpen = true;
      showFormNow();
      document.getElementById('f-mensurations-1')?.focus({ preventScroll: true });
      bringIntoView('f-mensurations-1', 'center');
    },

    /**
     * « Reprendre mes dernières valeurs » : chaque champ VIDE reçoit la dernière valeur de sa
     * zone ; ce qui est déjà tapé est gardé.
     */
    prefillLast(): void {
      const form = this as unknown as Record<string, unknown>;
      for (const [k, f] of FORM_FIELDS) {
        const cur = form[f];
        if (cur === null || cur === undefined || String(cur).trim() === '') {
          form[f] = this.currentValue(k);
        }
      }
      hapticLight();
    },

    /**
     * − / + utilisables : une valeur dans le champ ou une mesure passée. Sans l'une ni l'autre,
     * partir de 0 donnerait 0,5 cm (hors bornes) : on laisse taper la première valeur.
     */
    canStep(key: MetricKey): boolean {
      const prop = FORM_FIELDS.find(([k]) => k === key)?.[1];
      if (!prop) return false;
      const cur = (this as unknown as Record<string, unknown>)[prop];
      return readMeasurementInput(cur) !== null || this.currentValue(key) !== null;
    },

    /** − / + par 0,5 cm : champ vide → part de la dernière valeur, arrondi au dixième. */
    bump(key: MetricKey, dir: number): void {
      const prop = FORM_FIELDS.find(([k]) => k === key)?.[1];
      if (!prop || !this.canStep(key)) return;
      const form = this as unknown as Record<string, unknown>;
      form[prop] = stepMeasurement(form[prop], dir, this.currentValue(key));
      hapticLight();
    },

    /**
     * Placeholder d'un champ : « préc. 84,6 » (sa dernière valeur, marquée pour ne pas être
     * prise pour une saisie), sinon « Optionnel ».
     */
    placeholderFor(key: MetricKey): string {
      const v = this.currentValue(key);
      return v === null ? 'Optionnel' : `préc. ${this.formatCm(v)}`;
    },

    /**
     * Intertitre du groupe, avec l'unité (« Bras · cm ») ; la taille se mesure au nombril,
     * ou au plus étroit chez la femme.
     */
    groupLabel(id: IssueGroup): string {
      const label =
        id === 'trunk' ? this.waistGroupLabel : (GROUP_LABELS.find((g) => g[0] === id)?.[1] ?? '');
      return `${label} · cm`;
    },

    get waistGroupLabel(): string {
      return this.sex === 'female'
        ? 'Taille (au plus étroit) et hanches'
        : 'Taille (au nombril) et hanches';
    },

    /** Consigne du tour de taille (protocole US Navy selon le sexe). */
    get waistHowTo(): string {
      return this.sex === 'female'
        ? 'Au plus étroit, entre les côtes et le nombril, en fin d’expiration.'
        : 'Au nombril, en fin d’expiration, ventre relâché.';
    },

    /** Où placer le ruban pour cette mesure (sous son libellé). */
    fieldHint(key: MetricKey): string {
      return key === 'waist' ? this.waistHowTo : MEASURE_HINTS[key];
    },

    /** La même consigne, montrée par le mannequin (scripts/mannequin/moves/tapes.mjs). */
    tapeId(key: MetricKey): string {
      return `tape-${key === 'waist' && this.sex === 'female' ? 'waist-narrow' : key}`;
    },
    tapeFigure(f: FormFieldView) {
      return { id: this.tapeId(f.key), name: f.where, tape: true };
    },
    toggleTape(key: MetricKey): void {
      this.tapeFor = this.tapeFor === key ? '' : key;
    },

    setRemind(days: number): void {
      this.remindDays = days === 28 ? 28 : 14;
      writePrefs({ r: this.remindDays });
    },

    // ── Comparer deux dates ───────────────────────────────────

    /** Dates mesurées, de la plus récente à la plus ancienne (options des menus). */
    get compareDates(): Array<{ v: string; l: string }> {
      const seen = new Set<string>();
      const out: Array<{ v: string; l: string }> = [];
      for (let i = this.entries.length - 1; i >= 0; i--) {
        const d = this.entries[i]!.date.slice(0, 10);
        if (seen.has(d)) continue;
        seen.add(d);
        out.push({ v: d, l: this.formatDate(d) });
      }
      return out;
    },

    /** Paire par défaut : il y a ~30 jours (sinon la première) et la dernière mesure. */
    get _cmpPair(): { fromDate: string; toDate: string } | null {
      return defaultMeasurementPair(this.entries, localIsoDay(new Date()), 30);
    },

    /** Date « avant » des menus : le choix s'il existe encore, sinon la paire par défaut. */
    get cmpFrom(): string {
      const d = this._cmpFrom;
      return d && this.compareDates.some((x) => x.v === d) ? d : (this._cmpPair?.fromDate ?? '');
    },
    /** « Avant » choisi après « Après » : les deux menus sont échangés (ordre chronologique). */
    set cmpFrom(v: string) {
      const to = this.cmpTo;
      if (to && v > to) {
        this._cmpFrom = to;
        this._cmpTo = v;
      } else this._cmpFrom = v;
    },

    get cmpTo(): string {
      const d = this._cmpTo;
      return d && this.compareDates.some((x) => x.v === d) ? d : (this._cmpPair?.toDate ?? '');
    },
    set cmpTo(v: string) {
      const from = this.cmpFrom;
      if (from && v < from) {
        this._cmpTo = from;
        this._cmpFrom = v;
      } else this._cmpTo = v;
    },

    /** Zones mesurées aux deux dates (« 84 → 82,2 cm · −1,8 cm »), puis le poids de chaque jour. */
    get compareRows(): CompareRowView[] {
      if (!this.cmpFrom || !this.cmpTo) return [];
      const keys = FORM_FIELDS.map(([k]) => k);
      const rows: CompareRowView[] = compareMeasurements(
        this.entries,
        this.cmpFrom,
        this.cmpTo,
        keys,
      ).map((r) => ({
        key: r.key,
        label: FULL_LABELS[r.key],
        value: `${fr1(r.from)} → ${fr1(r.to)} cm`,
        delta: `${signed(r.delta)} cm`,
      }));
      const [a, b] =
        this.cmpFrom <= this.cmpTo ? [this.cmpFrom, this.cmpTo] : [this.cmpTo, this.cmpFrom];
      const wa = this.weightsByDay[a]?.weight ?? null;
      const wb = this.weightsByDay[b]?.weight ?? null;
      if (wa !== null || wb !== null) {
        rows.push({
          key: 'weight',
          label: 'Poids',
          value: `${wa === null ? '—' : fr1(wa)} → ${wb === null ? '—' : fr1(wb)} kg`,
          delta: wa !== null && wb !== null ? `${signed(wb - wa)} kg` : 'pesée manquante',
        });
      }
      return rows;
    },

    metricDelta(key: MetricKey): number | null {
      const pts = this.filteredEntries.filter((e) => val(e, key) !== undefined);
      if (pts.length < 2) return null;
      return val(pts.at(-1)!, key)! - val(pts[0]!, key)!;
    },

    /** Flèche d'évolution (→ tournée vers le haut ou le bas), '' si stable. */
    deltaArrowClass(key: MetricKey): string {
      const d = this.metricDelta(key);
      if (d === null || Math.abs(d) < 0.05) return '';
      return d > 0 ? '-rotate-45' : 'rotate-45';
    },

    /** Pastille de couleur d'une mesure (tuiles « Toutes les mesures »). */
    metricDot(key: MetricKey): string {
      const def = (this.metrics as MetricDef[]).find((m) => m.key === key);
      return `background-color: ${def ? def.color : ROLE_COLORS.muted}`;
    },

    hasData(key: MetricKey): boolean {
      return this.entries.some((e) => val(e, key) !== undefined);
    },

    chartPoints(key?: MetricKey): Array<{ x: number; y: number }> {
      const k = key ?? this.activeMetric;
      return this.filteredEntries
        .filter((e) => val(e, k) !== undefined)
        .map((e) => ({ x: Date.parse(e.date), y: val(e, k)! }));
    },

    // ── Historique détaillé ───────────────────────────────────

    /** Toutes les dates, de la plus récente à la plus ancienne, avec toutes leurs valeurs. */
    get historyDays(): HistoryDayView[] {
      const keys = FORM_FIELDS.map(([k]) => k);
      return measurementTimeline(this.entries, keys).map((day) => {
        const rows: DayDetailRow[] = day.values.map((v) => ({
          key: v.key,
          label: FULL_LABELS[v.key],
          value: `${this.formatCm(v.value)} cm`,
          delta:
            v.delta === null || v.prevDate === null
              ? '1re mesure'
              : `${signed(v.delta)} cm depuis le ${this.formatDate(v.prevDate)}`,
        }));
        const w = this.weightsByDay[day.date];
        if (w?.weight != null) {
          rows.push({ key: 'weight', label: 'Poids', value: `${fr1(w.weight)} kg`, delta: '' });
        }
        if (w?.bodyFatPct != null) {
          rows.push({
            key: 'bodyFat',
            label: 'Masse grasse',
            value: `${fr1(w.bodyFatPct)} %`,
            delta: 'saisie avec la pesée',
          });
        }
        return { id: day.id, date: day.date, note: day.note, entry: day.entry, rows };
      });
    },

    /** Dates affichées : les HISTORY_LIMIT plus récentes, ou toutes après « Tout afficher ». */
    get visibleDays(): HistoryDayView[] {
      return historyWindow(this.historyDays, HISTORY_LIMIT, this.showAllHistory).items;
    },

    /** Nombre de dates masquées (0 : tout est affiché). */
    get hiddenDays(): number {
      return this.showAllHistory ? 0 : Math.max(0, this.entries.length - HISTORY_LIMIT);
    },

    /** « Tout afficher (42) » */
    get showAllLabel(): string {
      return `Tout afficher (${this.entries.length})`;
    },

    isDayOpen(id: string): boolean {
      return this.openDays.includes(id);
    },

    toggleDay(id: string): void {
      this.openDays = this.isDayOpen(id)
        ? this.openDays.filter((d) => d !== id)
        : [...this.openDays, id];
    },

    /** Toutes les valeurs de la mesure active (brutes), de la plus récente à la plus ancienne. */
    get _activeMetricRows(): ReturnType<typeof metricHistory> {
      return metricHistory(this.entries, this.activeMetric);
    },

    /**
     * Historique de la mesure active, déjà formaté : les HISTORY_LIMIT plus récentes,
     * ou toutes après « Toutes les valeurs (N) » (pour cette mesure seulement).
     */
    get activeHistory(): MetricHistoryView[] {
      const all = this.metricHistoryAllFor === this.activeMetric;
      return historyWindow(this._activeMetricRows, HISTORY_LIMIT, all).items.map((r) => ({
        id: r.id,
        date: this.formatDate(r.date),
        value: `${this.formatCm(r.value)} cm`,
        change:
          r.delta === null
            ? 'Première mesure'
            : `${signed(r.delta)} cm · ${signed(r.sinceFirst ?? 0)} cm depuis le début`,
      }));
    },

    /** Valeurs de la mesure active masquées (0 : tout est affiché). */
    get activeHistoryHidden(): number {
      const all = this.metricHistoryAllFor === this.activeMetric;
      return historyWindow(this._activeMetricRows, HISTORY_LIMIT, all).hidden;
    },

    /** « Toutes les valeurs (42) » */
    get activeHistoryAllLabel(): string {
      return `Toutes les valeurs (${this._activeMetricRows.length})`;
    },

    showAllMetricHistory(): void {
      this.metricHistoryAllFor = this.activeMetric;
    },

    /** « Historique · Bras gauche » */
    get activeHistoryTitle(): string {
      return `Historique · ${FULL_LABELS[this.activeMetric]}`;
    },

    /** État vide de l'historique de la mesure active. */
    get activeHistoryEmpty(): string {
      return `Aucune valeur de ${FULL_LABELS[this.activeMetric].toLowerCase()} enregistrée.`;
    },

    // ── Persistence ───────────────────────────────────────────

    destroy(): void {
      this._stopNewDay?.();
    },

    async init(): Promise<void> {
      // Page restée ouverte jusqu'au lendemain : les mesures ne partent pas à la date d'hier.
      this._stopNewDay?.();
      this._stopNewDay = onNewDay((from, to) => {
        if (!this.editingId && this.fDate === from) this.fDate = to;
      });
      const prefs = readPrefs();
      this.activeMetric = METRICS.some((m) => m.key === prefs.m) ? (prefs.m as MetricKey) : 'chest';
      this.remindDays = prefs.r === 28 ? 28 : 14;
      try {
        const deps = await getDeps();
        const [stored, storedMeta, weights, progress, profile] = await Promise.all([
          deps.storage.get(STORAGE_KEY),
          deps.storage.get<unknown[]>(PHOTOS_KEY),
          deps.storage.get<unknown[]>(STORAGE_KEYS.BODYWEIGHT_ENTRIES),
          loadPhotos(deps.storage).catch(() => []),
          loadUserProfile(deps.storage).catch(() => null),
        ]);
        this.entries = Array.isArray(stored) ? sortByDate(stored as MeasurementEntry[]) : [];
        this.entriesRead = true;
        this.weightsByDay = Array.isArray(weights)
          ? sameDayByDate(weights as Array<{ date: string }>)
          : {};
        this.progressPhotoCount = progress.length;
        if (profile?.sex === 'female') this.sex = 'female';
        this.ready = true; // les images des anciennes photos suivent

        // Anciennes photos : lues telles quelles (image inline ou clé séparée), sans migration.
        if (Array.isArray(storedMeta) && storedMeta.length > 0) {
          const list = storedMeta.filter(
            (m): m is PhotoMeta => !!m && typeof (m as PhotoMeta).id === 'string',
          );
          this._photoMeta = list;
          this.photos = await this._loadPhotos(list, deps);
        }
      } catch (err) {
        console.error('[mensurations] init failed:', err);
      }
    },

    /** Images des anciennes photos : inline (premier format) ou depuis leur clé individuelle. */
    async _loadPhotos(
      meta: PhotoMeta[],
      deps: Awaited<ReturnType<typeof getDeps>>,
    ): Promise<ProgressPhoto[]> {
      const dataArr = await Promise.all(
        meta.map((m) =>
          typeof (m as Partial<ProgressPhoto>).base64 === 'string'
            ? { base64: (m as ProgressPhoto).base64 }
            : deps.storage.get<{ base64: string }>(photoDataKey(m.id)).catch(() => null),
        ),
      );
      return meta.map((m, i) => ({ ...m, base64: dataArr[i]?.base64 ?? '' }));
    },

    // ── Anciennes photos (lecture seule) ──────────────────────

    get photosDesc(): ProgressPhoto[] {
      return [...this.photos].sort((a, b) => (b.takenAt ?? '').localeCompare(a.takenAt ?? ''));
    },

    /** « 3 photos » / « Aucune photo pour l'instant » (carte Photos de progrès). */
    get progressPhotoText(): string {
      const n = this.progressPhotoCount;
      if (n === 0) return "Aucune photo pour l'instant";
      return n > 1 ? `${n} photos` : '1 photo';
    },

    /** « Anciennes photos (2) » */
    get legacyPhotosLabel(): string {
      return `Anciennes photos (${this.photos.length})`;
    },

    async deletePhoto(id: string): Promise<void> {
      const gone = this._photoMeta.find((m) => m.id === id);
      const meta = this._photoMeta.filter((m) => m.id !== id);
      try {
        const deps = await getDeps();
        // Image dans sa clé séparée : on la supprime. Les autres éléments sont réécrits
        // exactement comme stockés (inline ou non) : aucune image ne passe dans la clé
        // synchronisée, même si les deux formats se mêlent (fusion par id).
        if (gone && typeof (gone as Partial<ProgressPhoto>).base64 !== 'string') {
          await deps.storage.remove(photoDataKey(id));
        }
        await deps.storage.set(PHOTOS_KEY, meta);
        this._photoMeta = meta;
        this.photos = this.photos.filter((p) => p.id !== id);
        if (this.selectedPhotoId === id) this.selectedPhotoId = null;
      } catch (err) {
        console.error('[mensurations] deletePhoto failed:', err);
        notify('error', 'Échec suppression de la photo. Réessaie.');
      }
    },

    formatPhotoDate(iso: string): string {
      try {
        return frDate(localDayDate(iso) ?? new Date(iso), {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          ...yearOption(iso),
        });
      } catch {
        return iso;
      }
    },

    /**
     * À attendre avant d'écrire la liste : après une lecture ratée ou pas encore finie, la
     * liste en mémoire est vide et l'enregistrer effacerait tout l'historique.
     */
    async _entriesReady(): Promise<boolean> {
      try {
        if (!this.entriesRead) {
          const stored = await (await getDeps()).storage.get(STORAGE_KEY);
          this.entries = Array.isArray(stored) ? sortByDate(stored as MeasurementEntry[]) : [];
          this.entriesRead = true;
        }
      } catch (err) {
        notifyWriteFailed('tes mesures', err);
      }
      return this.entriesRead;
    },

    async addEntry(): Promise<void> {
      // canSave inclut les bornes de chaque tour (défense : revérifiées avant d'écrire).
      if (!this.canSave || this.measureIssue) return;
      if (!(await this._entriesReady())) return;
      const date = this.fDate;
      // Des mesures existent déjà ce jour-là : confirmation avant de les compléter.
      if (this.mergeTarget && this.pendingMergeDate !== date) {
        this.pendingMergeDate = date;
        hapticLight();
        return;
      }
      const target = this.mergeTarget;
      const editingId = this.editingId;
      const before = this.entries;
      const form = this as unknown as Record<string, unknown>;
      const entry: MeasurementEntry = {
        id: editingId ?? crypto.randomUUID(),
        date,
        updatedAt: new Date().toISOString(),
      };
      for (const [k, f] of FORM_FIELDS) {
        const v = form[f];
        if (typeof v === 'number' && v > 0) (entry as unknown as Record<string, unknown>)[k] = v;
      }
      if (this.fNote.trim()) entry.note = this.fNote.trim();
      // Fusion avec les mesures de ce jour (seulement celles-là) ; les autres dates restent intactes.
      const saved: MeasurementEntry = target ? { ...target, ...entry, id: target.id } : entry;
      const next = placeByDate(
        before,
        saved,
        (e) => e.id === editingId || (target !== null && e.id === target.id),
      );
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEY, next);
        this.entries = next;
        // Première mesure : le formulaire ne disparaît pas sous le doigt (dates suivantes).
        if (!editingId) this.entryOpen = true;
        // Fusion dans une autre date : son état déplié suit l'identifiant conservé.
        if (target && editingId && editingId !== target.id && this.isDayOpen(editingId)) {
          this.openDays = this.openDays.filter((d) => d !== editingId && d !== target.id);
          this.openDays.push(target.id);
        }
        window.dispatchEvent(new Event(BODY_CHANGED_EVENT));
        this._resetForm();
        if (this.period < 9999 && date < periodStartDay(this.period)) {
          this.period = 9999;
        }
        hapticSuccess();
        const when = date === localIsoDay(new Date()) ? '' : ` pour le ${this.formatDate(date)}`;
        if (target || editingId) {
          this._offerUndo(before, `Mensurations${when} mises à jour`);
        } else {
          // L'annulation précédente ne doit pas effacer cette nouvelle mesure.
          this.undoEntries = null;
          notify('success', `Mensurations enregistrées${when} ✓`);
        }
      } catch (err) {
        notifyWriteFailed('les mensurations', err);
      }
    },

    /** Charge une entrée de l'historique dans le formulaire (valeurs et date modifiables). */
    startEdit(entry: MeasurementEntry): void {
      const form = this as unknown as Record<string, unknown>;
      for (const [k, f] of FORM_FIELDS) form[f] = val(entry, k) ?? null;
      this.fNote = entry.note ?? '';
      this.fDate = entry.date;
      this.editingId = entry.id;
      this.pendingMergeDate = '';
      hapticLight();
      showFormNow();
      bringIntoView('mens-form');
    },

    cancelEdit(): void {
      this._resetForm();
    },

    cancelMerge(): void {
      this.pendingMergeDate = '';
    },

    async removeEntry(id: string): Promise<void> {
      const before = this.entries;
      const removed = before.find((e) => e.id === id);
      const next = before.filter((e) => e.id !== id);
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEY, next);
        this.entries = next;
        this.openDays = this.openDays.filter((d) => d !== id);
        if (this.editingId === id) this._resetForm();
        window.dispatchEvent(new Event(BODY_CHANGED_EVENT));
        hapticLight();
        this._offerUndo(
          before,
          removed ? `Mesures du ${this.formatDate(removed.date)} supprimées` : 'Mesures supprimées',
        );
      } catch (err) {
        console.error('[mensurations] removeEntry failed:', err);
        notify('error', 'Échec suppression. Réessaie.');
      }
    },

    _offerUndo(before: MeasurementEntry[], label: string): void {
      this.undoEntries = before;
      this.undoLabel = label;
      if (this._undoTimer) clearTimeout(this._undoTimer);
      this._undoTimer = setTimeout(() => {
        this.undoEntries = null;
      }, 6000);
    },

    async undoLast(): Promise<void> {
      const before = this.undoEntries;
      if (!before) return;
      this.undoEntries = null;
      if (this._undoTimer) clearTimeout(this._undoTimer);
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEY, before);
        this.entries = before;
        window.dispatchEvent(new Event(BODY_CHANGED_EVENT));
      } catch (err) {
        notifyWriteFailed('les mensurations', err);
      }
    },

    _resetForm(): void {
      this.fNeck = this.fShoulders = this.fChest = this.fWaist = this.fHips = null;
      this.fLeftBicep = this.fRightBicep = this.fLeftThigh = this.fRightThigh = null;
      this.fLeftCalf = this.fRightCalf = null;
      this.fNote = '';
      this.fDate = localIsoDay(new Date());
      this.editingId = null;
      this.pendingMergeDate = '';
      this.tapeFor = '';
    },

    // ── Formatting ────────────────────────────────────────────

    formatDate(iso: string): string {
      try {
        return frDate(localDayDate(iso) ?? new Date(iso), {
          day: 'numeric',
          month: 'short',
          ...yearOption(iso),
        });
      } catch {
        return iso;
      }
    },

    entrySummary(entry: MeasurementEntry): string {
      // Ordre des libellés courts de la grille (Poitrine, Taille… Mollet D, Cou) :
      // une entrée qui n'a que des zones secondaires les nomme aussi.
      const parts: string[] = [];
      for (const key of SUMMARY_ORDER) {
        const v = val(entry, key);
        const label = METRICS.find((m) => m.key === key)?.label ?? FULL_LABELS[key];
        if (v !== undefined) parts.push(`${label} ${this.formatCm(v)}`);
        if (parts.length >= 2) break;
      }
      const extraCount =
        FORM_FIELDS.filter(([k]) => val(entry, k) !== undefined).length - parts.length;
      if (extraCount > 0) parts.push(`+${extraCount}\u00a0${extraCount > 1 ? 'autres' : 'autre'}`);
      return parts.join(' · ') || entry.note || '';
    },

    // ── SVG Chart ─────────────────────────────────────────────

    /** Parcours au doigt de la courbe (directive x-scrub) : un point par mesure. */
    chartScrub(): ScrubData | null {
      const pts = this.chartPoints();
      if (pts.length < 2) return null;
      const g = mensurationsChartGeometry(pts);
      return {
        w: g.W,
        h: g.H,
        top: g.padY - 4,
        bottom: g.chartH,
        points: pts.map((p) => ({
          x: g.sx(p.x),
          y: g.sy(p.y),
          label: frDate(localDayDate(utcDay(p.x)) ?? new Date(p.x), {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          }),
          value: `${this.formatCm(p.y)} cm`,
        })),
      };
    },

    chartSvg(): string {
      const pts = this.chartPoints();
      if (pts.length < 2) return '';

      const metricDef = this.activeMetricDef;
      // Les textes et la grille utilisent currentColor (gris système du conteneur),
      // ce qui fonctionne en mode sombre comme en mode clair.
      const { W, H, padL, padR, padY, chartH, step, maxY, dy, sx, sy } =
        mensurationsChartGeometry(pts);

      // Une seule teinte pour la série : violet (--k-info), l'accent corail
      // reste réservé à l'action principale. Classes Tailwind (fill-/stroke-,
      // currentColor des dégradés) car x-svg retire les attributs style.
      const FILL = 'fill-kinetic-purple';
      const STROKE = 'stroke-kinetic-purple';

      const linePath = smoothLine(pts.map((p) => [sx(p.x), sy(p.y)] as const));

      const lastP = pts.at(-1)!;
      const areaPath =
        linePath +
        ` L ${sx(lastP.x).toFixed(1)} ${chartH.toFixed(1)}` +
        ` L ${padL} ${chartH.toFixed(1)} Z`;

      const fmtCm = (v: number) => frNumber(v, { maximumFractionDigits: step < 1 ? 1 : 0 });

      // 3 lignes de repère (haut, milieu, bas) avec leur valeur à droite
      const gridLines = [0, 0.5, 1]
        .map((ratio) => {
          const y = padY + ratio * (chartH - padY * 2);
          const v = maxY - ratio * dy;
          return (
            `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"` +
            ` stroke="currentColor" stroke-opacity="${ratio === 1 ? '0.22' : '0.16'}" stroke-width="1"` +
            ` stroke-linecap="round" stroke-dasharray="${ratio === 1 ? '0' : '2 5'}"/>` +
            `<text x="${W}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="currentColor"` +
            ` font-size="12">${fmtCm(v)}</text>`
          );
        })
        .join('');

      // Points de mesure (petits jeux de données seulement — évite le bruit visuel)
      const dots =
        pts.length <= 20
          ? pts
              .slice(0, -1)
              .map(
                (p) =>
                  `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="2.5"` +
                  ` class="${FILL} stroke-kinetic-surface" stroke-width="1.5"/>`,
              )
              .join('')
          : '';

      const lastCx = sx(lastP.x).toFixed(1);
      const lastCy = sy(lastP.y).toFixed(1);

      // Jours des mesures (x = minuit UTC du jour) affichés en jour LOCAL : justes dans tous les fuseaux.
      const fmt = (x: number) => this.formatDate(utcDay(x));
      const d0 = pts[0]!.x;
      const dN = lastP.x;

      return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Courbe ${metricDef.label}" class="block overflow-visible">
        <defs class="text-kinetic-purple">
          <linearGradient id="mens-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="currentColor" stop-opacity="0.34"/>
            <stop offset="0.6" stop-color="currentColor" stop-opacity="0.07"/>
            <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="mens-line" gradientUnits="userSpaceOnUse" x1="${padL}" y1="0" x2="${W - padR}" y2="0">
            <stop offset="0" stop-color="currentColor" stop-opacity="0.6"/>
            <stop offset="1" stop-color="currentColor"/>
          </linearGradient>
        </defs>
        ${gridLines}
        <path d="${areaPath}" fill="url(#mens-area)"/>
        <path d="${linePath}" fill="none" class="${STROKE}" stroke-opacity="0.22" stroke-width="7"
              stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${linePath}" fill="none" stroke="url(#mens-line)" stroke-width="2.75"
              stroke-linecap="round" stroke-linejoin="round"/>
        ${dots}
        <circle cx="${lastCx}" cy="${lastCy}" r="9" class="${FILL}" fill-opacity="0.22"/>
        <circle cx="${lastCx}" cy="${lastCy}" r="5.5"
                class="${FILL} stroke-kinetic-surface" stroke-width="2.5"/>
        <text x="${padL}" y="${H - 2}" fill="currentColor" font-size="12">${fmt(d0)}</text>
        <text x="${W - padR}" y="${H - 2}" text-anchor="end" fill="currentColor" font-size="12">${fmt(dN)}</text>
      </svg>`;
    },
  };
}
