/**
 * L'app parle français (10.22) : l'anglais des salles n'y revient pas par un nouveau texte.
 *
 * Restent en l'état, parce qu'on les dit ainsi en salle : les noms de mouvements (face pull, leg
 * curl, squat…), les sigles expliqués au glossaire (RPE, RIR, 1RM, AMRAP, EMOM, HIIT) et les noms
 * propres (5/3/1, Starting Strength, Health Connect…).
 */
import { describe, expect, it } from 'vitest';
import { EXERCISE_NAMES_FR } from '../../apps/web/src/lib/training/exercise-names-fr.js';
import { appTexts, type AppText } from '../helpers/app-texts';

/** Ce qu'on ne veut plus lire → ce que l'app dit. */
const INSTEAD: readonly (readonly [string, string])[] = [
  ['push', 'poussée'],
  ['pull', 'tirage'],
  ['legs?', 'jambes'],
  ['upper', 'haut du corps'],
  ['lower', 'bas du corps'],
  ['full[ -]?body', 'tout le corps'],
  ['splits?', 'découpage'],
  ['sets?', 'série'],
  ['check-?ins?', 'forme du jour'],
  ['finishers?', 'fin de séance'],
  ['deload', 'semaine allégée'],
  ['PRs?', 'record'],
  ['bench', 'développé couché'],
  ['deadlift', 'soulevé de terre'],
  ['(?<!au )top', 'meilleur, plus gros'],
  ['workouts?', 'séance'],
  ['warm-?ups?', 'échauffement'],
  ['streaks?', 'jours d’affilée'],
  ['logs?', 'journal'],
  ['login', 'connexion'],
  ['dashboard', 'accueil'],
  ['settings', 'réglages'],
  ['feedbacks?', 'retour, avis'],
  ['goals?', 'objectif'],
  ['rest', 'repos'],
  ['track(?:er|ing)', 'suivi'],
  ['training', 'entraînement'],
  ['recovery', 'récupération'],
  ['weekly', 'par semaine'],
  ['daily', 'par jour'],
];
/** Mot entier : ni « prêt », ni « sommets », ni « check-in-mood ». */
const whole = (word: string) => new RegExp(`(?<![\\p{L}\\d_-])(?:${word})(?![\\p{L}\\d_-])`, 'iu');
const RULES = INSTEAD.map(([word, say]) => [whole(word), say] as const);

/** Mouvements appelés ainsi dans les salles françaises. */
const MOVEMENTS = /\b(?:(?:rack|face) pull|push press|leg (?:press|curls?|extensions?))\b/gi;
/** Noms d'origine du catalogue : gardés sur les téléphones, jamais montrés (exercise-names-fr). */
const TRANSLATED = new Set(Object.values(EXERCISE_NAMES_FR).map(([english]) => english));

/** Ce qui n'est pas montré à l'écran. */
const HIDDEN_FILES = [
  'apps/web/src/lib/autotest.ts', // apps d'essai seulement
  'apps/web/src/lib/training/import.ts', // colonnes des fichiers Strong et Hevy
  'apps/web/src/lib/training/import-names.ts', // noms d'exercices de ces apps
  'packages/core/src/domain/food-picture.domain.ts', // mots cherchés dans le nom d'un aliment
  'packages/core/src/sync/domain-merge.ts', // justification de chaque règle de fusion
];
const HIDDEN_PROPS = new Set([
  'keywords', // recherche : « full body » doit mener aux programmes
  'stretch', // familles d'exercices : « bench incline decline »
  'COACH_FORBIDDEN', // mots que le coach n'écrit jamais
  'SAME_NAMES', // anciens noms de séances, reconnus
  'SAME_TYPE',
  'alias', // mobilité : autre nom du mouvement, sous le nom français
]);

/** Le glossaire cite l'anglais pour l'expliquer (« Bench (développé couché) ») ; une nouveauté
 *  peut citer un ancien nom. */
const QUOTED = /« [^»]* »|\S+ \([^)]*\)/g;
const quotes = ({ file }: AppText) => /\/(?:glossary|release-notes)\.domain\.ts$/.test(file);

function englishIn(texts: readonly AppText[]): string[] {
  return texts.flatMap((t) => {
    if (HIDDEN_FILES.includes(t.file) || HIDDEN_PROPS.has(t.prop) || TRANSLATED.has(t.text))
      return [];
    if (t.text === 'Kinetic — Performance OS') return []; // slogan
    let text = t.text.replace(MOVEMENTS, '');
    if (quotes(t)) text = text.replace(QUOTED, '');
    return RULES.filter(([word]) => word.test(text)).map(
      ([, say]) => `${t.file}:${t.line} « ${t.text.slice(0, 90)} » → ${say}`,
    );
  });
}

describe('textes de l’app en français', () => {
  const texts = appTexts();

  it('tout est relu : pages, code, contenus, Android, iPhone', () => {
    expect(texts.length).toBeGreaterThan(9000);
    const read = new Set(texts.map((t) => t.file));
    for (const file of [
      'apps/web/index.html',
      'apps/web/src/pages/dashboard.html',
      'apps/web/src/pages/seances/history.html',
      'apps/web/src/components/week-plan.ts',
      'packages/core/src/domain/training-calendar.domain.ts',
      'apps/web/android/app/src/main/res/values/strings.xml',
      'apps/web/ios/App/App/Info.plist',
      'apps/web/public/exercise-cues.fr.json',
      'supabase/functions/_shared/anthropic.ts',
    ])
      expect(read, file).toContain(file);
  });

  it('aucun mot anglais qui a son mot français', () => {
    expect(englishIn(texts)).toEqual([]);
  });

  it('le contrôle voit un libellé d’un seul mot, et laisse passer le français', () => {
    const at = (text: string, over: Partial<AppText> = {}): AppText => ({
      file: 'apps/web/src/pages/x.html',
      line: 1,
      text,
      prop: 'texte',
      ...over,
    });
    for (const text of ['Push', 'Pull B', '3 sets', 'Check-in du matin', '+1 PR', 'Top sets'])
      expect(englishIn([at(text)]), text).not.toEqual([]);
    for (const text of ['Prêt', 'Face pull', 'Leg curl assis', 'Au top', 'Repos', 'Pré-séance'])
      expect(englishIn([at(text)]), text).toEqual([]);
    const glossary = { file: 'packages/core/src/domain/glossary.domain.ts' };
    expect(englishIn([at('Record (PR)', glossary)])).toEqual([]);
    expect(englishIn([at('Deload', glossary)])).not.toEqual([]);
  });
});
