/**
 * Récapitulatif animé (page « Bilan », « Voir en histoire ») : le bilan d'une année ou d'un
 * mois raconté page par page. Ici, le contenu seulement : quelles pages, dans quel ordre,
 * avec quels mots. Une page sans donnée réelle n'existe pas : rien n'est inventé, rien
 * n'est reproché (jamais de semaine vide ni de baisse mise en avant).
 *
 * Pur, déterministe, aucune I/O.
 */
import {
  formatRecapHours,
  recapMonthName,
  recapOf,
  recapTonnageParts,
  type RecapSummary,
} from './recap.domain.js';

export type StoryTone = 'coral' | 'teal' | 'violet' | 'amber';

export interface StorySlide {
  key: string;
  tone: StoryTone;
  emoji: string;
  kicker: string;
  /** Grand chiffre (animé) et son unité. */
  big: string;
  unit: string;
  /** Grand texte, quand la page n'a pas de chiffre. */
  title: string;
  text: string;
  /** Liste courte (3 lignes au plus). */
  rows: Array<{ key: string; label: string; value: string }>;
  /** Barres (séances par mois), hauteur en %. */
  bars: Array<{ key: string; label: string; pct: number; top: boolean }>;
  /** Résumé gravé sur le disque de la page (« 52 séances ») ; vide : page sans disque. */
  plate: string;
  /** Silhouette des muscles travaillés. */
  muscles: boolean;
  /** Dernière page : partager, revoir. */
  end: boolean;
}

const fmt = (n: number, digits = 0): string =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: digits }).replace(/[\u202f\u00a0]/g, ' ');
const s = (n: number): string => (n > 1 ? 's' : '');
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

const EMPTY = {
  big: '',
  unit: '',
  title: '',
  text: '',
  rows: [],
  bars: [],
  plate: '',
  muscles: false,
  end: false,
};
type Part = Partial<StorySlide> & Pick<StorySlide, 'key' | 'tone' | 'emoji' | 'kicker'>;

/** « Lève-tôt », « Oiseau du soir »… d'après l'heure habituelle de début. */
export function hourProfile(hour: number): { emoji: string; title: string } {
  if (hour < 4 || hour >= 21) return { emoji: '🦉', title: 'Oiseau de nuit' };
  if (hour < 9) return { emoji: '🌅', title: 'Lève-tôt' };
  if (hour < 12) return { emoji: '☀️', title: 'Du matin' };
  if (hour < 14) return { emoji: '🥪', title: 'Pause de midi' };
  if (hour < 17) return { emoji: '🌤️', title: 'De l’après-midi' };
  return { emoji: '🌆', title: 'Après la journée' };
}

function months(r: RecapSummary): Part | null {
  const max = Math.max(0, ...r.months);
  if (r.months.filter((n) => n > 0).length < 2) return null;
  const best = r.months.indexOf(max);
  const name = recapMonthName({ kind: 'month', key: `2000-${String(best + 1).padStart(2, '0')}` });
  return {
    key: 'mois',
    plate: cap(name),
    tone: 'teal',
    emoji: '🔥',
    kicker: 'Ton mois le plus fort',
    title: cap(name),
    text: `${max} séance${s(max)} en un mois.`,
    bars: r.months.map((n, i) => ({
      key: String(i),
      label: 'JFMAMJJASOND'[i]!,
      pct: Math.round((n / max) * 100),
      top: i === best,
    })),
  };
}

function habits(r: RecapSummary): Part | null {
  if (r.usualHour === null || r.sessions < 3) return null;
  const p = hourProfile(r.usualHour);
  const day = r.weekday && r.weekday.count >= 2 ? `, surtout le ${r.weekday.label}` : '';
  return {
    key: 'habitudes',
    plate: p.title,
    tone: 'violet',
    emoji: p.emoji,
    kicker: 'Ton profil',
    title: p.title,
    text: `Tu commences le plus souvent vers ${r.usualHour} h${day}.`,
  };
}

function progress(r: RecapSummary, nameOf: (id: string) => string): Part | null {
  const k = r.keyLift;
  if (!k || !(k.gainKg > 0) || k.points.length < 3) return null;
  return {
    key: 'progres',
    plate: `+${fmt(k.gainKg, 1)} kg`,
    tone: 'teal',
    emoji: '📈',
    kicker: 'Ta progression',
    big: `+${fmt(k.gainKg, 1)}`,
    unit: 'kg',
    text: `de force estimée sur ${nameOf(k.exerciseId)}, en ${k.points.length} séances.`,
  };
}

function records(r: RecapSummary, nameOf: (id: string) => string): Part | null {
  const n = r.records.length;
  if (!n) return null;
  return {
    key: 'records',
    plate: `${fmt(n)} record${s(n)}`,
    tone: 'amber',
    emoji: '🏆',
    kicker: `Record${s(n)} battu${s(n)}`,
    big: fmt(n),
    unit: `record${s(n)}`,
    text: n > 3 ? 'Les plus beaux :' : '',
    rows: r.records.slice(0, 3).map((x) => ({
      key: x.exerciseId,
      label: nameOf(x.exerciseId),
      value: `${fmt(x.weightKg, 1)} kg × ${x.reps}`,
    })),
  };
}

/** Pages de l'histoire, dans l'ordre ; vide sans séance. */
export function recapStory(r: RecapSummary, nameOf: (exerciseId: string) => string): StorySlide[] {
  if (r.empty) return [];
  const year = r.period.kind === 'year';
  const t = recapTonnageParts(r.tonnageKg);
  const top = r.muscles.top;
  const list: Array<Part | null> = [
    {
      key: 'intro',
      tone: 'coral',
      emoji: '✨',
      kicker: year ? 'Ton année en mouvement' : 'Ton mois en mouvement',
      title: r.label,
      text: r.ongoing
        ? 'La barre est vide. Chaque disque raconte ce que tu as fait jusqu’ici.'
        : 'La barre est vide. Chaque disque raconte ce que tu as fait.',
    },
    {
      key: 'seances',
      plate: `${fmt(r.sessions)} séance${s(r.sessions)}`,
      tone: 'violet',
      emoji: '💪',
      kicker: 'Tu as fait',
      big: fmt(r.sessions),
      unit: `séance${s(r.sessions)}`,
      text:
        r.minutes >= 60
          ? `${formatRecapHours(r.minutes)} d’effort et ${fmt(r.reps)} répétitions.`
          : `${fmt(r.reps)} répétitions.`,
    },
    year ? months(r) : null,
    r.tonnageKg > 0
      ? {
          key: 'tonnage',
          plate: `${t.value} ${t.unit}`,
          tone: 'coral',
          emoji: r.tonnageCompare?.emoji ?? '🏋️',
          kicker: 'Tu as soulevé',
          big: t.value,
          unit: t.unit,
          text: r.tonnageCompare ? `${cap(r.tonnageCompare.text)}.` : 'Série après série.',
        }
      : null,
    r.heaviest
      ? {
          key: 'charge',
          plate: `${fmt(r.heaviest.weightKg, 1)} kg max`,
          tone: 'amber',
          emoji: '🏋️',
          kicker: 'Ta charge la plus lourde',
          big: fmt(r.heaviest.weightKg, 1),
          unit: 'kg',
          text: `${nameOf(r.heaviest.exerciseId)}, ${r.heaviest.reps} rep${s(r.heaviest.reps)}.`,
        }
      : null,
    r.favoriteSession
      ? {
          key: 'seance',
          plate: `${r.favoriteSession.name} × ${r.favoriteSession.count}`,
          tone: 'teal',
          emoji: '❤️',
          kicker: 'Ta séance préférée',
          title: r.favoriteSession.name,
          text: `Faite ${r.favoriteSession.count} fois.`,
        }
      : null,
    r.topExercises.length
      ? {
          key: 'exercices',
          plate: nameOf(r.topExercises[0]!.exerciseId),
          tone: 'violet',
          emoji: '⭐',
          kicker: 'Ton exercice favori',
          title: nameOf(r.topExercises[0]!.exerciseId),
          text: r.topExercises.length > 1 ? 'Ton podium :' : '',
          rows:
            r.topExercises.length > 1
              ? r.topExercises.map((x, i) => ({
                  key: x.exerciseId,
                  label: `${i + 1}. ${nameOf(x.exerciseId)}`,
                  value: `${x.sessions} séance${s(x.sessions)}`,
                }))
              : [],
        }
      : null,
    top
      ? {
          key: 'muscle',
          plate: top.label,
          tone: 'coral',
          emoji: '🎯',
          kicker: 'Ton muscle le plus travaillé',
          title: top.label,
          text: `Environ ${fmt(top.sets)} série${s(top.sets)}, les exercices où il aide comptés à moitié.`,
          muscles: true,
        }
      : null,
    progress(r, nameOf),
    records(r, nameOf),
    habits(r),
    {
      key: 'fin',
      tone: 'coral',
      emoji: '🎉',
      kicker: r.ongoing ? 'Et ce n’est pas fini' : 'Bravo',
      title: year ? `Cap sur ${Number(r.period.key) + 1}` : `Voilà ton mois ${recapOf(r.period)}`,
      text: `Ton ${year ? 'année' : 'mois'}, à bout de bras.`,
      end: true,
    },
  ];
  return list.flatMap((x) => (x ? [{ ...EMPTY, ...x }] : []));
}
