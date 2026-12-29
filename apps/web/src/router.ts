/**
 * SPA Router - History API + pages bundled by Vite.
 * FIX #2: Route /auth-callback alignée avec callbackUrl() dans auth.ts
 * FIX #3: Hash URL préservé avant navigation pour les magic links
 */
import Alpine from 'alpinejs';
import { STORAGE_KEYS } from '@kinetic/core';
import { getDeps } from './deps';
import { writeDevice } from './lib/device-store';
import { afterFirstRender, ric } from './lib/performance';
import { destroyPageComponents } from './lib/page-teardown';
import { hasFailedChunk, reloadOnce } from './lib/chunk-recovery';
import {
  interactionClock,
  pageFilling,
  revealOpened,
  trackUserInteraction,
  userActedSince,
} from './lib/scroll-guard';
import { finishCountUps } from './lib/count-up';
import { closeTopOverlay, overlayIsOpen } from './lib/overlay-back';
import { loadPageComponents } from './page-components';
import {
  type NavDirection,
  navDirection,
  currentHistoryIdx,
  setHistoryIdx,
  readHistoryIdx,
  takeForcedDirection,
  prefersReducedMotion,
  rememberPath,
  backGoesToPrevious,
  pathAt,
  ROOT_TABS,
  rememberScroll,
  restoreNavMemory,
  forgetScroll,
  scrollAt,
  snapshotsEnabled,
  storeSnapshot,
  PAGE_SWAP_EVENT,
  PAGE_SETTLED_EVENT,
} from './lib/nav-motion';

/**
 * Templates HTML chargés à la demande : au build, chacun devient un fichier
 * statique (static/assets/<page>-<hash>.txt, hors budget JS) téléchargé au
 * premier affichage ; le JS de la page (page-components.ts) arrive en parallèle.
 * `prefetchPages()` précharge ensuite gabarits et composants en tâche de fond pour
 * que le service worker les mette en cache → toutes les pages restent
 * disponibles hors-ligne.
 */
type PageLoader = () => Promise<string | (() => Promise<string>)>;
/**
 * Au build, chaque module de gabarit ne contient qu'une URL : importés d'emblée
 * (eager) plutôt qu'en ~22 petits chunks, ~3 KiB gzip de JS en moins au total.
 * En dev, ce sont les chaînes HTML complètes : chargées à la demande.
 */
const PAGE_LOADERS: Record<string, PageLoader> = import.meta.env.DEV
  ? (import.meta.glob('./pages/*.html', { query: '?raw', import: 'default' }) as Record<
      string,
      PageLoader
    >)
  : Object.fromEntries(
      Object.entries(
        import.meta.glob('./pages/*.html', {
          query: '?raw',
          import: 'default',
          eager: true,
        }) as Record<string, string | (() => Promise<string>)>,
      ).map(([file, template]) => [file, () => Promise.resolve(template)]),
    );

type RouteKey =
  | '/'
  | '/onboarding'
  | '/seances'
  | '/vitalite'
  | '/mobilite'
  | '/nutrition'
  | '/nutrition-historique'
  | '/program'
  | '/login'
  | '/profile'
  | '/auth-callback' // ← FIX #2 : était '/auth/callback' — aligné avec callbackUrl()
  | '/bodyweight'
  | '/progression'
  | '/mensurations'
  | '/records'
  | '/plates'
  | '/achievements'
  | '/photos'
  | '/programs'
  | '/glossaire'
  | '/explorer'
  | '/outils'
  | '/bilan'
  | '/minuteurs'
  | '/modele'
  | '/exercices'
  | '/amis'
  | '/ami'
  | '/legal/cgu'
  | '/legal/confidentialite';

const ROUTES: Record<RouteKey, string> = {
  '/': './pages/dashboard.html',
  '/onboarding': './pages/onboarding.html',
  '/seances': './pages/seances.html',
  '/vitalite': './pages/vitalite.html',
  '/mobilite': './pages/mobility.html',
  '/nutrition': './pages/nutrition.html',
  '/nutrition-historique': './pages/nutrition-history.html',
  '/program': './pages/program.html',
  '/login': './pages/login.html',
  '/profile': './pages/profile.html',
  '/auth-callback': './pages/auth-callback.html', // ← FIX #2
  '/bodyweight': './pages/bodyweight.html',
  '/progression': './pages/progression.html',
  '/mensurations': './pages/mensurations.html',
  '/records': './pages/records.html',
  '/plates': './pages/plates.html',
  '/achievements': './pages/achievements.html',
  '/photos': './pages/photos.html',
  '/programs': './pages/programs.html',
  '/glossaire': './pages/glossaire.html',
  '/explorer': './pages/explorer.html',
  '/outils': './pages/tools.html',
  '/bilan': './pages/bilan.html',
  '/minuteurs': './pages/timers.html',
  '/modele': './pages/template-editor.html',
  '/exercices': './pages/template-editor.html',
  '/amis': './pages/friends.html',
  '/ami': './pages/friend.html',
  '/legal/cgu': './pages/legal-cgu.html',
  '/legal/confidentialite': './pages/legal-confidentialite.html',
};

const ONBOARDING_EXEMPT: readonly RouteKey[] = [
  '/onboarding',
  '/login',
  '/auth-callback',
  '/legal/cgu',
  '/legal/confidentialite',
];

const outlet = (): HTMLElement => {
  const el = document.getElementById('app-outlet');
  if (!el) throw new Error('[router] #app-outlet not found');
  return el;
};

const NOT_FOUND_HTML = `
  <div class="min-h-screen flex items-center justify-center p-8 text-center">
    <div>
      <p class="text-5xl mb-3">404</p>
      <p class="text-gray-300 font-medium mb-1">Page introuvable</p>
      <a href="/" class="text-kinetic-purple underline text-sm">Retour à l’accueil</a>
    </div>
  </div>`;

const LOAD_ERROR_HTML = `
  <div class="min-h-screen flex items-center justify-center p-8 text-center">
    <div>
      <p class="text-gray-300 font-medium mb-2">Impossible de charger cette page.</p>
      <p class="text-gray-500 text-sm mb-4">Vérifie ta connexion puis réessaie.</p>
      <a href="/" class="text-kinetic-purple underline text-sm">Retour à l’accueil</a>
    </div>
  </div>`;

/** Enregistre un composant de page chargé à la demande (page-components.ts). */
function registerComponent(name: string, factory: (...args: never[]) => unknown): void {
  Alpine.data(name, factory as never);
}

/**
 * Gabarit d'une page : chaîne en dev ; au build, fonction qui le télécharge
 * (fichier statique, cf. compactPageHtml dans vite.config.ts).
 */
async function readTemplate(template: string | (() => Promise<string>)): Promise<string> {
  return typeof template === 'function' ? template() : template;
}

async function resolveHtml(path: string): Promise<string> {
  const file = ROUTES[path as RouteKey];
  const load = file ? PAGE_LOADERS[file] : undefined;
  if (!file || !load) return NOT_FOUND_HTML;
  try {
    // Gabarit et composants Alpine de la page en parallèle : aucun aller-retour de plus.
    const [html] = await Promise.all([
      load().then(readTemplate),
      loadPageComponents(file, registerComponent),
    ]);
    return html;
  } catch (err) {
    console.error('[router] page template load failed:', path, err);
    // Rechargement en cours : l'écran précédent reste affiché, sans message d'erreur.
    if (reloadOnce()) return new Promise<string>(() => {});
    return LOAD_ERROR_HTML;
  }
}

/**
 * Page d'arrivée : gabarit et composants demandés dès le chargement du script,
 * en parallèle du démarrage d'Alpine et de la lecture du profil. Le rendu qui
 * suit les retrouve prêts (mêmes promesses).
 */
export function preloadRoute(path: string): void {
  let route = (path || '/').split('?')[0] as RouteKey;
  // Premier lancement : le rendu redirigera vers l'accueil de bienvenue. Précharger
  // la page demandée (souvent le tableau de bord et ses modules) ne ferait que
  // retarder l'écran réellement affiché.
  if (!ONBOARDING_EXEMPT.includes(route) && !onboardedHint()) route = '/onboarding';
  const file = ROUTES[route];
  const load = file ? PAGE_LOADERS[file] : undefined;
  if (!file || !load) return;
  void load()
    .then(readTemplate)
    .catch(() => undefined);
  void loadPageComponents(file, registerComponent).catch(() => undefined);
}

let prefetched = false;

async function prefetchInTurn(files: string[]): Promise<void> {
  for (const file of files) {
    const template = PAGE_LOADERS[file]?.().then(readTemplate);
    await Promise.allSettled([template, loadPageComponents(file, registerComponent)]);
    await new Promise<void>((next) => ric(() => next(), { timeout: 100 }));
  }
}

/** Précharge tous les templates pendant un temps mort (cache SW → offline complet). */
export function prefetchPages(): void {
  if (prefetched) return;
  prefetched = true;
  // Onglets d'abord, puis une page à la fois : tout demander d'un coup occupait le téléphone,
  // et Safari échoue parfois à démarrer des modules importés en même temps.
  const tabs = ROOT_TABS.map((tab) => ROUTES[tab as RouteKey]);
  const files = new Set([...tabs, ...Object.keys(PAGE_LOADERS)]);
  ric(() => void prefetchInTurn([...files]), { timeout: 10_000 });
}

/** Incrémenté à chaque navigation : un rendu lent ne peut pas écraser un rendu plus récent. */
let renderSeq = 0;

let _onboardingKnown: boolean | null = null;

/**
 * Indice synchrone « profil déjà créé sur cet appareil » (localStorage). Il ne sert
 * qu'à choisir la page à précharger au démarrage : la redirection vers l'accueil de
 * bienvenue reste décidée par la lecture du profil (hasCompletedOnboarding). Un indice
 * périmé coûte au pire un préchargement inutile, jamais un mauvais écran.
 */
export function onboardedHint(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.ONBOARDED_HINT) === '1';
  } catch {
    return true; // stockage indisponible : comportement d'avant (page demandée)
  }
}

function rememberOnboarded(done: boolean): void {
  writeDevice(STORAGE_KEYS.ONBOARDED_HINT, done ? '1' : null);
}

/**
 * « Plus tard » : entrer sans profil. Pour cette ouverture seulement (rien n'est retenu) :
 * l'accueil de bienvenue revient au prochain lancement tant qu'il n'y a pas de profil.
 */
export function skipOnboarding(): void {
  _onboardingKnown = true;
  navigate('/', true);
}

async function hasCompletedOnboarding(): Promise<boolean> {
  // E2E test override: allow tests to skip the IDB onboarding check without
  // having to write USER_PROFILE to IDB (which causes a persistent IDB
  // connection hang on mobile-safari/WebKit CI when set from a test context).
  // Set via page.addInitScript() before app code runs.
  // Compilé uniquement dans les builds E2E (VITE_E2E=true) : absent du bundle de production.
  if (
    import.meta.env.VITE_E2E === 'true' &&
    typeof window !== 'undefined' &&
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding === true
  ) {
    _onboardingKnown = true;
    rememberOnboarded(true);
    return true;
  }
  if (_onboardingKnown !== null) return _onboardingKnown;
  try {
    const deps = await getDeps();
    const profile = await deps.storage.get(STORAGE_KEYS.USER_PROFILE);
    _onboardingKnown = Boolean(profile);
    rememberOnboarded(_onboardingKnown);
    return _onboardingKnown;
  } catch {
    _onboardingKnown = true;
    return true;
  }
}

/** Chemin de la page affichée (sens des transitions). */
let renderedPath: string | null = null;
/** Jeton de la View Transition en cours (on ne nettoie que la sienne). */
let navToken = 0;

/**
 * View Transitions disponibles (WKWebView iOS 18+, WebView Chrome 111+) et souhaitées :
 * jamais sous mouvement réduit ni pendant un parcours automatique (`data-autotest`,
 * pris en compte par `prefersReducedMotion`).
 */
function canViewTransition(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof (document as Document & { startViewTransition?: unknown }).startViewTransition ===
      'function' &&
    !prefersReducedMotion()
  );
}

/**
 * Rouvre la page à la hauteur où on l'avait laissée. Ses cartes arrivent parfois après
 * l'affichage : on y revient à chaque image tant que la page grandit, et on s'arrête au
 * premier geste de la personne ou si une autre navigation a pris la main.
 */
function holdScroll(top: number, seq: number, since: number, filling = pageFilling()): void {
  if (seq !== renderSeq) return;
  if (userActedSince(since)) {
    forgetScroll(currentHistoryIdx());
    return;
  }
  if (Math.abs(window.scrollY - top) > 1) window.scrollTo(0, top);
  // Page encore trop courte (liste affichée par morceaux, téléphone lent) : on l'attend.
  const inPlace = Math.abs(window.scrollY - top) <= 1;
  if (filling(document.documentElement.scrollHeight, inPlace)) {
    requestAnimationFrame(() => holdScroll(top, seq, since, filling));
  } else forgetScroll(currentHistoryIdx()); // retrouvée : un rechargement n'y ramène plus
}

/**
 * Premier écran du document. Hauteur encore en mémoire pour cette entrée : l'app s'est
 * rechargée pendant un retour, avant de l'avoir retrouvée (fichier raté, onglet déchargé).
 */
function renderInitial(): void {
  void render(window.location.pathname || '/', 'none', scrollAt(currentHistoryIdx()));
}

async function render(
  path: string,
  direction: NavDirection = 'none',
  scrollTop = 0,
): Promise<void> {
  const seq = ++renderSeq;
  // FIX #3 : Préserver le hash AVANT toute navigation — Supabase en a besoin
  // pour les magic links et OAuth (tokens dans le fragment #access_token=...)
  const hash = window.location.hash;
  const normalizedPath = (path || '/').split('?')[0]!;

  // Si le path est /auth-callback, on laisse toujours passer sans
  // vérification onboarding — le hash contient les tokens OAuth
  if (!ONBOARDING_EXEMPT.includes(normalizedPath as RouteKey)) {
    try {
      const ok = await hasCompletedOnboarding();
      if (!ok && normalizedPath !== '/onboarding') {
        navigate('/onboarding', true);
        return;
      }
    } catch {
      // Ne pas bloquer en cas d'erreur
    }
  }

  const host = outlet();
  host.setAttribute('aria-busy', 'true');

  const html = await resolveHtml(normalizedPath);
  if (seq !== renderSeq) return; // une navigation plus récente a pris la main

  // Un fichier a échoué sur l'écran quitté : l'app repart à neuf sur la page demandée.
  const leavesScreen = renderedPath !== null && renderedPath !== normalizedPath;
  if (leavesScreen && hasFailedChunk() && reloadOnce()) return;

  // Geste « retour » : la copie figée de la page fait la transition (native-gestures.ts).
  const useViewTransition =
    !['none', 'swipe'].includes(direction) && renderedPath !== null && canViewTransition();
  const leavingPath = renderedPath;
  renderedPath = normalizedPath;

  // Instant de l'affichage : un geste fait APRÈS lui annule le retour en haut différé.
  let swappedAt = interactionClock();
  const swap = (): void => {
    // Rendu plus récent arrivé pendant la capture de la View Transition : on le laisse faire.
    if (seq !== renderSeq) return;
    swappedAt = interactionClock();

    // Geste « retour » (iOS) : copie figée de la page quittée, montrée derrière
    // la page pendant le glissement (native-gestures.ts). Puis les calques
    // temporaires des gestes / feuilles sont retirés avant le nouveau rendu.
    if (leavingPath && snapshotsEnabled() && leavingPath !== normalizedPath) {
      finishCountUps(); // pas un chiffre pris en route vers sa valeur
      storeSnapshot(leavingPath, host.cloneNode(true) as HTMLElement);
    }
    // Nouvelle page en haut dès l'affichage (et non au moment calme suivant, où un geste déjà
    // fait serait annulé). AVANT de la poser : si elle est plus courte que la place quittée,
    // Safari 15 et 16 gardaient l'écart, et tout défilement demandé ensuite (« Retour » compris)
    // arrivait trop haut.
    if (leavingPath !== null) window.scrollTo(0, 0);
    // Composants de la page quittée détruits une seule fois (après la copie figée).
    destroyPageComponents(host, Alpine);
    window.dispatchEvent(new CustomEvent(PAGE_SWAP_EVENT));
    host.innerHTML = html;
    // Reste éventuel du geste « retour » (native-gestures.ts) : la page sortante
    // était décalée sous le doigt ; la nouvelle doit repartir sans transformation.
    host.style.removeProperty('transform');
    host.style.removeProperty('transition');
    host.classList.remove('k-route-in', 'k-swiping-back', 'k-ptr-settling');
    if (!useViewTransition && leavingPath !== null) {
      // Entrée de page en cascade (styles.css → #app-outlet.k-route-in). On remet la
      // classe en forçant un reflow pour rejouer l'animation à chaque page.
      // Pas au premier écran : il remplace le squelette de chargement, et la cascade
      // (jusqu'à ~0,6 s d'opacité nulle) ne ferait que retarder l'affichage utile.
      void host.offsetWidth;
      host.classList.add('k-route-in');
    }

    // FIX #3 : Restaurer le hash après injection du HTML pour que Supabase Auth JS
    // puisse le lire lors de l'init du composant auth-callback
    if (hash && normalizedPath === '/auth-callback') {
      // Ne pas utiliser history.replaceState ici — ça effacerait le hash dont
      // Supabase a besoin. On laisse le hash intact dans la barre d'adresse.
      // Alpine init se fait avec le hash toujours présent dans window.location.hash
    }

    try {
      Alpine.initTree(host);
    } catch (e) {
      console.warn('[router] Alpine.initTree failed:', e);
    }
    if (scrollTop > 0) holdScroll(scrollTop, seq, swappedAt);
  };

  if (useViewTransition) {
    // Transition façon iOS (nav-motion.ts + styles/native-feel.css). Le sens est posé
    // sur <html data-k-nav> le temps de l'animation ; seule la dernière l'efface.
    const root = document.documentElement;
    const token = ++navToken;
    root.dataset.kNav = direction;
    try {
      const vt = (
        document as Document & {
          startViewTransition(cb: () => void): {
            updateCallbackDone: Promise<void>;
            ready: Promise<void>;
            finished: Promise<void>;
          };
        }
      ).startViewTransition(swap);
      // Transition sautée (onglet masqué, taille de fenêtre changée…) : `ready` est
      // rejetée ; ce n'est pas une erreur, le rendu a bien eu lieu.
      vt.ready.catch(() => undefined);
      void vt.finished
        .catch(() => undefined)
        .then(() => {
          if (token === navToken) delete root.dataset.kNav;
        });
      await vt.updateCallbackDone.catch(() => undefined);
    } catch {
      delete root.dataset.kNav;
      swap();
    }
  } else {
    swap();
  }
  if (seq !== renderSeq) return;

  requestAnimationFrame(() => {
    host.setAttribute('aria-busy', 'false');
    // Notify body x-data so nav active indicator stays in sync (H3)
    window.dispatchEvent(
      new CustomEvent(STORAGE_KEYS.EVENT_ROUTE_CHANGED, { detail: { path: normalizedPath } }),
    );
    // Defer non-critical post-render work (scroll, focus, title) to idle time
    // so the paint of the new page isn't blocked.
    if (normalizedPath !== '/auth-callback') {
      ric(
        () => {
          // Déjà touchée (bouton tapé dès l'arrivée) : ne pas annuler son défilement.
          if (scrollTop === 0 && !userActedSince(swappedAt)) {
            window.scrollTo({ top: 0, behavior: 'auto' });
          }
          // Champ déjà touché dans la nouvelle page (ou feuille ouverte) : il garde le focus.
          // Le lui prendre fermait le clavier du téléphone et perdait la frappe.
          const active = document.activeElement;
          if (!host.contains(active) && !active?.closest('[role="dialog"]')) {
            try {
              host.focus({ preventScroll: true });
            } catch {
              // preventScroll not supported — silent fallback
            }
          }
          const pageTitle = host
            .querySelector<HTMLElement>('[data-page-title]')
            ?.textContent?.trim();
          if (pageTitle) document.title = `${pageTitle} — Kinetic`;
          window.dispatchEvent(new CustomEvent(PAGE_SETTLED_EVENT));
        },
        { timeout: 300 },
      );
    }
  });
}

/**
 * Vrai si le routeur a déjà rendu une page dans #app-outlet. Le squelette
 * initial d'index.html occupe l'outlet mais n'a pas d'élément [x-data] :
 * seules les pages rendues par le routeur en ont.
 */
function hasRenderedPage(): boolean {
  return !!document.getElementById('app-outlet')?.querySelector('[x-data]');
}

export function navigate(path: string, replace = false): void {
  const target = path.startsWith('/') ? path : `/${path}`;
  const from = renderedPath ?? window.location.pathname;
  const idx = currentHistoryIdx();
  let kind: 'push' | 'replace' = 'replace';
  if (replace) {
    window.history.replaceState({ kIdx: idx }, '', target);
    rememberPath(idx, target);
  } else if (target !== window.location.pathname + window.location.search) {
    // Requête comprise : un lien « /nutrition » depuis « /nutrition?date=… » rouvre aujourd'hui.
    rememberScroll(idx, window.scrollY);
    forgetScroll(idx + 1);
    window.history.pushState({ kIdx: idx + 1 }, '', target);
    rememberPath(idx, from);
    rememberPath(idx + 1, target);
    setHistoryIdx(idx + 1);
    kind = 'push';
  }
  void render(target, navDirection(from, target, kind));
}

export function initRouter(): void {
  trackUserInteraction();
  // Avant le bouton lui-même (capture) : sa place d'avant l'appui.
  document.addEventListener('click', revealOpened, true);
  document.addEventListener(
    'click',
    (e) => {
      const link = (e.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null;
      if (!link) return;
      const href = link.getAttribute('href') ?? '';
      if (/^(https?:)?\/\//i.test(href)) return;
      if (href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      if (!href.startsWith('/')) return;
      e.preventDefault();
      e.stopPropagation();
      // « Retour » : revient à l'écran d'où l'on vient (Profil › Programmes › Retour =
      // Profil), pas toujours à l'accueil.
      const idx = currentHistoryIdx();
      if (
        link.classList.contains('k-back') &&
        backGoesToPrevious(idx, window.location.pathname, pathAt(idx - 1))
      ) {
        window.history.back();
        return;
      }
      navigate(href);
    },
    { capture: true },
  );

  // Index d'historique (sens avant / arrière des popstate, geste « retour »).
  // L'entrée de lancement n'a pas de kIdx : on le pose (sans toucher à l'URL ni au
  // hash OAuth), sinon le retour vers elle serait un simple fondu au lieu d'un « back ».
  const initialIdx = readHistoryIdx(window.history.state);
  setHistoryIdx(initialIdx ?? 0);
  if (initialIdx !== null) restoreNavMemory();
  // Le routeur gère lui-même la hauteur (holdScroll) : celle du navigateur s'appliquerait
  // à la page quittée, avant que la bonne soit affichée.
  if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  rememberPath(initialIdx ?? 0, window.location.pathname || '/');
  if (initialIdx === null) {
    try {
      const prev: unknown = window.history.state;
      const base = prev && typeof prev === 'object' ? (prev as Record<string, unknown>) : {};
      window.history.replaceState({ ...base, kIdx: 0 }, '');
    } catch {
      /* état d'historique non clonable : sens par défaut (fondu) */
    }
  }
  // Retour du navigateur avec une feuille ouverte : on revient sur l'entrée quittée, puis
  // on ferme la feuille (une fois l'adresse rétablie, car sa fermeture peut la lire).
  let returningTo: number | null = null;
  window.addEventListener('popstate', (e) => {
    const to = window.location.pathname || '/';
    const fromIdx = currentHistoryIdx();
    const toIdx = readHistoryIdx(e.state);
    const returned = returningTo !== null && toIdx === returningTo;
    returningTo = null;
    if (returned) {
      closeTopOverlay();
      return;
    }
    if (toIdx !== null && toIdx < fromIdx && overlayIsOpen()) {
      returningTo = fromIdx;
      window.history.go(fromIdx - toIdx);
      return;
    }
    rememberScroll(fromIdx, window.scrollY);
    if (toIdx !== null) {
      setHistoryIdx(toIdx);
      rememberPath(toIdx, to);
    }
    const dir =
      takeForcedDirection() ??
      navDirection(
        renderedPath ?? to,
        to,
        renderedPath === null ? 'initial' : 'pop',
        fromIdx,
        toIdx,
      );
    void render(to, dir, toIdx === null ? 0 : scrollAt(toIdx));
  });

  // Gestes natifs (retour par le bord, tirer pour rafraîchir), chargés à part.
  void import('./lib/native-gestures')
    .then(({ initNativeGestures }) => initNativeGestures())
    .catch(() => undefined);
  // Composants système (grand titre réductible, feuilles à glisser, menu par
  // appui long), chargés à part eux aussi.
  void import('./lib/native-ui').then(({ initNativeUi }) => initNativeUi()).catch(() => undefined);

  // Gabarits des autres pages (hors-ligne) : préchargés après le premier écran,
  // pour ne pas concurrencer les lectures et le rendu de la page d'arrivée.
  afterFirstRender(prefetchPages, 5000);

  let _authReadyReceived = false;

  window.addEventListener(
    STORAGE_KEYS.EVENT_AUTH_READY,
    () => {
      _authReadyReceived = true;
      // Rendu initial uniquement. En mode invité, auth-ready peut partir avant
      // que cet écouteur soit branché : le rendu de secours ci-dessous a alors
      // déjà affiché la page, et l'écouteur restait armé. Un auth-ready ultérieur
      // re-rendait la page par-dessus elle-même, recréant le composant en plein
      // travail (ex. Séances perdait la séance lancée depuis l'accueil).
      if (hasRenderedPage()) return;
      renderInitial();
    },
    { once: true },
  );

  window.addEventListener(STORAGE_KEYS.EVENT_ONBOARDING_COMPLETE, () => {
    _onboardingKnown = true;
    rememberOnboarded(true);
    void render(window.location.pathname || '/');
  });

  // FIX race GUEST_MODE : dispatchAuthReady() est appelé SYNCHRONEMENT pendant
  // Alpine.start() (pas d'await dans la branche GUEST_MODE de authStore.init()).
  // initRouter() est appelé via requestAnimationFrame POST-Alpine.start(), donc
  // l'event kinetic:auth-ready peut être dispatché AVANT que le listener { once }
  // ci-dessus soit enregistré → le listener est manqué → la page ne se rend jamais.
  //
  // Solution : setTimeout(0) = macrotask qui s'exécute APRÈS le rAF courant.
  // Si le listener n'a pas été déclenché ET que l'auth est terminée, on
  // rend directement sans attendre un autre event.
  setTimeout(() => {
    if (_authReadyReceived) return; // listener déjà consommé, render en cours
    if (hasRenderedPage()) return; // déjà rendu
    type WindowWithAlpine = Window & { Alpine?: { store?: (name: string) => unknown } };
    const auth = (window as WindowWithAlpine).Alpine?.store?.('auth') as
      | { loading?: boolean }
      | undefined;
    if (!auth || auth.loading === false) {
      renderInitial();
    }
  }, 0);
}
