/**
 * Récup › Mobilité (/mobilite) : échauffer, gagner de l'amplitude, souplesse, retour au
 * calme. Contenu et logique pure : @kinetic/core (mobility.domain, lot « core-mobility »
 * chargé avec cette page).
 *
 * Écrans portés par la requête (partageables, compatibles avec le bouton retour) :
 *  - /mobilite?objectif=souplesse    liste filtrée ;
 *  - /mobilite?routine=<id>          fiche d'une routine ;
 *  - /mobilite?exo=<id>              fiche d'un mouvement ;
 *  - /mobilite?tous=1                tous les mouvements, par catégorie ;
 *  - /mobilite?routine=<id>&lecture=1 lecteur guidé ;
 *  - …&depuis=<routineId|tous>        fiche ouverte depuis une routine ou la liste complète
 *    (le bouton « Retour » y revient) ;
 *  - /mobilite?seance=<modèle|en-cours> échauffement suggéré pour une séance ;
 *  - /mobilite?seance=<…>&lecture=1   lecteur de cet échauffement ;
 *  - /mobilite?test=<id>              test d'amplitude : protocole, saisie, tendance ;
 *  - /mobilite?historique=1          historique : semaines, journal complet, progrès des tests.
 *
 * Lecteur : temps calculé depuis l'heure absolue (horloge du domaine interval-timer),
 * donc juste après une mise en arrière-plan ; bips des 3 dernières secondes (coupables),
 * vibration légère à chaque transition, écran gardé allumé si le réglage est actif.
 * Routine enregistrée dans le journal (MOBILITY_LOG) dès la moitié des étapes faites.
 *
 * Séance : on ne fait que naviguer (aucune donnée ajoutée à la séance) ; « Commencer la
 * séance » reprend le mécanisme de l'accueil (PROGRAM_AUTO_TEMPLATE).
 */
import {
  frDate,
  STORAGE_KEYS,
  MOBILITY_AFTER_SESSION_HINT,
  MOBILITY_APPROACH_HINT,
  MOBILITY_CATEGORY_LABELS,
  MOBILITY_DRILLS,
  MOBILITY_EQUIPMENT_LABELS,
  MOBILITY_EVIDENCE_LABELS,
  mobilityReviewLine,
  MOBILITY_GOALS,
  MOBILITY_JOINT_LABELS,
  MOBILITY_LEVEL_LABELS,
  MOBILITY_PATTERN_LABELS,
  MOBILITY_PATTERN_SHORT,
  MOBILITY_PROGRAMS,
  MOBILITY_REGION_LABELS,
  MOBILITY_ROUTINES,
  MOBILITY_SAFETY,
  ROM_PROGRESS_NOTE,
  ROM_TESTS,
  STRETCH_PLATEAU_NOTE,
  STRETCH_WEEKLY_MIN,
  STRETCH_WEEKLY_PLATEAU,
  appendMobilityLog,
  appendRomEntry,
  dueForRetest,
  getMobilityProgram,
  getRomTest,
  limitingJointsFrom,
  normalizeProgramState,
  normalizeRomEntries,
  programProgress,
  romAsymmetry,
  romReferenceText,
  elevationDeg,
  hangingAxisSign,
  steadyAngle,
  tiltFromVerticalDeg,
  trimSamples,
  type AngleSample,
  romNeedsWork,
  romTrend,
  romValue,
  mobilityTotals,
  mobilityWeeks,
  suggestWarmup,
  weeklyStretchMinutes,
  buildPlayerSteps,
  deleteCollectionItems,
  formatMobilityDose,
  formatTimerClock,
  getMobilityDrill,
  getMobilityRoutine,
  getMobilitySource,
  itemTombstoneKey,
  mobilityDaySec,
  mobilityLogSummary,
  mobilityRoutinesByGoal,
  mobilitySessionSec,
  normalizeMobilityLog,
  pauseTimerClock,
  resumeTimerClock,
  routineDurationSec,
  routineSteps,
  shouldLogMobility,
  startTimerClock,
  staticWarning,
  stepDose,
  timerCueToPlay,
  timerElapsedMs,
  timerSnapshot,
  type MobilityDrill,
  type MobilityGoal,
  type MobilityLogEntry,
  type MobilityPlayerStep,
  type MobilityProgramState,
  type MobilityRoutine,
  type MobilityVersion,
  type RomTest,
  type RomTestEntry,
  type WarmupExercise,
  type WarmupSuggestion,
  type TimerClock,
  type TimerPhase,
} from '@kinetic/core';
import Alpine from 'alpinejs';
import { getDeps } from '../deps';
import { currentHistoryIdx } from '../lib/nav-motion';
import { navigate } from '../router';
import { hapticLight, hapticSuccess } from '../lib/haptics';
import { requestMotionPermission, watchGravity } from '../lib/motion-sensor';
import { closeAudio, playCue, unlockAudio } from '../lib/timer-audio';
import { startTicking, stopTicking } from '../lib/timer-ticking';
import { type SessionWakeLock } from '../lib/wake-lock';
import { loadExercises } from '../lib/training/storage';
import { loadActiveSession } from '../lib/training/active-session';
import { localIsoDate } from '../lib/training/next-session';
import { notify } from '../lib/notify';
import { notifyWriteFailed } from '../lib/write-errors';
import { lineChart } from '../lib/line-chart';
import { plain } from '../lib/plain';
import type { Shown } from '../components/figure-box';

type View = 'list' | 'routine' | 'drill' | 'all' | 'player' | 'test' | 'history';

/** Séance visée par l'échauffement suggéré : modèle, ou séance en cours (exercices réels). */
interface SeanceInfo {
  /** Modèle à lancer avec « Commencer la séance » ('' : séance libre en cours). */
  templateId: string;
  name: string;
  exercises: WarmupExercise[];
}

/** Valeurs du formulaire de test (chaînes des champs ; '' = vide). */
interface RomForm {
  date: string;
  left: string;
  right: string;
  value: string;
  note: string;
}

/** Mesure d'un angle au téléphone (tests en degrés). */
interface RomMeasureState {
  side: '' | 'left' | 'right' | 'value';
  /** ref : position de départ ; wait : 3 s pour se placer ; go : lecture ; done / error. */
  phase: '' | 'ref' | 'wait' | 'go' | 'done' | 'error';
  deg: number | null;
  msg: string;
}

const GOALS: readonly MobilityGoal[] = ['echauffer', 'amplitude', 'souplesse', 'calme'];
/** Libellés courts des segments (« Retour au calme » ne tient pas à 320 px). */
const SEG_LABELS: Record<MobilityGoal, string> = {
  echauffer: 'Échauffer',
  amplitude: 'Amplitude',
  souplesse: 'Souplesse',
  calme: 'Calme',
};
const SOURCE_TYPES: Record<string, string> = {
  MA: 'Méta-analyse',
  RS: 'Revue systématique',
  ECR: 'Essai contrôlé',
  RN: 'Revue',
  position: 'Prise de position',
  fiabilite: 'Étude de fiabilité',
  transversale: 'Étude transversale',
  praticien: 'Avis de praticiens',
};

interface Prefs {
  goal?: MobilityGoal;
  version?: MobilityVersion;
  sound?: boolean;
}

function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.MOBILITY_PREFS);
    const p = raw ? (JSON.parse(raw) as Prefs) : {};
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}

function writePrefs(p: Prefs): void {
  try {
    localStorage.setItem(STORAGE_KEYS.MOBILITY_PREFS, JSON.stringify(p));
  } catch {
    /* stockage indisponible : préférence non retenue */
  }
}

/** Écran de Mobilité (clé stable) d'une requête : liste, routine, mouvement, tous, lecteur. */
export function screenKey(search: string): string {
  const q = new URLSearchParams(search);
  const seance = q.get('seance');
  if (seance) return q.get('lecture') === '1' ? `lecture-seance:${seance}` : `seance:${seance}`;
  const routine = q.get('routine');
  if (routine) return q.get('lecture') === '1' ? `lecture:${routine}` : `routine:${routine}`;
  const test = q.get('test');
  if (test) return `test:${test}`;
  const exo = q.get('exo');
  if (exo) return `exo:${exo}`;
  if (q.get('historique') === '1') return 'historique';
  return q.get('tous') === '1' ? 'tous' : 'liste';
}

/** Dernier écran de Mobilité affiché et son rang d'historique : « Retour » revient en
 *  arrière (history.back) quand l'écran parent est juste avant, sinon il y navigue. */
let lastScreen: { key: string; idx: number } | null = null;
/** « Lancer » touché : le lecteur démarre seul à l'ouverture (son débloqué par ce toucher). */
let autoStart = false;
/** Tests d'amplitude montrés d'abord ; le reste sur demande, gardé au retour d'un test. */
const FIRST_ROM_TESTS = 3;
let romExpanded = false;
/** Écran (page) qui détient le contexte audio : lui seul le ferme en partant. */
let audioOwner: number | null = null;
let instances = 0;
/** Écoute du capteur en cours (hors état Alpine : fonctions, pas des données). */
let measStop: (() => void) | null = null;
let measTimer: ReturnType<typeof setInterval> | null = null;

/** Tâche « Mobilité 10 minutes » de la routine Récup, cochée dès 8 min de mobilité dans la
 *  journée (marge pour les routines courtes ; même tâche, aucune récompense en plus). */
const RECUP_TASK = 'morning-stretch';
const RECUP_TASK_MIN = 8;
/** Séance ouverte par « Commencer la séance » (même mécanisme que l'accueil). */
const SEANCE_IN_PROGRESS = 'en-cours';

async function completeRecupTask(): Promise<void> {
  try {
    const store = Alpine.store('vitalite') as
      | {
          tasks?: Array<{ id: string; done: boolean }>;
          complete?: (id: string, byUser?: boolean) => Promise<void>;
        }
      | undefined;
    const task = store?.tasks?.find((t) => t.id === RECUP_TASK);
    if (task && !task.done && store?.complete) await store.complete(RECUP_TASK, false);
  } catch {
    /* routine indisponible : la tâche reste à cocher à la main */
  }
}

const isGoal = (v: unknown): v is MobilityGoal => GOALS.includes(v as MobilityGoal);
const minutes = (sec: number): string => `${Math.max(1, Math.round(sec / 60))} min`;

/** Durée lisible d'un total en minutes : « 45 min », « 3 h 05 ». */
export function totalDuration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${String(min % 60).padStart(2, '0')}`;
}

/** Jour d'une routine dans l'historique complet : relatif sur 7 jours, puis la date
 *  (l'année quand ce n'est pas l'année en cours). */
export function historyDay(iso: string, now: Date): string {
  const rel = relativeDay(iso, now);
  const d = new Date(iso);
  if (d.getFullYear() === now.getFullYear() || /^(Aujourd|Hier|Il y a)/.test(rel)) return rel;
  return frDate(d, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Barres des minutes par semaine (de la plus ancienne à la semaine en cours, en pleine
 * couleur). Décoratif (aria-hidden) : le résumé chiffré est écrit à côté.
 */
export function weekBarsSvg(weeks: ReadonlyArray<{ start: string; minutes: number }>): string {
  if (weeks.length === 0) return '';
  const W = 320;
  const H = 128;
  const top = 16;
  const bottom = 20;
  const gap = 4;
  const n = weeks.length;
  const barW = (W - gap * (n - 1)) / n;
  const max = Math.max(1, ...weeks.map((w) => w.minutes));
  const plotH = H - top - bottom;
  const f = (v: number) => v.toFixed(1);
  let bars = '';
  weeks.forEach((w, i) => {
    const h = w.minutes > 0 ? Math.max(3, (w.minutes / max) * plotH) : 2;
    const x = i * (barW + gap);
    const op = w.minutes === 0 ? '0.2' : i === n - 1 ? '1' : '0.55';
    bars += `<rect x="${f(x)}" y="${f(top + plotH - h)}" width="${f(barW)}" height="${f(h)}" rx="3" fill="currentColor" fill-opacity="${op}"/>`;
  });
  const first = shortDate(weeks[0]!.start);
  const labels =
    `<text x="0" y="${H - 4}" fill="currentColor" font-size="11">${first}</text>` +
    `<text x="${W}" y="${H - 4}" fill="currentColor" font-size="11" text-anchor="end">Cette semaine</text>` +
    `<text x="0" y="10" fill="currentColor" font-size="11">${max} min</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="w-full h-auto" role="img" aria-hidden="true"><g class="text-kinetic-neon">${bars}</g>${labels}</svg>`;
}

/** « Aujourd'hui », « Hier », « Il y a 3 jours », puis « 12 nov. ». */
export function relativeDay(iso: string, now: Date): string {
  const d = new Date(iso);
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const b = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((a - b) / 86_400_000);
  if (days <= 0) return 'Aujourd’hui';
  if (days === 1) return 'Hier';
  if (days < 7) return `Il y a ${days} jours`;
  return frDate(d, { day: 'numeric', month: 'short' });
}

/** « Vélo ou rameur ou marche » : majuscule au premier élément seulement. */
function gearList(labels: readonly string[]): string {
  return labels.map((l, i) => (i ? l.charAt(0).toLowerCase() + l.slice(1) : l)).join(' ou ');
}

/** Matériel vraiment nécessaire à une routine : étapes non optionnelles seulement, hors
 *  montée en température (vélo OU marche) ; les alternatives d'un même mouvement (bâton ou
 *  élastique) comptent pour un seul accessoire, et rien si « sans matériel » en est une. */
function routineGear(r: MobilityRoutine): string[] {
  const items = new Set<string>();
  for (const s of routineSteps(r, 'courte')) {
    const d = getMobilityDrill(s.drillId);
    if (!d || d.category === 'general' || d.equipment.includes('aucun')) continue;
    items.add(gearList(d.equipment.map((e) => MOBILITY_EQUIPMENT_LABELS[e])));
  }
  return [...items];
}

/** Pastille courte : « Mur +1 » (premier accessoire, sans son alternative). */
function routineEquipment(gear: readonly string[]): string {
  if (gear.length === 0) return 'Sans matériel';
  const first = gear[0]!.split(' ou ')[0]!;
  return gear.length > 1 ? `${first} +${gear.length - 1}` : first;
}

/** Décimale à la française : « 8,5 ». */
const dec = (n: number): string => String(n).replace('.', ',');

/** « 12 nov. » depuis AAAA-MM-JJ. */
function shortDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return frDate(new Date(y!, m! - 1, d!), { day: 'numeric', month: 'short' });
}

/** Valeur lisible d'une mesure : « 8,5 cm », ou le libellé de la note choisie. */
function romUnit(test: RomTest, v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return '–';
  if (test.measure.kind === 'cm') return `${dec(v)} cm`;
  if (test.measure.kind === 'deg') return `${dec(v)}°`;
  return test.measure.grades.find((g) => g.value === v)?.label ?? '–';
}

const lowerFirst = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);

/** « G 8 cm · D 11,5 cm · écart 3,5 cm », « 4 cm » ou « G partiel · D touche sans cambrer ». */
export function romEntryText(e: RomTestEntry, test: RomTest): string {
  if (!test.perSide) return romUnit(test, e.value);
  const graded = test.measure.kind === 'grade';
  const side = (v: number | undefined) =>
    graded ? lowerFirst(romUnit(test, v)) : romUnit(test, v);
  const parts = [`G ${side(e.left)}`, `D ${side(e.right)}`];
  const asym = graded ? null : romAsymmetry(e, test);
  if (asym && asym.diff > 0)
    parts.push(`écart ${romUnit(test, asym.diff)}${asym.flagged ? ' (à surveiller)' : ''}`);
  return parts.join(' · ');
}

/** Champ du formulaire → nombre dans les bornes du test, sinon undefined (vide ou invalide). */
function romField(raw: string, test: RomTest): number | undefined {
  const t = String(raw ?? '')
    .trim()
    .replace(',', '.');
  if (t === '') return undefined;
  const v = Number(t);
  if (!Number.isFinite(v)) return Number.NaN;
  if (test.measure.kind !== 'grade') {
    const step = test.measure.kind === 'deg' ? 1 : 10;
    return v < test.measure.min || v > test.measure.max ? Number.NaN : Math.round(v * step) / step;
  }
  return test.measure.grades.some((g) => g.value === v) ? v : Number.NaN;
}

function sourceRow(key: string) {
  const s = getMobilitySource(key);
  if (!s) return null;
  const link = s.doi
    ? `https://doi.org/${s.doi}`
    : s.pmid
      ? `https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/`
      : (s.url ?? '');
  return {
    key: s.key,
    citation: `${s.citation} (${s.year})`,
    type: SOURCE_TYPES[s.type] ?? s.type,
    takeaway: s.takeaway,
    link,
    linkLabel: s.doi ? 'DOI' : s.pmid ? 'PubMed' : 'Lien',
    verified: s.verified,
  };
}

export function mobilityPage() {
  return {
    view: 'list' as View,
    goal: 'echauffer' as MobilityGoal,
    version: 'courte' as MobilityVersion,
    sound: true,
    routine: null as MobilityRoutine | null,
    drill: null as MobilityDrill | null,
    log: [] as MobilityLogEntry[],
    exerciseNames: {} as Record<string, string>,
    safetyOpen: false,
    whyOpen: false,
    nowMs: Date.now(),
    /** Fiche ouverte depuis une routine (id) ou depuis « Tous les mouvements » (tous). */
    from: '',
    /** ?seance= : id du modèle (ou « en-cours ») visé par l'échauffement suggéré. */
    seanceId: '',
    seance: null as SeanceInfo | null,
    warmup: null as Record<MobilityVersion, WarmupSuggestion> | null,
    hasActiveSession: false,
    romEntries: [] as RomTestEntry[],
    romAll: romExpanded,
    test: null as RomTest | null,
    form: { date: '', left: '', right: '', value: '', note: '' } as RomForm,
    formError: '',
    meas: { side: '', phase: '', deg: null, msg: '' } as RomMeasureState,
    programState: null as MobilityProgramState | null,
    /** Séance cherchée (lecture finie) : avant, rien n'est « introuvable ». */
    seanceLoaded: false,
    /** Échauffement calculé sur la séance du jour (historique des séances lu une fois). */
    _dayLoaded: false,
    /** Noms des modèles : historique « Échauffement · Push A ». */
    templateNames: {} as Record<string, string>,
    /** Historique complet : nombre de routines affichées (« Voir plus » en ajoute 30). */
    histLimit: 30,
    _prev: null as { key: string; idx: number } | null,
    _id: ++instances,

    // ─── Lecteur ─────────────────────────────────────────────
    steps: [] as MobilityPlayerStep[],
    pi: 0,
    started: false,
    finished: false,
    confirmEnd: false,
    infoOpen: false,
    saved: false,
    doneFlags: [] as boolean[],
    phases: [] as TimerPhase[],
    clock: null as TimerClock | null,
    runClock: null as TimerClock | null,
    elapsedMs: 0,
    durationSec: 0,
    _lastMs: 0,
    _tick: null as ReturnType<typeof setInterval> | null,
    _lock: null as SessionWakeLock | null,
    _onVisible: null as (() => void) | null,
    _pausedForEnd: false,

    async init(): Promise<void> {
      const search = window.location?.search ?? '';
      const q = new URLSearchParams(search);
      const screen = { key: screenKey(search), idx: currentHistoryIdx() };
      // init() peut être appelé deux fois (Alpine + x-init) : l'écran précédent reste le bon.
      if (lastScreen?.key !== screen.key || lastScreen.idx !== screen.idx) {
        this._prev = lastScreen;
        lastScreen = screen;
      }
      this._applyPrefs(q);
      const auto = autoStart;
      const drill = this._route(q);
      autoStart = false;
      const log = this._loadLog(drill);
      if (this.seanceId || this.view === 'list') await this._loadSeance(log);
      await log;
      if (this.view === 'player' && this.seanceId) {
        this._useWarmupRoutine();
        if (!this.routine) this.view = 'list'; // séance introuvable : la liste l'explique
        this.preparePlayer();
        if (auto) this.startPlayer();
      }
      // « Lancer » touché mais pas de lecteur à ouvrir : le son débloqué est rendu.
      if (auto && !this.started && audioOwner === -1) {
        closeAudio();
        audioOwner = null;
      }
    },

    /** Journal, tests d'amplitude, programme suivi. */
    async _loadLog(drill: MobilityDrill | null): Promise<void> {
      try {
        const deps = await getDeps();
        const [log, rom, program] = await Promise.all([
          deps.storage.get(STORAGE_KEYS.MOBILITY_LOG),
          deps.storage.get(STORAGE_KEYS.MOBILITY_ROM_TESTS),
          deps.storage.get(STORAGE_KEYS.MOBILITY_PROGRAM),
        ]);
        this.log = normalizeMobilityLog(log);
        this.romEntries = normalizeRomEntries(rom);
        this.programState = normalizeProgramState(program);
        if (this.view === 'drill' && drill?.prepIds?.length) {
          const all = await loadExercises(deps.storage);
          this.exerciseNames = Object.fromEntries(all.map((e) => [e.id, e.name]));
        }
      } catch (err) {
        console.warn('[mobilité] lecture impossible :', err);
      }
    },

    /** Préférences mémorisées, puis objectif et version donnés par la requête. */
    _applyPrefs(q: URLSearchParams): void {
      const prefs = readPrefs();
      if (isGoal(prefs.goal)) this.goal = prefs.goal;
      if (prefs.version === 'complete') this.version = 'complete';
      if (prefs.sound === false) this.sound = false;
      const goal = q.get('objectif');
      if (isGoal(goal) && goal !== this.goal) {
        this.goal = goal;
        this._savePrefs(); // lien « Ouvrir » de Récup : le filtre reste au retour
      }
      const v = q.get('version');
      if (v === 'courte' || v === 'complete') this.version = v;
    },

    /** Écran demandé par la requête ; renvoie le mouvement affiché (noms d'exercices). */
    _route(q: URLSearchParams): MobilityDrill | null {
      const routine = getMobilityRoutine(q.get('routine') ?? '');
      const drill = getMobilityDrill(q.get('exo') ?? '');
      const test = getRomTest(q.get('test') ?? '');
      this.seanceId = (q.get('seance') ?? '').slice(0, 80);
      if (this.seanceId) {
        // Échauffement d'une séance : la routine se construit une fois la séance lue.
        if (q.get('lecture') === '1') this.view = 'player';
        else if (this.goal !== 'echauffer') {
          this.goal = 'echauffer';
          this._savePrefs();
        }
      } else if (test) {
        this.test = test;
        this.view = 'test';
        this._resetForm();
      } else if (routine) {
        this.routine = routine;
        if (this.goal !== routine.goal) {
          this.goal = routine.goal;
          this._savePrefs(); // « Retour » revient sur la liste de cet objectif
        }
        this.view = q.get('lecture') === '1' ? 'player' : 'routine';
        if (this.view === 'player') this.preparePlayer();
        if (this.view === 'player' && autoStart) this.startPlayer();
      } else if (drill) {
        this.drill = drill;
        this.from = q.get('depuis') ?? '';
        this.view = 'drill';
      } else if (q.get('tous') === '1') {
        this.view = 'all';
      } else if (q.get('historique') === '1') {
        this.view = 'history';
      }
      return drill;
    },

    /**
     * Séance visée : ?seance=<modèle> (ou la séance en cours si c'est la sienne, ou
     * « en-cours »), sinon la séance en cours, sinon la séance du jour proposée à l'accueil.
     * Puis l'échauffement suggéré, courte et complète (articulations limitantes d'après
     * les derniers tests d'amplitude, lus par `log`).
     */
    async _loadSeance(log?: Promise<void>): Promise<void> {
      try {
        const deps = await getDeps();
        const { loadTemplates } = await import('../lib/training/storage');
        const [templates, active, catalog] = await Promise.all([
          loadTemplates(deps.storage),
          loadActiveSession(deps.storage),
          loadExercises(deps.storage),
          log,
        ]);
        this.templateNames = Object.fromEntries(templates.map((t) => [t.id, t.name]));
        const cur = active?.session ?? null;
        this.hasActiveSession = !!cur;
        const muscles = new Map(catalog.map((e) => [e.id, e.muscles]));
        const want = this.seanceId;
        // Séance du jour : affichée sous « Échauffer » seulement ; l'historique des séances
        // n'est lu qu'à ce moment-là (setGoal relance la lecture).
        if (!want && !cur && this.goal !== 'echauffer') {
          this.seance = null;
          this.warmup = null;
          return;
        }
        if (!want) this._dayLoaded = true;
        let info: SeanceInfo | null = null;
        if (cur && (!want || want === SEANCE_IN_PROGRESS || cur.templateId === want)) {
          info = {
            templateId: cur.templateId ?? '',
            name: cur.name,
            exercises: cur.entries.map((e) => ({
              id: e.exerciseId,
              muscles: muscles.get(e.exerciseId) ?? [],
              sets: e.target?.sets ?? (e.sets.filter((x) => x.kind !== 'warmup').length || 3),
            })),
          };
        } else {
          // Jour du programme sans modèle : `want` est le nom de sa séance.
          const tpl = want
            ? (templates.find((t) => t.id === want) ??
              (await (await import('../lib/split-sessions')).composeSession(deps.storage, want)))
            : (await (await import('../lib/today-session')).todaySession(deps.storage))?.session;
          if (tpl) {
            info = {
              templateId: tpl.id,
              name: tpl.name,
              exercises: tpl.exercises.map((e) => ({
                id: e.exerciseId,
                muscles: muscles.get(e.exerciseId) ?? [],
                sets: e.sets,
              })),
            };
          }
        }
        this.seance = info;
        if (!info) {
          this.warmup = null;
          return;
        }
        const build = (version: MobilityVersion): WarmupSuggestion => {
          const basic = suggestWarmup(info.exercises, { version });
          const limitingJoints = limitingJointsFrom(this.romEntries, basic.patterns);
          return limitingJoints.length
            ? suggestWarmup(info.exercises, { version, limitingJoints })
            : basic;
        };
        this.warmup = { courte: build('courte'), complete: build('complete') };
      } catch (err) {
        console.warn('[mobilité] séance illisible :', err);
        this.seance = null;
        this.warmup = null;
      } finally {
        this.seanceLoaded = true;
      }
    },

    /** Lecteur d'un échauffement suggéré : routine de base, étapes de la suggestion. */
    _useWarmupRoutine(): void {
      const w = this.warmup?.[this.version];
      const base = w ? getMobilityRoutine(w.routineId) : null;
      if (!w || !base) return;
      this.routine = {
        ...base,
        name: `Échauffement · ${this.seance?.name ?? base.name}`,
        steps: w.steps,
        approachHint: w.approachHint,
      };
    },

    destroy(): void {
      this._stopTicking();
      this.stopMeasure();
      if (audioOwner === this._id) {
        closeAudio();
        audioOwner = null;
      }
    },

    _savePrefs(): void {
      writePrefs({ goal: this.goal, version: this.version, sound: this.sound });
    },

    title(): string {
      if (this.view === 'routine') return this.routine?.name ?? 'Mobilité';
      if (this.view === 'drill') return this.drill?.name ?? 'Mobilité';
      if (this.view === 'all') return 'Tous les mouvements';
      if (this.view === 'test') return this.test?.name ?? 'Mobilité';
      if (this.view === 'history') return 'Historique';
      return 'Mobilité';
    },

    isList(): boolean {
      return this.view === 'list';
    },

    /** Écran parent : la routine (ou tous les mouvements) d'où vient la fiche, sinon la liste
     *  de l'objectif en cours. */
    backHref(): string {
      if (this.view === 'drill' && this.from === 'tous') return '/mobilite?tous=1';
      if (this.view === 'drill' && getMobilityRoutine(this.from))
        return `/mobilite?routine=${this.from}`;
      if (this.view === 'player' && this.seanceId)
        return `/mobilite?seance=${encodeURIComponent(this.seanceId)}`;
      return `/mobilite?objectif=${this.goal}`;
    },

    /** « Retour » : recule dans l'historique si l'écran parent est juste avant (le retour
     *  Android ne repasse pas par la fiche), sinon ouvre l'écran parent. */
    goBack(): void {
      const target = this.backHref();
      const prev = this._prev;
      if (prev?.key === screenKey(target.slice(9)) && prev.idx === currentHistoryIdx() - 1) {
        window.history.back();
        return;
      }
      navigate(target);
    },

    // ─── Liste ───────────────────────────────────────────────

    goals(): readonly MobilityGoal[] {
      return GOALS;
    },

    segLabel(g: MobilityGoal): string {
      return SEG_LABELS[g];
    },

    goalPressed(g: MobilityGoal): string {
      return this.goal === g ? 'true' : 'false';
    },

    setGoal(g: MobilityGoal): void {
      if (this.goal === g) return;
      this.goal = g;
      this._savePrefs();
      hapticLight();
      if (g === 'echauffer' && this.view === 'list' && !this.seanceId && !this._dayLoaded)
        void this._loadSeance();
      try {
        window.history.replaceState(window.history.state, '', `/mobilite?objectif=${g}`);
        if (lastScreen) lastScreen = { ...lastScreen, key: 'liste' };
      } catch {
        /* adresse inchangée : sans conséquence */
      }
    },

    goalLabel(): string {
      return MOBILITY_GOALS.find((g) => g.goal === this.goal)?.label ?? '';
    },

    goalIntro(): string {
      return MOBILITY_GOALS.find((g) => g.goal === this.goal)?.intro ?? '';
    },

    rows() {
      return mobilityRoutinesByGoal(this.goal).map((r) => {
        const gear = routineGear(r);
        const short = minutes(routineDurationSec(r, 'courte'));
        const full = minutes(routineDurationSec(r, 'complete'));
        return {
          id: r.id,
          name: r.name,
          target: r.target,
          // Image de la routine : son dernier mouvement, le plus proche de ce qu'elle prépare.
          drill: routineSteps(r, 'courte').at(-1)!.drillId,
          href: `/mobilite?routine=${r.id}`,
          // Une seule durée quand les deux versions se valent (pas d'étape optionnelle).
          meta: `${short === full ? short : `${short} ou ${full}`} · ${routineSteps(r, 'complete').length} mouvements`,
          equipment: routineEquipment(gear),
          equipmentTitle: gear.length
            ? `Matériel : ${gear.map(lowerFirst).join(', ')}`
            : 'Sans matériel',
        };
      });
    },

    _summary() {
      return mobilityLogSummary(this.log, new Date(this.nowMs));
    },

    weekLabel(): string {
      const s = this._summary();
      if (s.count === 0) return 'Aucune routine ces 7 derniers jours';
      return `7 derniers jours : ${s.count} routine${s.count > 1 ? 's' : ''} · ${s.minutes} min`;
    },

    streakLabel(): string {
      const n = this._summary().streakDays;
      if (n === 0) return 'Une routine courte suffit pour lancer ta série.';
      return n === 1 ? 'Série : 1 jour' : `Série : ${n} jours d’affilée`;
    },

    /** Nom d'une entrée du journal : « Échauffement · Push A » pour l'échauffement d'une
     *  séance dont le modèle existe encore, sinon le nom de la routine. */
    _entryName(e: MobilityLogEntry): string {
      const tpl = e.seanceTemplateId ? this.templateNames[e.seanceTemplateId] : undefined;
      if (tpl) return `Échauffement · ${tpl}`;
      return getMobilityRoutine(e.routineId)?.name ?? 'Routine retirée';
    },

    history() {
      return this._historyRows(10);
    },

    _historyRows(limit: number) {
      const now = new Date(this.nowMs);
      return this.log.slice(0, limit).map((e) => {
        const r = getMobilityRoutine(e.routineId);
        const name = this._entryName(e);
        const seance =
          e.seanceTemplateId && this.templateNames[e.seanceTemplateId]
            ? encodeURIComponent(e.seanceTemplateId)
            : '';
        return {
          id: e.id,
          name,
          // Refaire le même échauffement (recalculé pour la séance) ou la même routine,
          // dans la même version.
          href: seance
            ? `/mobilite?seance=${seance}&lecture=1&version=${e.version}`
            : r
              ? `/mobilite?routine=${r.id}&version=${e.version}`
              : null,
          removeLabel: `Retirer « ${name} » de l’historique`,
          meta: `${historyDay(e.doneAt, now)} · ${minutes(e.durationSec)} · ${e.version === 'courte' ? 'courte' : 'complète'}`,
        };
      });
    },

    hasHistory(): boolean {
      return this.log.length > 0;
    },

    // ─── Historique complet (?historique=1) ──────────────────

    /** Journal complet, du plus récent au plus ancien, par pages de 30. */
    historyAll() {
      return this._historyRows(this.histLimit);
    },

    historyHasMore(): boolean {
      return this.log.length > this.histLimit;
    },

    showMoreHistory(): void {
      this.histLimit += 30;
    },

    /** Bilan de tout le journal : total, première routine, plus longue série. */
    histTotals(): { headline: string; since: string; best: string } {
      const t = mobilityTotals(this.log);
      if (t.count === 0)
        return { headline: 'Aucune routine enregistrée pour l’instant', since: '', best: '' };
      const n = t.count;
      return {
        headline: `${n} routine${n > 1 ? 's' : ''} au total · ${totalDuration(t.minutes)}`,
        since: t.since ? `Depuis le ${shortDate(t.since)}` : '',
        best:
          t.bestStreak > 1
            ? `Plus longue série : ${t.bestStreak} jours d’affilée`
            : 'Plus longue série : 1 jour',
      };
    },

    _weeks() {
      return mobilityWeeks(this.log, new Date(this.nowMs), 12);
    },

    weeksSvg(): string {
      return weekBarsSvg(this._weeks());
    },

    /** Résumé des 12 semaines : moyenne et semaine en cours (texte du graphique). */
    weeksCaption(): string {
      const weeks = this._weeks();
      const total = weeks.reduce((acc, w) => acc + w.minutes, 0);
      const avg = Math.round(total / weeks.length);
      const cur = weeks.at(-1)?.minutes ?? 0;
      return `Moyenne : ${avg} min par semaine · cette semaine : ${cur} min`;
    },

    /** Tests d'amplitude déjà faits : premier et dernier résultat, évolution. */
    romProgress() {
      return ROM_TESTS.flatMap((t) => {
        const tr = romTrend(this.romEntries, t.id);
        if (tr.points.length === 0) return [];
        const first = tr.points[0]!;
        const last = tr.points.at(-1)!;
        const n = tr.points.length;
        const meta =
          n === 1
            ? `${shortDate(last.date)} : ${romEntryText(last, t)}`
            : `${shortDate(first.date)} : ${romEntryText(first, t)} → ${shortDate(last.date)} : ${romEntryText(last, t)}`;
        return [
          {
            id: t.id,
            name: t.name,
            href: `/mobilite?test=${t.id}`,
            meta,
            count: `${n} résultat${n > 1 ? 's' : ''}`,
            trend: tr.direction ?? '',
          },
        ];
      });
    },

    // ─── Courbe d'un test d'amplitude ────────────────────────

    /** Courbe du test ouvert (degrés ou cm, côté le plus limitant), dès deux résultats. */
    _testChart() {
      const t = this.test;
      if (!t || t.measure.kind === 'grade') return { svg: '', scrub: null };
      const pts = romTrend(this.romEntries, t.id).points.flatMap((e) => {
        const y = romValue(e, t);
        return y === null
          ? []
          : [
              {
                x: Date.parse(`${e.date}T12:00:00`),
                y,
                label: shortDate(e.date),
                value: romUnit(t, y),
              },
            ];
      });
      return lineChart(pts, (v) => romUnit(t, Math.round(v * 10) / 10));
    },

    testChartSvg(): string {
      return this._testChart().svg;
    },

    testChartScrub() {
      return this._testChart().scrub;
    },

    /** Légende de la courbe : côté retenu quand le test se fait des deux côtés. */
    testChartNote(): string {
      if (!this.test?.perSide) return '';
      return 'Courbe : ton côté le plus limité à chaque test.';
    },

    async deleteEntry(id: string): Promise<void> {
      const found = this.log.find((e) => e.id === id);
      const name = found ? this._entryName(found) : 'cette routine';
      const ask = `Retirer « ${name} » de l’historique ? Elle disparaîtra aussi de tes autres appareils.`;
      if (!window.confirm(ask)) return;
      try {
        const deps = await getDeps();
        const key = STORAGE_KEYS.MOBILITY_LOG;
        // Relu juste avant d'écrire : une entrée arrivée par la synchro depuis l'ouverture
        // de la page ne doit pas disparaître avec celle qu'on retire.
        const current = normalizeMobilityLog(await deps.storage.get(key));
        const tomb = await deps.storage.get(itemTombstoneKey(key));
        const out = deleteCollectionItems(key, current, [id], tomb, new Date().toISOString());
        await deps.storage.setMany(out.writes);
        this.log = out.items;
        hapticLight();
        notify('success', 'Routine retirée de l’historique.');
      } catch (err) {
        notifyWriteFailed('ton historique de mobilité', err);
      }
    },

    toggleSafety(): void {
      this.safetyOpen = !this.safetyOpen;
    },

    safetyExpanded(): string {
      return this.safetyOpen ? 'true' : 'false';
    },

    safety() {
      return MOBILITY_SAFETY;
    },

    safetyGroups() {
      return [
        { title: 'Demande l’avis d’un pro avant si :', items: MOBILITY_SAFETY.contraindications },
        { title: 'Arrête tout de suite si :', items: MOBILITY_SAFETY.stopSignals },
        { title: 'Toujours :', items: MOBILITY_SAFETY.rules },
      ];
    },

    // ─── Échauffement suggéré pour une séance ───────────────

    /** Carte en tête : séance demandée (?seance=), sinon séance du jour sous « Échauffer ». */
    showWarmup(): boolean {
      return !!this.warmup && (!!this.seanceId || this.goal === 'echauffer');
    },

    /** ?seance= donné mais séance introuvable (modèle supprimé, séance finie). */
    warmupMissing(): boolean {
      return !!this.seanceId && this.seanceLoaded && !this.warmup;
    },

    warmupTitle(): string {
      const w = this.warmup?.courte;
      if (!w || !this.seance) return '';
      const p = w.patterns.map((x) => MOBILITY_PATTERN_SHORT[x]).join(', ');
      return p ? `Pour ta séance ${this.seance.name} : ${p}` : `Pour ta séance ${this.seance.name}`;
    },

    warmupReasons(): string[] {
      return this.warmup?.courte.reasons ?? [];
    },

    /** Une seule version quand courte et complète se valent. */
    warmupHasFull(): boolean {
      const w = this.warmup;
      return !!w && w.complete.estimatedSec !== w.courte.estimatedSec;
    },

    warmupBtn(v: MobilityVersion): string {
      const sec = this.warmup?.[v].estimatedSec ?? 0;
      const m = `~${Math.max(1, Math.round(sec / 60))} min`;
      if (!this.warmupHasFull()) return `Lancer (${m})`;
      return v === 'courte' ? `Version courte (${m})` : `Complète (${m})`;
    },

    warmupApproach(): boolean {
      return !!this.warmup?.courte.approachHint;
    },

    _seanceParam(): string {
      return this.seanceId || this.seance?.templateId || SEANCE_IN_PROGRESS;
    },

    /** Lance le lecteur de l'échauffement suggéré (son débloqué par ce toucher). */
    launchWarmup(v: MobilityVersion): void {
      if (!this.warmup) return;
      if (this.sound) unlockAudio();
      this.version = v;
      this._savePrefs();
      autoStart = true;
      audioOwner = -1;
      navigate(
        `/mobilite?seance=${encodeURIComponent(this._seanceParam())}&lecture=1&version=${v}`,
      );
    },

    /** « Commencer la séance » : depuis l'échauffement d'une séance (pas la séance du jour). */
    canStartSeance(): boolean {
      return !!this.seanceId && !!this.seance;
    },

    /** Séance en cours : on y revient ; sinon le modèle s'ouvre comme depuis l'accueil. */
    startSeance(): void {
      const id = this.seance?.templateId;
      if (!this.hasActiveSession && id) {
        try {
          sessionStorage.setItem(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE, id);
        } catch {
          /* sessionStorage indisponible : la page Séances s'ouvre simplement */
        }
      }
      hapticLight();
      navigate('/seances');
    },

    // ─── Tests d'amplitude ──────────────────────────────────

    romRows() {
      const now = new Date(this.nowMs);
      return ROM_TESTS.map((t) => {
        const last = this.romEntries.find((e) => e.testId === t.id);
        const due = dueForRetest(this.romEntries, t.id, now);
        const work = last ? romNeedsWork(last, t) : null;
        return {
          id: t.id,
          name: t.name,
          href: `/mobilite?test=${t.id}`,
          meta: last ? `${romEntryText(last, t)} · ${shortDate(last.date)}` : 'Pas encore fait',
          done: last !== undefined,
          due: due.due,
          work: work === true,
        };
      });
    },

    /** Ce qui demande une action d'abord, puis les tests déjà mesurés, puis les autres. */
    romShown() {
      const rank = (r: { work: boolean; due: boolean; done: boolean }): number =>
        r.done ? (r.work || r.due ? 0 : 1) : 2;
      const rows = this.romRows().sort((a, b) => rank(a) - rank(b));
      return this.romAll ? rows : rows.slice(0, FIRST_ROM_TESTS);
    },

    romHidden(): number {
      return this.romAll ? 0 : ROM_TESTS.length - FIRST_ROM_TESTS;
    },

    romMoreLabel(): string {
      return `Voir les ${ROM_TESTS.length} tests`;
    },

    showAllRom(): void {
      romExpanded = this.romAll = true;
    },

    romNote(): string {
      return ROM_PROGRESS_NOTE;
    },

    _resetForm(): void {
      this.form = {
        date: localIsoDate(new Date(this.nowMs)),
        left: '',
        right: '',
        value: '',
        note: '',
      };
      this.formError = '';
      this.cancelMeasure();
    },

    /** Position à prendre et mouvement mesuré, en 3D (aucun schéma). */
    testFigure(): Shown | null {
      return this.test;
    },

    testJoint(): string {
      return this.test ? MOBILITY_JOINT_LABELS[this.test.joint] : '';
    },

    testProtocol() {
      return (this.test?.protocol ?? []).map((text, i) => ({ n: i + 1, text }));
    },

    testInterpret() {
      return (this.test?.interpret ?? []).map((i) => ({
        key: i.label,
        label: i.label,
        when: i.when,
        badge: i.verified ? `Preuve ${i.evidence}` : 'Repère indicatif',
      }));
    },

    testPerSide(): boolean {
      return !!this.test?.perSide;
    },

    /** Mesure chiffrée (cm ou degrés) plutôt qu'une note à choisir. */
    testIsNumeric(): boolean {
      return !!this.test && this.test.measure.kind !== 'grade';
    },

    /** « cm » ou « ° ». */
    testUnit(): string {
      return this.test?.measure.kind === 'deg' ? '°' : 'cm';
    },

    testStep(): string {
      return this.test?.measure.kind === 'deg' ? '1' : '0.5';
    },

    testUnitHint(): string {
      const m = this.test?.measure;
      if (!m) return '';
      if (m.kind === 'deg') {
        return 'En degrés : plus c’est grand, mieux c’est. Mesure avec le téléphone, ou saisis l’angle lu avec une appli de niveau.';
      }
      if (m.kind === 'cm') {
        return m.higherIsBetter
          ? 'En cm : plus c’est grand, mieux c’est.'
          : 'En cm : plus c’est petit, mieux c’est (négatif sous la marche).';
      }
      return 'Choisis ce qui te correspond.';
    },

    testCmMin(): number {
      const m = this.test?.measure;
      return m && m.kind !== 'grade' ? m.min : 0;
    },

    testCmMax(): number {
      const m = this.test?.measure;
      return m && m.kind !== 'grade' ? m.max : 0;
    },

    // ─── Mesure au téléphone (tests en degrés) ──────────────

    testHasSensor(): boolean {
      return this.test?.measure.kind === 'deg';
    },

    measuring(): boolean {
      return this.meas.phase === 'ref' || this.meas.phase === 'wait' || this.meas.phase === 'go';
    },

    measLive(): string {
      return this.meas.deg === null ? '–' : `${this.meas.deg}°`;
    },

    /** Consigne de l'étape en cours, ou résultat / erreur. */
    measText(): string {
      const bras = this.test?.measure.kind === 'deg' && this.test.measure.sensor === 'bras';
      const side = this.meas.side === 'left' ? 'gauche' : this.meas.side === 'right' ? 'droit' : '';
      switch (this.meas.phase) {
        case 'ref':
          return `Bras ${side} tendu le long du corps, téléphone dans la main : ne bouge plus.`;
        case 'wait':
          return 'Mets-toi en position et pose le téléphone sur le tibia…';
        case 'go':
          return bras
            ? 'Monte le bras tendu jusqu’en haut, sans cambrer, et garde 2 s.'
            : 'Téléphone contre le tibia, ne bouge plus.';
        default:
          return this.meas.msg;
      }
    },

    measureLabel(side: 'left' | 'right' | 'value'): string {
      const where = side === 'left' ? ' à gauche' : side === 'right' ? ' à droite' : '';
      return `Mesurer${where} avec le téléphone`;
    },

    /**
     * Mesure un angle avec l'accéléromètre : point de départ bras le long du corps
     * (« bras »), ou 3 s pour se placer (« tibia ») ; valeur retenue une fois stable,
     * puis copiée dans le champ du côté mesuré.
     */
    async startMeasure(side: 'left' | 'right' | 'value'): Promise<void> {
      const m = this.test?.measure;
      if (!m || m.kind !== 'deg') return;
      this.stopMeasure();
      // En premier : iOS n'affiche la demande d'accès que pendant le toucher.
      const ok = await requestMotionPermission();
      if (!ok) {
        this.meas = {
          side,
          phase: 'error',
          deg: null,
          msg: 'Accès aux capteurs de mouvement refusé : saisis l’angle à la main.',
        };
        return;
      }
      const bras = m.sensor === 'bras';
      const started = Date.now();
      const readyAt = bras ? started : started + 3000;
      let sign: 1 | -1 | null = null;
      let refSign: 1 | -1 | null = null;
      let refSince = 0;
      let samples: AngleSample[] = [];
      let lastEvent = 0;
      this.meas = { side, phase: bras ? 'ref' : 'wait', deg: null, msg: '' };
      measStop = watchGravity((g, now) => {
        lastEvent = now;
        if (bras && sign === null) {
          const s = hangingAxisSign(g);
          if (s !== refSign) {
            refSign = s;
            refSince = now;
          }
          if (s !== null && now - refSince >= 1000) {
            sign = s;
            this.meas.phase = 'go';
            hapticLight();
          }
          return;
        }
        const deg = bras ? elevationDeg(g, sign!) : tiltFromVerticalDeg(g);
        if (deg === null) return;
        this.meas.deg = Math.round(deg);
        if (now < readyAt) return;
        if (this.meas.phase === 'wait') this.meas.phase = 'go';
        samples = trimSamples([...samples, { t: now, deg }], now);
        const v = steadyAngle(samples, now, bras ? { holdMs: 2000, minDeg: 60 } : { minDeg: 5 });
        if (v !== null) this._finishMeasure(Math.min(m.max, Math.max(m.min, v)));
      });
      measTimer = setInterval(() => {
        const now = Date.now();
        if (lastEvent === 0 && now - started > 2500) {
          this._failMeasure(
            'Pas de capteur de mouvement ici : mesure avec une appli de niveau et saisis l’angle.',
          );
        } else if (now - started > 45_000) {
          this._failMeasure('Mesure trop longue : recommence en gardant le téléphone immobile.');
        }
      }, 500);
    },

    _finishMeasure(v: number): void {
      const side = this.meas.side;
      if (!side) return;
      this.stopMeasure();
      this.form[side] = String(v);
      const ref = this.test ? romReferenceText(this.test.id, v) : null;
      this.meas = { side, phase: 'done', deg: v, msg: `Mesuré : ${v}°.${ref ? ` ${ref}` : ''}` };
      hapticSuccess();
    },

    _failMeasure(msg: string): void {
      this.stopMeasure();
      this.meas = { ...this.meas, phase: 'error', msg };
    },

    /** Arrête l'écoute du capteur (la dernière consigne reste affichée). */
    stopMeasure(): void {
      measStop?.();
      measStop = null;
      if (measTimer) clearInterval(measTimer);
      measTimer = null;
    },

    cancelMeasure(): void {
      this.stopMeasure();
      this.meas = { side: '', phase: '', deg: null, msg: '' };
    },

    testGrades() {
      const m = this.test?.measure;
      return m?.kind === 'grade'
        ? m.grades.map((g) => ({ value: String(g.value), label: g.label }))
        : [];
    },

    todayIso(): string {
      return localIsoDate(new Date(this.nowMs));
    },

    retestLabel(): string {
      const t = this.test;
      if (!t) return '';
      const r = dueForRetest(this.romEntries, t.id, new Date(this.nowMs));
      const [a, b] = t.retestDays;
      if (r.days === null) return `Pas encore fait. Ensuite, refais-le tous les ${a} à ${b} jours.`;
      const ago = r.days === 0 ? 'aujourd’hui' : r.days === 1 ? 'hier' : `il y a ${r.days} jours`;
      if (r.due) return `Dernier test ${ago} : à refaire.`;
      if (r.window) return `Dernier test ${ago} : c’est le bon moment pour le refaire.`;
      return `Dernier test ${ago}. À refaire entre ${a} et ${b} jours.`;
    },

    testDue(): boolean {
      return !!this.test && dueForRetest(this.romEntries, this.test.id, new Date(this.nowMs)).due;
    },

    /** Saisies du test, de la plus récente à la plus ancienne. */
    trendRows() {
      const t = this.test;
      if (!t) return [];
      return romTrend(this.romEntries, t.id)
        .points.slice()
        .reverse()
        .map((e) => ({
          id: e.id,
          date: shortDate(e.date),
          text: romEntryText(e, t),
          note: e.note ?? '',
          removeLabel: `Retirer le test du ${shortDate(e.date)}`,
        }));
    },

    trendLabel(): string {
      const t = this.test;
      if (!t) return '';
      const tr = romTrend(this.romEntries, t.id);
      if (tr.direction === null) return '';
      if (tr.direction === 'stable') return 'Depuis ton premier test : stable.';
      const n = tr.change!;
      const unit =
        t.measure.kind === 'cm'
          ? ' cm'
          : t.measure.kind === 'deg'
            ? '°'
            : Math.abs(n) > 1
              ? ' niveaux'
              : ' niveau';
      const sign = n > 0 ? '+' : '';
      return `Depuis ton premier test : ${sign}${dec(n)}${unit} (${tr.direction}).`;
    },

    correctiveHref(): string {
      return this.test ? `/mobilite?routine=${this.test.correctiveRoutineId}` : '/mobilite';
    },

    correctiveName(): string {
      return getMobilityRoutine(this.test?.correctiveRoutineId ?? '')?.name ?? '';
    },

    async saveTest(): Promise<void> {
      const t = this.test;
      if (!t) return;
      const f = this.form;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(f.date) ? f.date : this.todayIso();
      const vals = t.perSide
        ? { left: romField(f.left, t), right: romField(f.right, t) }
        : { value: romField(f.value, t) };
      const nums = Object.values(vals).filter((v) => v !== undefined);
      if (nums.length === 0 || nums.some((v) => Number.isNaN(v))) {
        this.formError =
          t.measure.kind === 'grade'
            ? 'Choisis un résultat.'
            : `Indique une valeur entre ${t.measure.min} et ${t.measure.max}${t.measure.kind === 'deg' ? '°' : ' cm'}.`;
        return;
      }
      if (date > this.todayIso()) {
        this.formError = 'La date ne peut pas être dans le futur.';
        return;
      }
      this.formError = '';
      try {
        const deps = await getDeps();
        const key = STORAGE_KEYS.MOBILITY_ROM_TESTS;
        const iso = new Date().toISOString();
        const note = f.note.trim().slice(0, 200);
        const entry: RomTestEntry = {
          id: deps.idGen.newId(),
          testId: t.id,
          date,
          ...Object.fromEntries(Object.entries(vals).filter(([, v]) => v !== undefined)),
          ...(note ? { note } : {}),
          updatedAt: iso,
        };
        // Relu juste avant d'écrire (saisie arrivée par la synchro entre-temps).
        const current = normalizeRomEntries(await deps.storage.get(key));
        this.romEntries = appendRomEntry(current, entry);
        await deps.storage.set(key, plain(this.romEntries));
        this._resetForm();
        hapticSuccess();
        notify('success', 'Test enregistré.');
      } catch (err) {
        notifyWriteFailed('ton test d’amplitude', err);
      }
    },

    async deleteTest(id: string): Promise<void> {
      if (!window.confirm('Retirer ce test ? Il disparaîtra aussi de tes autres appareils.'))
        return;
      try {
        const deps = await getDeps();
        const key = STORAGE_KEYS.MOBILITY_ROM_TESTS;
        const current = normalizeRomEntries(await deps.storage.get(key));
        const tomb = await deps.storage.get(itemTombstoneKey(key));
        const out = deleteCollectionItems(key, current, [id], tomb, new Date().toISOString());
        await deps.storage.setMany(out.writes);
        this.romEntries = out.items;
        hapticLight();
      } catch (err) {
        notifyWriteFailed('tes tests d’amplitude', err);
      }
    },

    // ─── Programmes ─────────────────────────────────────────

    _progress() {
      return this.programState
        ? programProgress(this.programState, this.log, new Date(this.nowMs))
        : null;
    },

    hasProgram(): boolean {
      return !!this._progress();
    },

    programCard() {
      const p = this._progress();
      if (!p) return null;
      const [a, b] = p.phase.sessions;
      const target = a === b ? `${a}` : `${a} à ${b}`;
      const tests = p.program.testIds.map((id) => getRomTest(id)?.name ?? id).join(', ');
      return {
        name: p.program.name,
        week: p.finished
          ? `Programme terminé (${p.program.weeks} semaines)`
          : `Semaine ${p.week} sur ${p.program.weeks}`,
        phase: p.finished ? p.program.after : p.phase.text,
        sessions: p.finished
          ? ''
          : `Cette semaine : ${p.done} séance${p.done > 1 ? 's' : ''} sur ${target}`,
        retest: p.retestWeek || p.finished ? `Refais tes tests : ${tests}.` : '',
        routines: p.program.routineIds.flatMap((id) => {
          const r = getMobilityRoutine(id);
          return r ? [{ id, name: r.name, href: `/mobilite?routine=${id}` }] : [];
        }),
      };
    },

    /** Programmes proposés sous l'objectif affiché (aucun programme en cours). */
    programOffers() {
      if (this.hasProgram()) return [];
      return MOBILITY_PROGRAMS.filter((p) => p.goal === this.goal).map((p) => ({
        id: p.id,
        name: p.name,
        intro: p.intro,
        label: `Commencer « ${p.name} »`,
      }));
    },

    async _writeProgram(value: MobilityProgramState): Promise<void> {
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEYS.MOBILITY_PROGRAM, value);
        this.programState = normalizeProgramState(value);
      } catch (err) {
        notifyWriteFailed('ton programme de mobilité', err);
      }
    },

    async startProgram(id: string): Promise<void> {
      if (!getMobilityProgram(id)) return;
      const iso = new Date().toISOString();
      await this._writeProgram({ programId: id, startedAt: this.todayIso(), updatedAt: iso });
      hapticSuccess();
    },

    /** Arrêt : objet vide (dernière écriture gagne, aussi sur les autres appareils). */
    async stopProgram(): Promise<void> {
      if (!window.confirm('Arrêter le programme ? Tes routines faites restent dans l’historique.'))
        return;
      await this._writeProgram({
        programId: '',
        startedAt: '',
        updatedAt: new Date().toISOString(),
      });
      hapticLight();
    },

    // ─── Minutes d'étirement par muscle ─────────────────────

    /** Sous Amplitude et Souplesse : minutes étirées par muscle sur 7 jours. */
    showStretch(): boolean {
      return this.goal === 'souplesse' || this.goal === 'amplitude';
    },

    stretchRows() {
      return weeklyStretchMinutes(this.log, [], new Date(this.nowMs))
        .slice(0, 6)
        .map((m) => ({
          key: m.region,
          name: MOBILITY_REGION_LABELS[m.region],
          minutes: `${dec(m.minutes)} min`,
          state: m.beyond ? 'au-delà de 10' : m.reached ? 'repère atteint' : '',
        }));
    },

    stretchEmpty(): boolean {
      return this.stretchRows().length === 0;
    },

    stretchHint(): string {
      const beyond = weeklyStretchMinutes(this.log, [], new Date(this.nowMs)).some((m) => m.beyond);
      return beyond
        ? STRETCH_PLATEAU_NOTE
        : `Repère : ${STRETCH_WEEKLY_MIN} à ${STRETCH_WEEKLY_PLATEAU} min par muscle et par semaine.`;
    },

    // ─── Fiche routine ───────────────────────────────────────

    versionPressed(v: MobilityVersion): string {
      return this.version === v ? 'true' : 'false';
    },

    setVersion(v: MobilityVersion): void {
      if (this.version === v) return;
      this.version = v;
      this._savePrefs();
      hapticLight();
    },

    routineIntro(): string {
      return this.routine?.intro ?? '';
    },

    routineTarget(): string {
      return this.routine?.target ?? '';
    },

    /** Faux quand courte et complète se valent : le choix est masqué. */
    hasVersions(): boolean {
      const r = this.routine;
      return !!r && routineDurationSec(r, 'courte') !== routineDurationSec(r, 'complete');
    },

    durationLabel(): string {
      return this.routine
        ? `Environ ${minutes(routineDurationSec(this.routine, this.version))}`
        : '';
    },

    stepRows() {
      const r = this.routine;
      if (!r) return [];
      return routineSteps(r, this.version).flatMap((s, i) => {
        const d = getMobilityDrill(s.drillId);
        if (!d) return [];
        const alt = s.altDrillId ? getMobilityDrill(s.altDrillId) : null;
        return [
          {
            key: `${i}-${d.id}`,
            n: i + 1,
            drill: d.id,
            name: d.name,
            href: `/mobilite?exo=${d.id}&depuis=${r.id}`,
            dose: formatMobilityDose(stepDose(d, s, this.version)),
            optional: !!s.optional && this.version === 'complete',
            note: [s.note, alt ? `Variante : ${alt.name}` : ''].filter(Boolean).join(' · '),
            evidence: d.evidence,
            evidenceTitle: `Preuve ${d.evidence} : ${MOBILITY_EVIDENCE_LABELS[d.evidence]}`,
          },
        ];
      });
    },

    /** Légende des lettres A, B, C de la liste des étapes (pas de title au toucher). */
    evidenceLegend(): string {
      const l = MOBILITY_EVIDENCE_LABELS;
      return `Lettre = niveau de preuve. A : ${lowerFirst(l.A)}. B : ${lowerFirst(l.B)}. C : ${lowerFirst(l.C)}.`;
    },

    afterSession(): boolean {
      return !!this.routine?.afterSessionOnly;
    },

    afterSessionHint() {
      return MOBILITY_AFTER_SESSION_HINT;
    },

    approach(): boolean {
      return !!this.routine?.approachHint;
    },

    approachHint() {
      return MOBILITY_APPROACH_HINT;
    },

    frequency(): string {
      return this.routine?.frequency ?? '';
    },

    reminder(): string {
      return this.routine?.reminder ?? '';
    },

    /** Relecture professionnelle de l'élément affiché (jamais « validé » sans relecture). */
    reviewLine(): string {
      if (this.view === 'drill')
        return this.drill ? mobilityReviewLine('mouvement', this.drill.id) : '';
      if (this.view === 'test') return this.test ? mobilityReviewLine('test', this.test.id) : '';
      return this.routine ? mobilityReviewLine('routine', this.routine.id) : '';
    },

    safetyReviewLine(): string {
      return mobilityReviewLine('general', 'securite');
    },

    hasSources(): boolean {
      return this.view === 'routine' || this.view === 'drill' || this.view === 'test';
    },

    /** Sources de la routine ou du mouvement affiché. */
    sources() {
      const keys =
        this.view === 'drill'
          ? this.drill?.sources
          : this.view === 'test'
            ? this.test?.sources
            : this.routine?.sources;
      return (keys ?? []).flatMap((k) => {
        const row = sourceRow(k);
        return row ? [row] : [];
      });
    },

    toggleWhy(): void {
      this.whyOpen = !this.whyOpen;
    },

    whyExpanded(): string {
      return this.whyOpen ? 'true' : 'false';
    },

    launchHref(): string {
      return this.routine
        ? `/mobilite?routine=${this.routine.id}&lecture=1&version=${this.version}`
        : '/mobilite';
    },

    /** « Lancer » : son débloqué par ce toucher (iOS), le lecteur démarre sans 2e toucher. */
    launch(): void {
      if (!this.routine) return;
      if (this.sound) unlockAudio();
      autoStart = true;
      audioOwner = -1; // passé au lecteur : la fiche ne ferme pas le contexte en partant
      navigate(this.launchHref());
    },

    // ─── Fiche mouvement ─────────────────────────────────────

    /** Geste montré en 3D, ou en schéma si la 3D est impossible (components/figure-box.ts). */
    drillFigure(): Shown | null {
      const d = this.drill;
      return d && { id: d.id, name: d.name, drawing: d.illustration };
    },

    drillAlias(): string {
      return this.drill?.alias ? `aussi appelé : ${this.drill.alias}` : '';
    },

    drillCategory(): string {
      return this.drill ? MOBILITY_CATEGORY_LABELS[this.drill.category] : '';
    },

    drillZones(): string {
      const d = this.drill;
      if (!d) return '';
      return d.regions.map((r) => MOBILITY_REGION_LABELS[r]).join(', ');
    },

    drillJoints(): string {
      return (this.drill?.joints ?? []).map((j) => MOBILITY_JOINT_LABELS[j]).join(', ');
    },

    /** Ouverte depuis une routine : la dose de cette routine (« 2 × 1 min par côté dans
     *  « Souplesse du bas du corps » (seul : 2 × 30 s par côté) »). Sinon dose de base, et
     *  celles des routines quand elles diffèrent (« 3 min (dans les routines : 2 min, 5 min) »). */
    drillDose(): string {
      const d = this.drill;
      if (!d) return '';
      const base = formatMobilityDose(d.dose);
      const from = getMobilityRoutine(this.from);
      const step = from?.steps.find((s) => s.drillId === d.id);
      if (from && step) {
        const v = step.optional ? 'complete' : this.version;
        const here = formatMobilityDose(stepDose(d, step, v));
        return here === base ? base : `${here} dans « ${from.name} » (seul : ${base})`;
      }
      const other = new Set<string>();
      for (const r of MOBILITY_ROUTINES) {
        for (const s of r.steps) {
          if (s.drillId !== d.id) continue;
          if (!s.optional) other.add(formatMobilityDose(stepDose(d, s, 'courte')));
          other.add(formatMobilityDose(stepDose(d, s, 'complete')));
        }
      }
      other.delete(base);
      return other.size ? `${base} (dans les routines : ${[...other].join(', ')})` : base;
    },

    drillWarning(): string {
      return this.drill ? (staticWarning(this.drill.dose, this.drill.category) ?? '') : '';
    },

    /** Consignes, erreurs fréquentes, signaux d'arrêt (et précaution) du mouvement. */
    drillLists() {
      const d = this.drill;
      if (!d) return [];
      const stop = [...(d.stop ?? []), ...(d.caution ? [d.caution] : [])];
      return [
        { title: 'Consignes', items: d.cues },
        { title: 'Erreurs fréquentes', items: d.mistakes },
        ...(stop.length ? [{ title: 'Arrête ou prends garde', items: stop }] : []),
      ];
    },

    drillMeta(): string {
      const d = this.drill;
      if (!d) return '';
      const gear = gearList(d.equipment.map((e) => MOBILITY_EQUIPMENT_LABELS[e]));
      return `${MOBILITY_LEVEL_LABELS[d.level]} · ${gear}`;
    },

    drillPrepares(): string {
      const d = this.drill;
      if (!d) return '';
      const patterns = d.prepares.map((p) => MOBILITY_PATTERN_LABELS[p].toLowerCase());
      const names = (d.prepIds ?? []).flatMap((id) => {
        const n = this.exerciseNames[id];
        return n ? [n] : [];
      });
      const text = patterns.join(', ');
      return names.length ? `${text} (${names.join(', ')})` : text;
    },

    drillEvidence(): string {
      const d = this.drill;
      return d ? `Preuve ${d.evidence} : ${MOBILITY_EVIDENCE_LABELS[d.evidence]}` : '';
    },

    // ─── Tous les mouvements ─────────────────────────────────

    allGroups() {
      const cats = Object.keys(MOBILITY_CATEGORY_LABELS) as MobilityDrill['category'][];
      return cats.map((c) => ({
        key: c,
        label: MOBILITY_CATEGORY_LABELS[c],
        drills: MOBILITY_DRILLS.filter((d) => d.category === c).map((d) => ({
          id: d.id,
          name: d.name,
          alias: d.alias ?? '',
          href: `/mobilite?exo=${d.id}&depuis=tous`,
          dose: formatMobilityDose(d.dose),
        })),
      }));
    },

    drillCount(): number {
      return MOBILITY_DRILLS.length;
    },

    // ─── Lecteur guidé ───────────────────────────────────────

    preparePlayer(): void {
      // init() appelé deux fois (Alpine + x-init) : un lecteur lancé n'est pas remis à zéro.
      if (!this.routine || this.started) return;
      this.steps = buildPlayerSteps(this.routine, this.version);
      this.doneFlags = this.steps.map(() => false);
      this.pi = 0;
    },

    playerTitle(): string {
      return this.routine?.name ?? '';
    },

    /** Nombre de mouvements distincts (une étape = une série d'un côté). */
    _moveCount(): number {
      return new Set(this.steps.map((s) => s.stepIndex)).size;
    },

    playerIntro(): string {
      if (!this.routine) return '';
      const n = this._moveCount();
      return `${n} mouvement${n > 1 ? 's' : ''} · ${this.steps.length} étapes · ${this.durationLabel().toLowerCase()}`;
    },

    startPlayer(): void {
      if (!this.routine || this.steps.length === 0 || this.started) return;
      if (this.sound) unlockAudio();
      audioOwner = this._id;
      const now = Date.now();
      this.started = true;
      this.finished = false;
      this.runClock = startTimerClock(now);
      this._goTo(0, now);
      this._startTicking();
      this._focus('pauseBtn'); // le bouton « Commencer » disparaît : le focus suit
    },

    /** Agit sur un élément x-ref une fois affiché : x-show ne montre qu'à l'image suivante. */
    _shown(ref: string, act: (el: HTMLElement) => void): void {
      const self = this as unknown as {
        $nextTick?: (cb: () => void) => void;
        $refs?: Record<string, HTMLElement | undefined>;
      };
      self.$nextTick?.(() =>
        requestAnimationFrame(() => {
          const el = self.$refs?.[ref];
          if (el) act(el);
        }),
      );
    },

    /** Focus sur un élément x-ref après le rendu (lecteur d'écran, clavier). */
    _focus(ref: string): void {
      this._shown(ref, (el) => {
        el.focus();
        // Ouverture par « Lancer » : le routeur rend ensuite le focus au conteneur de page
        // (après rendu, en tâche de fond) ; on le reprend s'il est sorti du lecteur.
        setTimeout(() => {
          if (!el.parentElement?.contains(document.activeElement)) el.focus();
        }, 400);
      });
    },

    step(): MobilityPlayerStep | null {
      return this.steps[this.pi] ?? null;
    },

    _goTo(i: number, now = Date.now()): void {
      const s = this.steps[i];
      if (!s) return;
      this.pi = i;
      this.infoOpen = false;
      this.phases = [{ kind: 'prep', sec: s.transitionSec, round: 0, rounds: 0 }];
      if (s.sec !== null) this.phases.push({ kind: 'work', sec: s.sec, round: 1, rounds: 1 });
      const wasPaused = this.paused();
      this.clock = startTimerClock(now);
      if (wasPaused) this.clock = pauseTimerClock(this.clock, now);
      this.elapsedMs = 0;
      this._lastMs = 0;
      hapticLight();
      // Petit écran : le nom et la figure du mouvement suivant d'abord.
      this._shown('stepBody', (el) => el.scrollTo(0, 0));
    },

    _startTicking(): void {
      startTicking(this);
    },

    _stopTicking(): void {
      stopTicking(this);
    },

    tick(): void {
      if (!this.clock || this.finished) return;
      const el = timerElapsedMs(this.clock, Date.now());
      const cue = timerCueToPlay(this.phases, this._lastMs, el);
      this._lastMs = el;
      this.elapsedMs = el;
      // Bip discret aux 3 dernières secondes ; vibration légère au départ du mouvement.
      if (cue?.kind === 'count') playCue(cue, this.sound);
      else if (cue?.kind === 'work') hapticLight();
      const snap = timerSnapshot(this.phases, el);
      if (snap.done && this.step()?.sec !== null) this.markDone();
    },

    _snap() {
      return timerSnapshot(this.phases, this.elapsedMs);
    },

    inTransition(): boolean {
      return this._snap().phase?.kind === 'prep';
    },

    /** Étape à répétitions, transition passée : on attend « Fait ». */
    awaitingReps(): boolean {
      return this.step()?.reps !== null && !this.inTransition();
    },

    isTimed(): boolean {
      return this.step()?.sec !== null && !this.inTransition();
    },

    toneClass(): string {
      return this.inTransition() ? 'k-stage-prep' : 'k-stage-rest';
    },

    stageLabel(): string {
      const s = this.step();
      if (!s) return '';
      if (!this.inTransition()) return s.reps !== null ? 'À toi' : 'C’est parti';
      return s.side === 'D' && s.set === this.steps[this.pi - 1]?.set
        ? 'Change de côté'
        : 'Prépare-toi';
    },

    /** Annonce polie (lecteur d'écran) : phase, mouvement, série et côté. */
    announce(): string {
      if (!this.started || this.finished) return '';
      if (this.paused()) return 'En pause';
      const set = this.setLabel();
      return `${this.stageLabel()} : ${this.stepName()}${set ? `, ${set.toLowerCase()}` : ''}`;
    },

    stepName(): string {
      return this.step()?.name ?? '';
    },

    /**
     * Le mannequin fait l'étape avec toi : en pause avec la routine, l'autre côté au bon moment, et
     * un étirement chronométré se garde (le contracté-relâché, lui, refait son cycle).
     */
    stepFigure(): Shown | null {
      const s = this.step();
      const d = this.stepDrill();
      if (!s || !d || this.finished) return null;
      return {
        ...{ id: d.id, name: d.name, drawing: d.illustration },
        mirror: s.side === 'D',
        paused: !this.started || this.paused(),
        held: this.started && this.isTimed() && d.category !== 'pnf',
      };
    },

    /** Schéma figé en pause ; retourné au passage au côté droit. */
    stepSvgClass(): string {
      const mirror = this.step()?.side === 'D';
      if (this.paused()) return mirror ? 'k-ill-paused k-mirror' : 'k-ill-paused';
      return mirror ? 'k-mirror' : '';
    },

    setLabel(): string {
      const s = this.step();
      if (!s) return '';
      const side = s.side === 'G' ? 'côté gauche' : s.side === 'D' ? 'côté droit' : '';
      if (s.sets === 1) return side ? `Côté ${side.slice(5)}` : '';
      return side ? `Série ${s.set}/${s.sets} · ${side}` : `Série ${s.set}/${s.sets}`;
    },

    cue(): string {
      return this.step()?.cue ?? '';
    },

    stepNote(): string {
      return this.step()?.note ?? '';
    },

    /** « Mouvement 2/5 » : comme la fiche (les côtés et séries d'un mouvement comptent un). */
    progressLabel(): string {
      const cur = this.step()?.stepIndex;
      const k = new Set(this.steps.slice(0, this.pi + 1).map((s) => s.stepIndex)).size;
      return cur === undefined ? '' : `Mouvement ${k}/${this._moveCount()}`;
    },

    clockText(): string {
      return formatTimerClock(this._snap().phaseRemainingMs);
    },

    repsText(): string {
      return `× ${this.step()?.reps ?? 0}`;
    },

    /** Anneau : part restante de la phase (style CSP « --p: N »). */
    ringStyle(): string {
      const p = Math.round((1 - this._snap().phaseProgress) * 1000) / 10;
      return `--p: ${Math.max(0, Math.min(100, p))}`;
    },

    nextLabel(): string {
      if (this.paused()) return 'En pause';
      const n = this.steps[this.pi + 1];
      if (!n) return 'Dernière étape';
      if (n.stepIndex !== this.step()?.stepIndex) return `Ensuite : ${n.name}`;
      return n.set === this.step()?.set ? 'Ensuite : l’autre côté' : `Ensuite : série ${n.set}`;
    },

    paused(): boolean {
      return !!this.clock && this.clock.pausedAtMs !== null;
    },

    pauseLabel(): string {
      return this.paused() ? 'Reprendre' : 'Pause';
    },

    togglePause(): void {
      if (!this.clock || !this.runClock) return;
      const now = Date.now();
      const pause = !this.paused();
      this.clock = pause ? pauseTimerClock(this.clock, now) : resumeTimerClock(this.clock, now);
      this.runClock = pause
        ? pauseTimerClock(this.runClock, now)
        : resumeTimerClock(this.runClock, now);
      this._lastMs = timerElapsedMs(this.clock, now);
      // L'affichage suit l'instant de la pause : sans cela, il garde la valeur du dernier tic
      // (jusqu'à 200 ms plus tôt) et le tic suivant le faisait encore bouger d'une seconde.
      this.elapsedMs = this._lastMs;
      hapticLight();
    },

    /** « Fait » (répétitions) ou fin du décompte : étape faite, on enchaîne. */
    markDone(): void {
      if (!this.started || this.finished) return;
      this.doneFlags[this.pi] = true;
      if (this.pi + 1 < this.steps.length) this._goTo(this.pi + 1);
      else void this.finish();
    },

    /**
     * « Démarrer » pendant la transition : on passe directement au travail.
     * « Suivant » ensuite : étape comptée comme faite si le travail est bien entamé
     * (répétitions commencées, ou au moins la moitié du temps), puis on enchaîne.
     */
    next(): void {
      if (!this.started || this.finished) return;
      if (this.inTransition()) {
        this._skipTransition();
        return;
      }
      if (this._workCounts()) this.doneFlags[this.pi] = true;
      if (this.pi + 1 < this.steps.length) this._goTo(this.pi + 1);
      else void this.finish();
    },

    nextBtnLabel(): string {
      return this.inTransition() ? 'Démarrer' : 'Suivant';
    },

    _skipTransition(): void {
      const s = this.step();
      if (!s || !this.clock) return;
      const now = Date.now();
      const ms = s.transitionSec * 1000;
      this.clock = { startMs: now - ms, pausedAtMs: this.clock.pausedAtMs === null ? null : now };
      this._lastMs = ms;
      this.elapsedMs = ms;
      hapticLight();
    },

    _workCounts(): boolean {
      const s = this.step();
      if (!s || !this.clock) return false;
      if (s.sec === null) return true;
      const snap = timerSnapshot(this.phases, timerElapsedMs(this.clock, Date.now()));
      return snap.done || snap.phaseRemainingMs <= s.sec * 500;
    },

    prev(): void {
      if (this.pi > 0) this._goTo(this.pi - 1);
    },

    canPrev(): boolean {
      return this.pi > 0;
    },

    toggleSound(): void {
      this.sound = !this.sound;
      if (this.sound) unlockAudio();
      this._savePrefs();
    },

    soundLabel(): string {
      return this.sound ? 'Son' : 'Muet';
    },

    soundPressed(): string {
      return this.sound ? 'true' : 'false';
    },

    toggleInfo(): void {
      this.infoOpen = !this.infoOpen;
      // Ouverte sous le lien, elle dépasse souvent de l'écran : on l'y amène.
      if (this.infoOpen) this._shown('stepInfo', (el) => el.scrollIntoView({ block: 'nearest' }));
    },

    infoExpanded(): string {
      return this.infoOpen ? 'true' : 'false';
    },

    stepDrill(): MobilityDrill | null {
      return getMobilityDrill(this.step()?.drillId ?? '');
    },

    stepCues(): string[] {
      return this.stepDrill()?.cues ?? [];
    },

    stepMistakes(): string[] {
      return this.stepDrill()?.mistakes ?? [];
    },

    /** « Terminer » : le temps s'arrête pendant la question (reprise si on continue). */
    askEnd(): void {
      if (this.confirmEnd) return;
      this._pausedForEnd = !this.paused();
      if (this._pausedForEnd) this.togglePause();
      this.confirmEnd = true;
    },

    cancelEnd(): void {
      this.confirmEnd = false;
      if (this._pausedForEnd && this.paused()) this.togglePause();
      this._pausedForEnd = false;
    },

    stepsDone(): number {
      return this.doneFlags.filter(Boolean).length;
    },

    async finish(): Promise<void> {
      if (this.finished || !this.routine) return;
      const now = Date.now();
      // Temps réel hors pause, borné : l'arrière-plan ne gonfle pas le journal.
      const elapsed = this.runClock ? timerElapsedMs(this.runClock, now) / 1000 : 0;
      this.durationSec = mobilitySessionSec(this.steps, this.pi, elapsed);
      this._stopTicking();
      closeAudio();
      audioOwner = null;
      this.finished = true;
      this._focus('doneBtn');
      this.confirmEnd = false;
      this.clock = null;
      hapticSuccess();
      const done = this.stepsDone();
      if (!shouldLogMobility(done, this.steps.length)) return;
      const iso = new Date(now).toISOString();
      try {
        const deps = await getDeps();
        const entry: MobilityLogEntry = {
          id: deps.idGen.newId(),
          routineId: this.routine.id,
          version: this.version,
          doneAt: iso,
          durationSec: this.durationSec,
          stepsDone: done,
          stepsTotal: this.steps.length,
          ...(this.seanceId && this.seance?.templateId
            ? { seanceTemplateId: this.seance.templateId }
            : {}),
          updatedAt: iso,
        };
        const current = normalizeMobilityLog(await deps.storage.get(STORAGE_KEYS.MOBILITY_LOG));
        this.log = appendMobilityLog(current, entry);
        await deps.storage.set(STORAGE_KEYS.MOBILITY_LOG, plain(this.log));
        this.saved = true;
        // « Mobilité 10 minutes » (Récup) cochée dès 8 min de routines dans la journée.
        if (mobilityDaySec(this.log, new Date(now)) >= RECUP_TASK_MIN * 60)
          await completeRecupTask();
      } catch (err) {
        notifyWriteFailed('ta routine de mobilité', err);
      }
    },

    /** Fin du lecteur : la liste remplace le lecteur dans l'historique (le retour arrière
     *  ramène à la fiche de la routine, pas à l'écran « Commencer »). */
    leave(): void {
      navigate(`/mobilite?objectif=${this.goal}`, true);
    },

    /** Rappel des séries d'approche en fin d'échauffement, s'il a bien été fait. */
    approachAfter(): boolean {
      return this.approach() && shouldLogMobility(this.stepsDone(), this.steps.length);
    },

    doneTitle(): string {
      const m = minutes(this.durationSec);
      return shouldLogMobility(this.stepsDone(), this.steps.length)
        ? `Bravo, ${m}`
        : `Routine arrêtée · ${m}`;
    },

    doneText(): string {
      const n = this.stepsDone();
      const of = `${n} étape${n > 1 ? 's' : ''} sur ${this.steps.length}`;
      if (this.saved) return `${of}. Routine enregistrée.`;
      return shouldLogMobility(n, this.steps.length)
        ? of
        : `${of} : moins de la moitié, routine non enregistrée.`;
    },
  };
}
