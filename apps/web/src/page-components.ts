/**
 * Composants Alpine des pages, chargés à la demande avec leur gabarit HTML.
 *
 * Avant, main.ts importait toutes les pages (Séances, Profil, Mensurations…) :
 * leur JS faisait partie du démarrage même pour n'afficher que l'accueil. Ici,
 * le routeur charge le module d'une page EN MÊME TEMPS que son gabarit, puis
 * l'enregistre (Alpine.data) avant d'injecter le HTML : aucun aller-retour de
 * plus, et le démarrage ne contient plus que le shell (index.html).
 *
 * Ajouter une page : une entrée ici (clé = valeur de ROUTES dans router.ts),
 * jamais d'import statique de la page dans main.ts.
 */

import { ric } from './lib/performance';

/** Fabrique de composant Alpine (même forme que le 2e argument d'Alpine.data). */
type ComponentFactory = (...args: never[]) => unknown;
type ComponentMap = Record<string, ComponentFactory>;

/** Glossaire en popover (ⓘ), utilisé par les pages qui l'affichent. */
const helpTip = (): Promise<ComponentMap> =>
  import('./components/help-tip').then((m) => ({ helpTip: m.helpTip }));

/** « Importer depuis Strong ou Hevy » (Progression et Records, encore vides). */
const importShortcut = (): Promise<ComponentMap> =>
  import('./components/import-shortcut').then((m) => ({ importShortcut: m.importShortcut }));

/** Masse grasse estimée (Mensurations, Poids). */
const bodyFatCard = (): Promise<ComponentMap> =>
  import('./components/body-fat').then((m) => ({ bodyFatCard: m.bodyFatCard }));

/** Choix d'un exercice et sa fiche (Séances, éditeur de modèles). */
const exercisePicker = (): Promise<ComponentMap> =>
  Promise.all([import('./components/exercise-picker'), import('./components/exercise-guide')]).then(
    ([p, g]) => ({ exercisePicker: p.exercisePicker, exerciseGuide: g.exerciseGuide }),
  );

export const PAGE_COMPONENTS: Record<string, () => Promise<ComponentMap>> = {
  './pages/dashboard.html': () =>
    import('./pages/dashboard.page').then((m) => ({ dashboard: m.dashboard })),
  './pages/onboarding.html': () =>
    import('./pages/onboarding.page').then((m) => ({ onboarding: m.onboarding })),
  './pages/seances.html': () =>
    Promise.all([import('./pages/seances.page'), helpTip(), exercisePicker()]).then(
      ([m, h, p]) => ({ seances: withReady(m.seances), ...h, ...p }),
    ),
  './pages/nutrition.html': () =>
    import('./pages/nutrition.page').then((m) => ({ nutrition: withReady(m.nutrition) })),
  './pages/nutrition-history.html': () =>
    import('./pages/nutrition-history.page').then((m) => ({
      nutritionHistory: m.nutritionHistory,
    })),
  './pages/program.html': () =>
    import('./pages/program.page').then((m) => ({ program: withReady(m.program) })),
  './pages/profile.html': () =>
    Promise.all([
      import('./pages/profile.page'),
      import('./components/native-extras'),
      import('./components/goal-card'),
      import('./components/feedback-card'),
    ]).then(([m, n, g, f]) => ({
      profile: withReady(m.profile),
      friendsSharing: m.friendsSharing,
      avatarSheet: m.avatarSheet,
      goalCard: withReady(g.goalCard),
      feedbackCard: f.feedbackCard,
      appShortcuts: n.appShortcuts,
      appIconPicker: n.appIconPicker,
    })),
  './pages/auth-callback.html': () =>
    import('./pages/auth-callback.page').then((m) => ({ authCallback: m.authCallback })),
  './pages/bodyweight.html': () =>
    Promise.all([import('./pages/bodyweight.page'), bodyFatCard()]).then(([m, b]) => ({
      bodyweight: withReady(m.bodyweight),
      ...b,
    })),
  './pages/progression.html': () =>
    Promise.all([import('./pages/progression.page'), importShortcut()]).then(([m, i]) => ({
      progression: m.progression,
      ...i,
    })),
  './pages/mensurations.html': () =>
    Promise.all([
      import('./pages/mensurations.page'),
      bodyFatCard(),
      import('./components/figure-box'),
    ]).then(([m, b, f]) => ({
      mensurations: withReady(m.mensurations),
      ...b,
      figureBox: f.figureBox,
    })),
  './pages/records.html': () =>
    Promise.all([import('./pages/records.page'), helpTip(), importShortcut()]).then(
      ([m, h, i]) => ({ records: m.records, ...h, ...i }),
    ),
  './pages/plates.html': () => import('./pages/plates.page').then((m) => ({ plates: m.plates })),
  './pages/achievements.html': () =>
    import('./pages/achievements.page').then((m) => ({ achievements: withReady(m.achievements) })),
  './pages/photos.html': () =>
    import('./pages/photos.page').then((m) => ({ photosPage: withReady(m.photosPage) })),
  './pages/programs.html': () =>
    import('./pages/programs.page').then((m) => ({ programsPage: m.programsPage })),
  './pages/explorer.html': () =>
    import('./pages/explorer.page').then((m) => ({ explorerPage: m.explorerPage })),
  './pages/glossaire.html': () =>
    import('./pages/glossaire.page').then((m) => ({ glossairePage: m.glossairePage })),
  './pages/tools.html': () =>
    import('./pages/tools.page').then((m) => ({ toolsPage: m.toolsPage })),
  './pages/bilan.html': () => import('./pages/bilan.page').then((m) => ({ bilan: m.bilan })),
  './pages/timers.html': () =>
    import('./pages/timers.page').then((m) => ({ timersPage: m.timersPage })),
  './pages/vitalite.html': () =>
    import('./components/wellness').then((m) => ({
      formHistory: m.formHistory,
      healthVitalsHost: m.healthVitalsHost,
      coachHost: m.coachHost,
    })),
  './pages/mobility.html': () =>
    Promise.all([import('./pages/mobility.page'), import('./components/figure-box')]).then(
      ([m, f]) => ({ mobilityPage: withReady(m.mobilityPage), figureBox: f.figureBox }),
    ),
  './pages/friends.html': () =>
    import('./pages/friends.page').then((m) => ({ friendsPage: m.friendsPage })),
  './pages/friend.html': () =>
    import('./pages/friend.page').then((m) => ({ friendPage: m.friendPage })),
  './pages/template-editor.html': () =>
    Promise.all([import('./pages/template-editor.page'), exercisePicker()]).then(([m, p]) => ({
      templateEditor: m.templateEditor,
      ...p,
    })),
};

/** Au-delà, la page se montre avec ce qu'elle a : une lecture bloquée ne la laisse pas vide. */
const READ_LIMIT_MS = 2000;

/**
 * Donne `ready` à un composant : faux tant que son `init()` lit les données, puis vrai, même
 * après un échec. Les gabarits l'attendent pour montrer leur contenu (classe `k-wait`) : sur un
 * téléphone lent, on lisait un instant « Aucune séance enregistrée » ou « Configurer mon profil »
 * alors que tout était là. Seulement pour qui l'attend : ailleurs, `ready` peut dire autre chose
 * (« ce bloc est chargé », healthVitalsHost), et le bloc s'afficherait sans lui.
 *
 * Alpine n'affiche un bloc `x-show` qu'à l'image suivante : la page l'attend. Sinon elle prenait
 * déjà les appuis sans la séance du jour, qui arrivait entre l'appui et le relâchement et
 * poussait le bouton visé : « Séance libre » touché, aucune séance ouverte.
 *
 * Puis `calm` : page montrée et au calme, les listes fermées ou loin en bas peuvent se dessiner.
 */
export function withReady(factory: ComponentFactory): ComponentFactory {
  return (...args) => {
    const data = factory(...args) as { ready?: boolean; calm?: boolean; init?: () => unknown };
    const { init } = data;
    if (init) {
      data.ready = data.calm = false;
      data.init = async function () {
        const show = (): void => {
          this.ready = true;
          ric(() => (this.calm = true), { timeout: 300 });
        };
        setTimeout(show, READ_LIMIT_MS);
        try {
          await init.call(this);
        } finally {
          if (document.visibilityState === 'visible') requestAnimationFrame(show);
          else show();
        }
      };
    }
    return data;
  };
}

type Register = (name: string, factory: ComponentFactory) => void;

const loaded = new Map<string, Promise<void>>();

/**
 * Charge et enregistre (une seule fois) les composants d'un gabarit de page.
 * Sans entrée (connexion, pages légales) : rien à charger. En cas
 * d'échec (hors-ligne, chunk disparu), l'essai suivant recommence.
 */
export function loadPageComponents(
  file: string,
  register: Register,
  loaders: Record<string, () => Promise<ComponentMap>> = PAGE_COMPONENTS,
): Promise<void> {
  const load = loaders[file];
  if (!load) return Promise.resolve();
  let pending = loaded.get(file);
  if (!pending) {
    pending = load().then((components) => {
      for (const [name, factory] of Object.entries(components)) register(name, factory);
    });
    pending.catch(() => loaded.delete(file));
    loaded.set(file, pending);
  }
  return pending;
}

/** Tests uniquement. */
export function _resetPageComponentsForTesting(): void {
  loaded.clear();
}
