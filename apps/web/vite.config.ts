import { defineConfig, transformWithEsbuild, type Plugin } from 'vite';
import { basename, dirname, resolve } from 'path';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { joinPages, pageFile } from './page-groups';
import { compactHtml, includedFiles, readPageHtml } from './page-includes';
import { applyEdits, isAstNode, nameOf, type AstNode, type Edit } from './ast';
import { pageCspPlugin } from './csp';
import { storageNames } from './storage-names';
import { isStartupChunk } from '../../scripts/startup-chunks.mjs';

/**
 * Remplit les jetons de public/sw.js (copié tel quel par Vite) :
 *   __SW_BUILD__  version unique du déploiement (nom des caches versionnés) ;
 *   __SW_FILES__  adresse de la liste des fichiers /static/ du build (sans elle, le jeton
 *                 reste : aucun fichier à précacher).
 */
export function injectSwTokens(src: string, version: string, fileList = '__SW_FILES__'): string {
  return src.replace(/__SW_BUILD__/g, version).replace(/__SW_FILES__/g, fileList);
}

/** Adresses des fichiers /static/ d'un build : tout ce que l'app peut charger à la demande. */
export function staticUrls(outDir: string): string[] {
  return readdirSync(resolve(outDir, 'static'), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.\w+$/.test(f))
    .map((f) => `/static/${f.replace(/\\/g, '/')}`)
    .sort();
}

/** Catalogues (aliments, exercices) et manifeste : lisibles dans le dépôt, compacts dans l'app. */
const COMPACT_JSON = [
  'foods.fr.json',
  'exercises.v1.json',
  'exercise-cues.fr.json',
  'manifest.json',
];
/** Champs que l'app ne lit pas : rayon et source des aliments, utiles au dépôt et aux tests. */
const UNREAD_FIELDS = ['category', 'source'];
function compactJsonData(outDir: string): void {
  for (const name of COMPACT_JSON) {
    const file = resolve(outDir, name);
    if (!existsSync(file)) continue;
    const skip = name === 'foods.fr.json' ? UNREAD_FIELDS : [];
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(
      file,
      JSON.stringify(data, (key, value: unknown) => (skip.includes(key) ? undefined : value)),
    );
  }
}

/**
 * Injects a build-time cache-busting version into dist/sw.js.
 * public/sw.js is copied verbatim by Vite (not run through Rollup) so we
 * post-process the output file in closeBundle instead.
 * Replaces __SW_BUILD__ with a unique timestamp on every production build.
 */
function injectSwVersion(): Plugin {
  const version = `kinetic-v${Date.now()}`;
  // Dossier de sortie réel (`--outDir`, ex. dist-e2e-friends) : jamais le sw.js d'un autre build.
  let outDir = resolve(__dirname, 'dist');
  return {
    name: 'inject-sw-version',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      compactJsonData(outDir);
      const swOut = resolve(outDir, 'sw.js');
      try {
        const src = readFileSync(swOut, 'utf8');
        const list = `/static/${version}.json`;
        writeFileSync(resolve(outDir, `.${list}`), JSON.stringify(staticUrls(outDir)));
        // Minifié (commentaires, espaces) : ~1,6 KiB gzip de moins à chaque installation.
        const { code } = await transformWithEsbuild(injectSwTokens(src, version, list), 'sw.js', {
          minify: true,
          loader: 'js',
          target: 'es2020',
        });
        writeFileSync(swOut, code, 'utf8');
      } catch {
        // Not a production build (e.g. vite dev) — silently skip.
      }
    },
  };
}

/** Module qui télécharge un gabarit émis en fichier statique (voir ci-dessous). */
const PAGE_TEMPLATE_LOADER = resolve(__dirname, 'src/lib/page-template.ts');

/**
 * Gabarits des pages (`src/pages/*.html?raw`, cf. router.ts) : au build, chacun
 * est compacté puis émis en fichier statique `static/assets/<page>-<hash>.txt` (pages
 * secondaires : un fichier par groupe, page-groups.ts) au lieu d'une chaîne dans un chunk JS. Le module JS ne contient plus que
 * l'URL ; le texte est téléchargé à l'affichage (lib/page-template.ts) et mis en
 * cache par le service worker comme les autres fichiers de /static/.
 * Extension .txt (text/plain) et non .html : le service worker refuse de mettre
 * en cache une réponse text/html sous /static/ (repli SPA), et Vercel
 * (cleanUrls) redirigerait un .html.
 * Gain : ~70 KiB gzip de HTML sortis du JS (plus à analyser comme du code).
 */
export function pageTemplateModule(fileUrlExpression: string, index = 0): string {
  return (
    `import { pageTemplate } from ${JSON.stringify(PAGE_TEMPLATE_LOADER)};\n` +
    `export default pageTemplate(${fileUrlExpression}, ${index});\n`
  );
}

function compactPageHtml(): Plugin {
  return {
    name: 'compact-page-html',
    apply: 'build',
    enforce: 'pre',
    load(id) {
      const [file, query] = id.split('?');
      if (query !== 'raw' || !file || !/[\\/]src[\\/]pages[\\/][^\\/]+\.html$/.test(file)) {
        return null;
      }
      const group = pageFile(basename(file, '.html'));
      const files = group.pages.map((page) => resolve(dirname(file), `${page}.html`));
      for (const f of files) for (const part of [f, ...includedFiles(f)]) this.addWatchFile(part);
      // Chaque page d'un groupe émet le même contenu : Rollup n'écrit qu'un fichier.
      const ref = this.emitFile({
        type: 'asset',
        name: `${group.name}.txt`,
        source: joinPages(files.map((f) => compactHtml(readPageHtml(f)))),
      });
      return pageTemplateModule(`import.meta.ROLLUP_FILE_URL_${ref}`, group.index);
    },
  };
}

const PAGE_RAW_RE = /[\\/]src[\\/]pages[\\/][^\\/]+\.html$/;

/**
 * En dev, mêmes gabarits qu'au build : inclusions résolues (page-includes.ts). Un
 * fichier inclus modifié recharge la page (le gabarit est relu).
 */
function pageIncludesDev(): Plugin {
  return {
    name: 'page-includes-dev',
    apply: 'serve',
    enforce: 'pre',
    load(id) {
      const [file, query] = id.split('?');
      if (query !== 'raw' || !file || !PAGE_RAW_RE.test(file)) return null;
      for (const part of includedFiles(file)) this.addWatchFile(part);
      return `export default ${JSON.stringify(readPageHtml(file))};`;
    },
    handleHotUpdate({ file, server }) {
      if (!file.endsWith('.html') || PAGE_RAW_RE.test(file)) return;
      if (!/[\\/]src[\\/]pages[\\/]/.test(file)) return;
      for (const mod of server.moduleGraph.idToModuleMap.values()) {
        if (mod.id && PAGE_RAW_RE.test(mod.id.split('?')[0] ?? '')) {
          server.moduleGraph.invalidateModule(mod);
        }
      }
      server.ws.send({ type: 'full-reload' });
      return [];
    },
  };
}

/**
 * Sous-modules de supabase-js jamais utilisés par Kinetic (Realtime, Storage,
 * Edge Functions) mais importés et instanciés par createClient() : remplacés
 * par des coquilles vides (~22 KiB gzip de JS en moins). Voir
 * src/lib/supabase-stubs/unused.ts pour le détail et comment les réactiver.
 */
export const SUPABASE_UNUSED_STUBS: Record<string, string> = {
  '@supabase/realtime-js': resolve(__dirname, 'src/lib/supabase-stubs/realtime.ts'),
  '@supabase/storage-js': resolve(__dirname, 'src/lib/supabase-stubs/storage.ts'),
  '@supabase/functions-js': resolve(__dirname, 'src/lib/supabase-stubs/functions.ts'),
};

/**
 * Même principe à l'intérieur de `@supabase/auth-js` : l'API d'administration
 * (clé service_role, jamais côté client), WebAuthn (MFA, passkeys) et la
 * connexion Web3 ne servent pas à Kinetic (lien magique + OAuth uniquement) mais
 * sont instanciées par GoTrueClient. Imports relatifs → plugin resolveId.
 */
export const SUPABASE_AUTH_UNUSED_STUBS: Record<string, string> = {
  './GoTrueAdminApi': resolve(__dirname, 'src/lib/supabase-stubs/auth-admin.ts'),
  './lib/webauthn': resolve(__dirname, 'src/lib/supabase-stubs/auth-webauthn.ts'),
  './lib/web3/ethereum': resolve(__dirname, 'src/lib/supabase-stubs/auth-web3.ts'),
};

/**
 * Méthodes de GoTrueClient (`supabase.auth`) jamais appelées par Kinetic, qui
 * ne se connecte que par lien magique (signInWithOtp + exchangeCodeForSession,
 * ou verifyOtp avec le code du même mail)
 * ou OAuth (signInWithOAuth) : mot de passe, inscription, MFA, passkeys, SSO,
 * Web3, serveur OAuth, liaison d'identités, vérification locale des JWT…
 * Une classe n'est pas élaguée par Rollup : au build, elles sont retirées avec les
 * champs du constructeur qui les exposaient (GOTRUE_UNUSED_FIELDS), et les fonctions
 * d'aide qu'elles seules utilisaient disparaissent avec (~7 KiB gzip de moins).
 * Pour en réactiver une : la retirer de cette liste.
 * tests/unit/supabase-auth-stubs.test.ts vérifie que Kinetic ne les appelle pas.
 */
export const GOTRUE_UNUSED_METHODS = [
  // Connexions non proposées
  'signUp',
  'signInAnonymously',
  'signInWithPassword',
  'signInWithIdToken',
  'signInWithSSO',
  'signInWithWeb3',
  'signInWithEthereum',
  'signInWithSolana',
  'signInWithPasskey',
  'registerPasskey',
  'resend',
  'resetPasswordForEmail',
  'reauthenticate',
  '_reauthenticate',
  'updateUser',
  '_updateUser',
  // Liaison d'identités
  'getUserIdentities',
  'linkIdentity',
  'linkIdentityOAuth',
  'linkIdentityIdToken',
  'unlinkIdentity',
  // Vérification locale des JWT (getClaims)
  'getClaims',
  'fetchJwk',
  // auth.mfa
  '_enroll',
  '_challenge',
  '_verify',
  '_unenroll',
  '_challengeAndVerify',
  '_listFactors',
  '_getAuthenticatorAssuranceLevel',
  // auth.mfa.recoveryCodes
  '_getRecoveryCodesStatus',
  '_generateRecoveryCodes',
  '_verifyRecoveryCode',
  '_regenerateRecoveryCodes',
  '_unenrollRecoveryCodes',
  // auth.oauth (Kinetic n'est pas un serveur OAuth)
  '_getAuthorizationDetails',
  '_approveAuthorization',
  '_denyAuthorization',
  '_listOAuthGrants',
  '_revokeOAuthGrant',
  // auth.passkey
  '_startPasskeyRegistration',
  '_verifyPasskeyRegistration',
  '_startPasskeyAuthentication',
  '_verifyPasskeyAuthentication',
  '_listPasskeys',
  '_updatePasskey',
  '_deletePasskey',
] as const;

/** `supabase.auth.mfa`, `.oauth` et `.passkey` : faits des seules méthodes ci-dessus. */
export const GOTRUE_UNUSED_FIELDS = ['mfa', 'oauth', 'passkey'] as const;

/**
 * Méthodes de PostgREST (`supabase.from(…)`, `.rpc(…)`) jamais appelées par Kinetic, qui
 * ne se sert que de select, upsert, delete, eq, gte, order, range, maybeSingle et rpc.
 * Même principe et même test que GOTRUE_UNUSED_METHODS.
 */
export const POSTGREST_UNUSED_METHODS = [
  'throwOnError',
  'stripNulls',
  'setHeader',
  'retry',
  'returns',
  'overrideTypes',
  'limit',
  'abortSignal',
  'single',
  'csv',
  'geojson',
  'explain',
  'rollback',
  'maxAffected',
  'neq',
  'gt',
  'lt',
  'lte',
  'like',
  'likeAllOf',
  'likeAnyOf',
  'ilike',
  'ilikeAllOf',
  'ilikeAnyOf',
  'regexMatch',
  'regexIMatch',
  'is',
  'isDistinct',
  'in',
  'notIn',
  'contains',
  'containedBy',
  'rangeGt',
  'rangeGte',
  'rangeLt',
  'rangeLte',
  'rangeAdjacent',
  'overlaps',
  'textSearch',
  'match',
  'not',
  'or',
  'filter',
  'insert',
  'update',
  'schema',
  'getOpenApiSpec',
] as const;

/** Ce que le build retire d'un fichier de `@supabase/*` (voir cutLibraryCode). */
interface LibraryCut {
  /** Fichier de la bibliothèque, à partir de `@supabase/`. */
  file: string;
  /** Méthodes de classe retirées. */
  methods?: readonly string[];
  /** Champs dont l'affectation `this.<champ> = …` est retirée. */
  fields?: readonly string[];
  /** Méthodes dont les appels `this.<méthode>(…);`, sans résultat utilisé, sont retirés. */
  calls?: readonly string[];
  /** Fonctions du module → nouveau corps. */
  functions?: Readonly<Record<string, string>>;
}

/**
 * Copie d'objet ajoutée par le compilateur de supabase-js pour d'anciens navigateurs (cinq
 * fonctions par fichier) : `Object.assign` fait la même chose sur ces objets simples.
 */
const NATIVE_SPREAD = { _objectSpread2: '{ return Object.assign(...arguments); }' };

export const SUPABASE_CUTS: readonly LibraryCut[] = [
  {
    file: 'auth-js/dist/module/GoTrueClient.js',
    methods: GOTRUE_UNUSED_METHODS,
    fields: GOTRUE_UNUSED_FIELDS,
    // Journal de mise au point (option `debug`, désactivée) : il recopie la session, jetons compris.
    calls: ['_debug'],
  },
  {
    file: 'auth-js/dist/module/lib/helpers.js',
    // Numéro de connexion ajouté à l'adresse de retour (option `experimental`, désactivée).
    functions: { appendFlowIdToRedirectTo: '{ return redirectTo; }' },
  },
  {
    file: 'postgrest-js/dist/index.mjs',
    methods: POSTGREST_UNUSED_METHODS,
    functions: NATIVE_SPREAD,
  },
  {
    file: 'supabase-js/dist/index.mjs',
    // Realtime (voir SUPABASE_UNUSED_STUBS) et autre schéma que `public` : jamais appelés.
    methods: [
      'channel',
      'getChannels',
      'removeChannel',
      'removeAllChannels',
      'schema',
      'getOpenApiSpec',
    ],
    functions: {
      ...NATIVE_SPREAD,
      // Traces OpenTelemetry (option `tracePropagation`, désactivée par défaut).
      getDefaultPropagationTargets: '{ return null; }',
      getTraceHeaders: '{ return null; }',
      // Description de l'appareil jointe à chaque requête (navigateur, moteur, versions) et
      // option `global.clientInfo` : rien de plus n'est envoyé que le nom de la bibliothèque.
      detectClientEnvironment: '{ return {}; }',
      formatClientEnvironment: '{ return []; }',
      appendClientInfo: '{ return headers; }',
      // Avertissement pour une option mal placée.
      checkTopLevelSchemaOption: '{}',
    },
  },
];

/** Nom de la propriété quand `node` est `this.<nom>`, sinon ''. */
function memberOfThis(node: unknown): string {
  if (!isAstNode(node) || !isAstNode(node['object'])) return '';
  return node['object'].type === 'ThisExpression' ? nameOf(node['property']) : '';
}

/**
 * Applique `cut` au source d'une bibliothèque : méthodes, champs et appels retirés, corps de
 * fonctions remplacés. `missing` liste ce qui n'a pas été trouvé (nouvelle version de la
 * bibliothèque : le build échoue plutôt que d'élaguer en aveugle).
 */
export function cutLibraryCode(
  code: string,
  ast: unknown,
  cut: Omit<LibraryCut, 'file'>,
): { code: string; missing: string[] } {
  const edits: Edit[] = [];
  const found = new Set<string>();
  const edit = (name: string, node: AstNode, text: string): void => {
    found.add(name);
    edits.push({ start: node.start, end: node.end, text });
  };
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (!isAstNode(node)) return;
    if (node.type === 'MethodDefinition' && node['kind'] === 'method') {
      const name = nameOf(node['key']);
      if (cut.methods?.includes(name)) return edit(name, node, '');
    }
    if (node.type === 'ExpressionStatement') {
      const { left, callee } = node['expression'] as AstNode;
      const field = memberOfThis(left);
      if (field && cut.fields?.includes(field)) return edit(field, node, '');
      const called = memberOfThis(callee);
      // Instruction vide : l'appel peut être seul après un `if`, sans accolades.
      if (called && cut.calls?.includes(called)) return edit(called, node, ';');
    }
    if (node.type === 'FunctionDeclaration' && isAstNode(node['body'])) {
      const name = nameOf(node['id']);
      const body = cut.functions?.[name];
      if (body) return edit(name, node['body'], body);
    }
    for (const [k, child] of Object.entries(node)) {
      if (k !== 'type' && typeof child === 'object') visit(child);
    }
  };
  visit(ast);
  const wanted = [
    ...(cut.methods ?? []),
    ...(cut.fields ?? []),
    ...(cut.calls ?? []),
    ...Object.keys(cut.functions ?? {}),
  ];
  return { code: applyEdits(code, edits), missing: wanted.filter((n) => !found.has(n)) };
}

function cutUnusedSupabase(): Plugin {
  return {
    name: 'cut-unused-supabase',
    apply: 'build',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !/[\\/]@supabase[\\/]auth-js[\\/]/.test(importer)) return null;
      return SUPABASE_AUTH_UNUSED_STUBS[source.replace(/\.js$/, '')] ?? null;
    },
    transform(code, id) {
      const path = id.replace(/\\/g, '/');
      const cut = SUPABASE_CUTS.find((c) => path.endsWith(`/@supabase/${c.file}`));
      if (!cut) return null;
      const result = cutLibraryCode(code, this.parse(code), cut);
      if (result.missing.length > 0) {
        this.error(
          `@supabase/${cut.file} : introuvable (${result.missing.join(', ')}). ` +
            'Mettre à jour SUPABASE_CUTS (vite.config.ts).',
        );
      }
      return { code: result.code, map: null };
    },
  };
}

/**
 * Alpine (build CSP) lit au chargement chaque propriété de `globalThis` pour interdire
 * les globaux dans les expressions des gabarits. Il saute déjà `styleMedia` et
 * `sharedStorage`, dont la simple lecture déclenche un avertissement de Chrome. `fence`
 * (API Privacy Sandbox) est dans le même cas : sa lecture émet l'alerte « FencedFrame »
 * (API obsolète, panneau Problèmes, Lighthouse « Bonnes pratiques »), constatée encore
 * avec @alpinejs/csp 3.17.6. Hors d'un fenced frame, `window.fence` vaut `null` : l'exclure
 * de la liste ne change rien à la protection. Kinetic n'utilise aucun fenced frame.
 */
const ALPINE_SKIPPED_GLOBALS = 'key === "styleMedia" || key === "sharedStorage"';

export function skipDeprecatedAlpineGlobals(code: string): string | null {
  if (!code.includes(ALPINE_SKIPPED_GLOBALS)) return null;
  return code.replace(ALPINE_SKIPPED_GLOBALS, `${ALPINE_SKIPPED_GLOBALS} || key === "fence"`);
}

/**
 * Le fichier d'Alpine contient le moteur de Vue (@vue/reactivity) dans sa version de mise au
 * point : tests `if (true)` et `true ? … : …` écrits à la place de « hors production »
 * (avertissements, suivi des abonnés pour les outils de développement, copie entière d'une
 * liste avant chaque effacement). Remis en version de production, comme dans Vue.
 */
export function productionReactivity(code: string): string {
  return code
    .replace(/\bif \(true\)/g, 'if (false)')
    .replace(/((?<!=)= |\(|^\s+)true \? /gm, '$1false ? ');
}

function alpineSkipFenceGlobal(): Plugin {
  return {
    name: 'kinetic-alpine-skip-fence',
    apply: 'build',
    transform(code, id) {
      if (!/[\\/]@alpinejs[\\/]csp[\\/]dist[\\/]module\.esm\.js$/.test(id)) return null;
      const out = skipDeprecatedAlpineGlobals(code);
      if (out === null) {
        this.error(
          '@alpinejs/csp : liste des globaux ignorés introuvable. Vérifier si `fence` y est ' +
            'déjà, puis adapter skipDeprecatedAlpineGlobals (vite.config.ts).',
        );
      }
      return { code: productionReactivity(out), map: null };
    },
  };
}

/**
 * Plugins Capacitor appelés uniquement dans l'app native (derrière
 * `Capacitor.isNativePlatform()`) : leur implémentation web (`./web` importé
 * par `dist/esm/index.js`) n'est jamais chargée sur téléphone, ni appelée sur
 * le web. Remplacée au build par des classes vides (src/lib/capacitor-stubs/web.ts).
 * Ne PAS y ajouter un plugin utilisé sur le web (ex. @capacitor/browser).
 */
export const CAPACITOR_NATIVE_ONLY_PLUGINS = [
  '@capacitor/filesystem',
  '@capacitor/share',
  '@capacitor/haptics',
  '@capacitor/splash-screen',
  '@capacitor/app',
  '@capacitor/local-notifications',
  '@capacitor-mlkit/barcode-scanning', // Android seulement (lib/barcode-camera.ts)
] as const;
const CAPACITOR_WEB_STUB = resolve(__dirname, 'src/lib/capacitor-stubs/web.ts');

/** Chemin du remplaçant pour `source` importé par `importer`, sinon null. */
export function capacitorWebStub(source: string, importer: string | undefined): string | null {
  if (source !== './web' || !importer) return null;
  const match = importer.match(/[\\/](@[a-z-]+)[\\/]([a-z-]+)[\\/]dist[\\/]esm[\\/]index\.js$/);
  const plugin = match ? `${match[1]}/${match[2]}` : '';
  return (CAPACITOR_NATIVE_ONLY_PLUGINS as readonly string[]).includes(plugin)
    ? CAPACITOR_WEB_STUB
    : null;
}

function stubNativeOnlyCapacitorWeb(): Plugin {
  return {
    name: 'stub-native-only-capacitor-web',
    apply: 'build',
    enforce: 'pre',
    resolveId(source, importer) {
      return capacitorWebStub(source, importer);
    },
  };
}

/**
 * Modules sortis des chunks partagés chargés au démarrage (kinetic-core,
 * stores) : chacun dans son propre chunk, chargé seulement avec les pages
 * qui l'importent. (Un module simplement non assigné serait aspiré dans le chunk
 * de son importeur, le barrel index.ts de kinetic-core.) À compléter pour toute donnée ou logique qui ne sert pas au
 * premier écran (voir docs dans scripts/check-bundle-size.mjs).
 */
export const LAZY_CORE_MODULES = [
  'domain/glossary.domain', // glossaire (page Glossaire, bulles ⓘ)
  'domain/app-map.domain', // plan de l'app (page Tout Kinetic, /explorer)
  'domain/goal-guide.domain', // objectif principal : repères (Profil, Programme, Programmes)
  'domain/exercise-moves.domain', // geste de chaque exercice (Séances, « Remplacer »)
  // programmes 5/3/1, etc. (page Programmes). Ses appels au niveau du module sont
  // annotés @__PURE__ : sinon Rollup le croit à effets de bord et l'importe partout.
  'domain/programs-catalog.domain',
  'domain/training-calendar.domain', // calendrier du mois (Séances › Historique)
  'domain/muscle-map.domain', // carte des muscles (Progression, aperçu accueil)
  'domain/session-share-card.domain', // carte « Partager en image » (Séances)
  'domain/share-link.domain', // séance et profil partagés par lien (envoi, réception)
  'domain/exercise-measure.domain', // exercices chronométrés / distance (Séances, Records)
  'domain/week-plan.domain', // semaine qui s'adapte (Programme, accueil si programme suivi)
  'domain/strength-goals.domain', // objectifs de force (Progression, accueil, Séances)
  'domain/strength-tools.domain', // calculateurs 1RM / % / RPE (page Outils)
  'domain/period-compare.domain', // comparer deux périodes (Progression)
  'domain/wellness.domain', // forme du jour, eau (accueil, Récupération, Séances)
  'domain/muscle-fatigue.domain', // fatigue par muscle (carte des muscles, accueil)
  'domain/nutrition-library.domain', // récents, favoris, recettes, protéines par repas (Nutrition)
  'domain/body-composition.domain', // masse grasse estimée, comparateur photos (Corps)
  'domain/progress-report.domain', // bilan de progression en PDF (Profil / Bilan)
  'domain/challenges.domain', // défis hebdo / mensuels (Succès, accueil)
  'domain/recap.domain', // bilan du mois / de l'année (page Bilan)
  'domain/interval-timer.domain', // minuteurs HIIT (page Minuteurs)
  'domain/past-session.domain', // séance passée ajoutée / déplacée (Séances)
  'domain/exercise-history.domain', // « Précédent » et feuille Historique (Séances)
  'domain/session-history.domain', // historique par mois / par modèle, filtres (Séances)
  'domain/release-notes.domain', // nouveautés après une mise à jour (accueil, à la demande)
  'domain/mobility.domain', // Récup › Mobilité : échauffements, amplitude, souplesse
  'domain/health-import.domain', // Apple Santé via Raccourcis (iPhone, import par lien)
  // coach transversal : constats croisés, synthèse, adaptation de séance (Séances, accueil,
  // Récupération), avec tout ce que ces écrans demandent en même temps que lui
  'domain/coach.domain',
  'domain/text-search.domain', // recherche d'un exercice ou d'un aliment (Séances, modèles, Nutrition)
  // règles de fusion de la synchro (premier conflit, réconciliation : lib/sync-merge.ts)
  'sync/domain-merge',
];
/**
 * Petits modules à la demande rangés dans le lot d'un module de LAZY_CORE_MODULES
 * (module → module hôte) : pas de lot de plus à nommer dans le JS de démarrage.
 */
export const LAZY_CORE_COMPANIONS: Record<string, string> = {
  // Toujours demandés avec le coach (Séances, accueil, Progression) : un seul fichier au lieu
  // de quatre, 3,4 Ko gzip de moins, aucun écran n'en télécharge davantage (10.17).
  'domain/plateau.domain': 'domain/coach.domain', // alerte de stagnation
  'domain/exercise-target.domain': 'domain/coach.domain', // objectifs d'exercice en séance
  'domain/gym-mode.domain': 'domain/coach.domain', // mode salle grand format
  // l'un ne va jamais sans l'autre : fusion de la synchro, bilan PDF et son générateur
  'sync/merge-strategies': 'sync/domain-merge',
  'domain/pdf-writer.domain': 'domain/progress-report.domain',
  // choix d'un exercice : filtres par muscle, création rapide — avec les gestes (tension)
  'domain/exercise-search.domain': 'domain/exercise-moves.domain',
  // remplacer un exercice (Séances, Progression) — avec le coach, mêmes pages
  'domain/exercise-substitution.domain': 'domain/coach.domain',
  // visite de première utilisation (accueil) — avec les nouveautés, même page, à la demande
  'domain/first-run-tour.domain': 'domain/release-notes.domain',
  // étirement ou contraction (Mon programme, modèles, fiche d'un exercice) — avec les gestes
  'domain/exercise-tension.domain': 'domain/exercise-moves.domain',
  // évolution d'un modèle (Séances › Historique) — avec les séances passées, même page
  'domain/template-progress.domain': 'domain/past-session.domain',
  // programme publié suivi : semaine en cours et charges — avec les programmes
  'domain/program-progress.domain': 'domain/programs-catalog.domain',
  // séance générée (Séances) — avec le coach, chargé par la même page
  'domain/workout-generator.domain': 'domain/coach.domain',
  // semaine allégée (Séances) — avec le coach, chargé par la même page
  'domain/deload.domain': 'domain/coach.domain',
  // « Une idée / un souci ? » et comptage anonyme des écrans (Profil) — avec les repères d'objectif
  'domain/feedback.domain': 'domain/goal-guide.domain',
  // séries par muscle et par semaine, plage visée (Progression › Volume) — avec la carte
  'domain/weekly-volume.domain': 'domain/muscle-map.domain',
  // bilan 16 semaines : stagnation durable, charges proposées rejouées, volume × progrès
  'domain/training-review.domain': 'domain/muscle-map.domain',
  'domain/workout-share.domain': 'domain/share-link.domain',
  'domain/profile-share.domain': 'domain/share-link.domain',
  // récapitulatif animé (Bilan) — avec le bilan
  'domain/recap-story.domain': 'domain/recap.domain',
  // coach du jour : une décision (normale, allégée, repos) — avec le coach transversal
  'domain/day-decision.domain': 'domain/coach.domain',
  // textes, étiquettes et lexique interdit du coach — avec son moteur
  'domain/coach-text.domain': 'domain/coach.domain',
  // bilan des conseils du coach (suivis ou non, séance suivante, forme du lendemain)
  'domain/coach-outcomes.domain': 'domain/coach.domain',
  // exercices de mes modèles en tête (Records, Progression, Séances) — avec l'historique
  'domain/template-exercises.domain': 'domain/session-history.domain',
  // repas écrit en une phrase (Nutrition) — avec la bibliothèque
  'domain/meal-text.domain': 'domain/nutrition-library.domain',
  // portions usuelles des aliments (« 1 tranche · 35 g ») — avec la bibliothèque Nutrition
  'domain/food-portions.domain': 'domain/nutrition-library.domain',
  // historique des journaux, croisement avec le poids, maintenance estimée — avec la bibliothèque
  'domain/nutrition-history.domain': 'domain/nutrition-library.domain',
  // stagnation du poids et nouvel objectif calorique (Nutrition)
  'domain/energy-calibration.domain': 'domain/nutrition-library.domain',
  // jour affiché par la page Nutrition (hier, jours passés, repas prévus) — avec la bibliothèque
  'domain/nutrition-day.domain': 'domain/nutrition-library.domain',
  // point de la semaine (Nutrition)
  'domain/nutrition-week.domain': 'domain/nutrition-library.domain',
  // historique détaillé des mensurations (par date, par mesure) — avec la masse grasse (Corps)
  'domain/measurement-history.domain': 'domain/body-composition.domain',
  // tendance du poids (badge kg/sem de Poids, courbe lissée et maintenance de la nutrition)
  'domain/body-trend.domain': 'domain/body-composition.domain',
  // types de photo, regroupement pose par pose, date EXIF des photos ajoutées (Photos)
  'domain/progress-photos.domain': 'domain/body-composition.domain',
  // charges déjà notées sur une poulie / machine (plaques de 4-5 kg) — avec le coach
  'domain/used-loads.domain': 'domain/coach.domain',
  // montée en charge (charge proposée, « Pourquoi ce poids ? ») — avec le coach (Séances)
  'domain/load-progression.domain': 'domain/coach.domain',
  // effort, reps et repos selon le type d'exercice — avec la montée en charge
  'domain/effort-guide.domain': 'domain/coach.domain',
  // décision unique du coach par exercice (charge ou alerte) — avec le coach
  'domain/exercise-decision.domain': 'domain/coach.domain',
  // résumé de fin de séance (Séances) — avec la décision par exercice
  'domain/session-wrap.domain': 'domain/coach.domain',
  // tests d'amplitude suivis, programmes sur plusieurs semaines, minutes par muscle
  'domain/mobility-tests.domain': 'domain/mobility.domain',
  'domain/mobility-review.domain': 'domain/mobility.domain', // relectures professionnelles
  'domain/inclinometer.domain': 'domain/mobility.domain', // mesure d'angle au téléphone
  // muscle principal / secondaires (Mes exercices), rubriques du choix d'exercice (Séances)
  'domain/exercise-muscles.domain': 'domain/muscle-map.domain',
  // mesures de la montre sur une séance (Apple Santé) — avec l'historique (Séances)
  'domain/health-session.domain': 'domain/session-history.domain',
  // Health Connect élargi (Android : pesées, activités, cœur) — avec l'import Santé commun
  'domain/hc-import.domain': 'domain/health-import.domain',
  // API Personal Garmin (réponses → charge commune) — avec l'import Santé commun
  'domain/garmin-import.domain': 'domain/health-import.domain',
};
/**
 * Contenu rédigé (textes, listes, fiches) : un lot `data-…` à part, toujours à la demande.
 * Ces lots sont mesurés par leur propre budget (scripts/check-bundle-size.mjs, « Contenu »),
 * pas par celui du code : ajouter une routine ou un terme ne doit pas masquer une dérive du
 * code, ni l'inverse. Seuls des modules faits presque entièrement de littéraux vont ici
 * (une ou deux fonctions de recherche tolérées) ; jamais un module du démarrage.
 */
export const CONTENT_CORE_CHUNKS: Record<string, string> = {
  // mouvements, routines, tests d'amplitude, sources (Récup › Mobilité)
  'domain/mobility-library.domain': 'data-mobility',
  'domain/glossary.domain': 'data-glossary', // termes du glossaire et des bulles ⓘ
  'domain/exercise-moves.domain': 'data-exercise-moves', // geste de chaque exercice (Séances)
  'domain/food-picture.domain': 'data-food', // mots qui désignent chaque dessin (Nutrition)
};

/** Même règle pour les listes de l'app web : noms français et schémas des exercices. */
export const CONTENT_WEB_CHUNKS: Record<string, string> = {
  'apps/web/src/lib/training/exercise-names-fr': 'data-exercise-names',
  'apps/web/src/lib/training/import-names': 'data-import-names', // noms Strong et Hevy
  'apps/web/src/lib/exercise-drawings': 'data-exercise-drawings',
  'apps/web/src/lib/food/': 'data-food', // dessins des aliments et des repas (Nutrition)
  'apps/web/src/lib/emoji/': 'data-emoji', // emojis dessinés (Amis, Bilan, Vitalité, récompenses)
};

/** Modules de lib/ importés au démarrage ET par un lot à la demande (voir manualChunks). */
/**
 * Amis : tout dans UN lot à la demande (« lib-friends ») — pages, publication, section du
 * Profil, client RPC, résumés et QR. Un seul fichier de plus à précharger, au lieu de six
 * noms de lots listés dans le JS de démarrage. Aucun de ces modules n'importe statiquement
 * le routeur (sinon il quitterait le lot de démarrage) : navigation par import().
 */
export const FRIENDS_MODULES = [
  'apps/web/src/lib/friends/',
  'apps/web/src/components/friends-sharing',
  'apps/web/src/pages/friends.page',
  'apps/web/src/pages/friend.page',
  'packages/adapter-web/src/supabase/FriendsRemote',
  'packages/core/src/domain/social-share.domain',
  'packages/core/src/domain/friends-week.domain',
  'packages/core/src/domain/qr.domain',
];
export const STARTUP_SHARED_LIBS = [
  'apps/web/src/lib/schema-version',
  'apps/web/src/lib/write-journal',
  'apps/web/src/ids', // générateur d'ids partagé : deps (démarrage) + pages Photos / Séances
  'apps/web/src/lib/storage-maintenance', // nettoyage au démarrage + encart « Stockage plein »
  'apps/web/src/lib/storage-space',
  'apps/web/src/lib/plain', // copie sans proxy Alpine : stockage des séances + pages
  'apps/web/src/lib/platform',
  'apps/web/src/lib/plural', // accord en nombre : accueil et démarrage + pages Amis
  // Quelques lignes, demandées par six pages : moins cher ici que dans leur propre fichier.
  'apps/web/src/lib/new-day',
  'apps/web/src/lib/device-store', // réglages de l'appareil : thème, accueil + une vingtaine de lots
  'apps/web/src/lib/shared-link', // séance ou profil reçus : démarrage + accueil
  'apps/web/src/components/visual-format',
];
/** Quelques lignes chargées à la demande : rangées avec le lot qu'elles demandent de toute façon. */
export const SMALL_COMPANIONS: Record<string, string> = {
  'apps/web/src/lib/sync-merge': 'core-domain-merge',
  'apps/web/src/lib/recap-teaser': 'core-recap',
  'apps/web/src/lib/tension-tag': 'core-exercise-moves',
  'apps/web/src/pages/glossaire.page': 'help-tip', // même besoin : les termes du glossaire
  'apps/web/src/components/help-tip': 'help-tip',
};
export const LAZY_TRAINING_MODULES = [
  'training/import', // import Strong / Hevy (Profil)
  'training/export', // export CSV / JSON (Profil, sauvegarde auto)
  'training/one-side', // un côté à la fois (Séances, éditeur de modèles)
];

/**
 * Plugins de la coque (barre d'état, écran de lancement, retour, vibrations, navigateur, Santé) :
 * un fichier de 200 octets chacun, demandés ensemble à l'ouverture de l'app installée. Un seul
 * lot à la demande : moins de fichiers à lire au démarrage du téléphone, ~1 Ko de moins. Jamais
 * les notifications locales ici : importées par un store, elles l'amèneraient au démarrage.
 */
const CAPACITOR_SHELL_PLUGINS =
  /@(?:capacitor|capgo)[\\/](?:app|browser|haptics|splash-screen|status-bar|capacitor-health)[\\/]/;

/** Lot d'une bibliothèque : séparées de l'app, elles changent peu et restent en réserve. */
function vendorChunk(id: string): string | undefined {
  if (id.includes('alpinejs') || id.includes('@alpinejs')) return 'alpine';
  if (id.includes('idb-keyval')) return 'idb';
  // Seulement le cœur Capacitor : les implémentations web des plugins
  // (`web.js`, importées à la demande par registerPlugin) et les plugins
  // chargés par import() restent des chunks séparés, hors démarrage.
  if (/@capacitor[\\/](core|synapse)[\\/]/.test(id)) return 'vendor';
  if (CAPACITOR_SHELL_PLUGINS.test(id)) return 'capacitor-plugins';
  if (id.includes('@capacitor') || id.includes('@capgo')) return undefined;
  return 'vendor';
}

/** Version de l'app (apps/web/package.json) : « Nouveautés » après une mise à jour. */
const APP_VERSION = (
  JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as { version: string }
).version;

/**
 * Place la feuille de style principale avant le script d'entrée et ses `modulepreload`.
 * Elle est la seule ressource qui bloque la première image : déclarée en dernier (ordre
 * d'injection de Vite), elle partait après dix modules JS et attendait une connexion libre
 * sur un réseau lent (HTTP/1.1, WebView). Aucun octet de plus, seul l'ordre change.
 */
export function stylesheetFirst(html: string): string {
  const css = /\n?[ \t]*<link rel="stylesheet"[^>]*href="\/static\/assets\/main-[^"]+\.css">/.exec(
    html,
  );
  const script = /([ \t]*)<script type="module"[^>]*src="\/static\/main-/.exec(html);
  if (!css || !script || css.index < script.index) return html;
  const tag = css[0].trim();
  const rest = html.slice(0, css.index) + html.slice(css.index + css[0].length);
  return rest.replace(script[0], `${script[1]}${tag}\n${script[0]}`);
}

function stylesheetFirstPlugin(): Plugin {
  return {
    name: 'kinetic-stylesheet-first',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: stylesheetFirst },
  };
}

/**
 * Page de démarrage : même nettoyage que les autres pages (commentaires, indentation), après
 * toutes les autres réécritures. ~5 Ko de moins dans l'app et dans chaque copie du site.
 */
function compactShell(): Plugin {
  return {
    name: 'kinetic-compact-shell',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: (html) => compactHtml(html) },
  };
}

/**
 * Fichiers préchargés avec un lot à la demande : tous ceux qu'il importe, sauf ceux du démarrage,
 * déjà là. Vite les répétait dans la liste de chaque import() : 3,3 KiB gzip pour rien.
 */
export function preloadedWith(
  _file: string,
  imports: string[],
  { hostType }: { hostType: 'html' | 'js' },
): string[] {
  return hostType === 'js' ? imports.filter((f) => !isStartupChunk(f)) : imports;
}

/**
 * `pnpm size:why` (KINETIC_BUNDLE_WHY=1) : poids de chaque fichier source dans les lots JS,
 * écrit dans dist/bundle-why.json puis lu par scripts/bundle-why.mjs. Inactif sinon.
 * Tailles « rendues » par Rollup (minifiées, avant gzip) : le script les ramène au gzip
 * de leur lot au prorata.
 */
function bundleWhyReport(): Plugin {
  return {
    name: 'kinetic-bundle-why',
    apply: 'build',
    generateBundle(_options, bundle) {
      if (process.env['KINETIC_BUNDLE_WHY'] !== '1') return;
      const chunks: { file: string; code: number; modules: Record<string, number> }[] = [];
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue;
        const modules: Record<string, number> = {};
        for (const [id, info] of Object.entries(item.modules)) {
          if (info.renderedLength > 0) modules[id] = info.renderedLength;
        }
        chunks.push({ file: item.fileName, code: item.code.length, modules });
      }
      this.emitFile({
        type: 'asset',
        fileName: 'bundle-why.json',
        source: JSON.stringify(chunks),
      });
    },
  };
}

export default defineConfig({
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(APP_VERSION),
  },
  plugins: [
    compactPageHtml(),
    pageIncludesDev(),
    cutUnusedSupabase(),
    stubNativeOnlyCapacitorWeb(),
    alpineSkipFenceGlobal(),
    storageNames(),
    injectSwVersion(),
    stylesheetFirstPlugin(),
    pageCspPlugin(),
    compactShell(), // après la politique de sécurité, qui repère sa place dans la page
    bundleWhyReport(),
  ],

  resolve: {
    alias: {
      // Version d'Alpine compatible avec la CSP (sans 'unsafe-eval') ; types : src/alpine.d.ts.
      alpinejs: '@alpinejs/csp',
      '@kinetic/core': resolve(__dirname, '../../packages/core/src/index.ts'),
      '@kinetic/adapters-web': resolve(__dirname, '../../packages/adapter-web/src/index.ts'),
      ...SUPABASE_UNUSED_STUBS,
    },
  },

  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    minify: 'terser',
    terserOptions: {
      ecma: 2020,
      module: true,
      compress: {
        passes: 3,
        pure_funcs: ['console.log', 'console.debug', 'console.info', 'console.trace'],
      },
      format: { comments: false },
    },
    cssMinify: true,
    cssCodeSplit: true,
    reportCompressedSize: true,
    chunkSizeWarningLimit: 250, // KiB — warning si un chunk dépasse
    // Le relais de Vite pour Safari avant 17 s'exécute une fois tout chargé : il redemandait les
    // mêmes fichiers pour rien, et notait « Load failed » au journal si la page était quittée.
    modulePreload: { polyfill: false, resolveDependencies: preloadedWith },

    rollupOptions: {
      input: { main: resolve(__dirname, 'index.html') },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) return vendorChunk(id);
          if (id.includes('apps/web/src/lib/capacitor-stubs/')) return 'capacitor-plugins';
          if (FRIENDS_MODULES.some((m) => id.includes(m))) return 'lib-friends';
          // Démarrage : deux lots, le cœur (domaine et stockage) et les stores (avec les libs
          // d'entraînement). D'une version à l'autre, chacun change d'un bloc : un seul lot
          // ferait retélécharger le cœur pour rien, cinq coûtaient 3 Ko gzip (10.17).
          // Hors du cœur : données et logique propres à des écrans (LAZY_CORE_MODULES).
          if (id.includes('packages/core/')) {
            const content = Object.keys(CONTENT_CORE_CHUNKS).find((m) => id.includes(m));
            if (content) return CONTENT_CORE_CHUNKS[content];
            const companion = Object.keys(LAZY_CORE_COMPANIONS).find((m) => id.includes(m));
            const lazy = companion
              ? LAZY_CORE_COMPANIONS[companion]
              : LAZY_CORE_MODULES.find((m) => id.includes(m));
            return lazy ? `core-${lazy.split('/').pop()!.replace('.domain', '')}` : 'kinetic-core';
          }
          // Adapters (packages/adapter-web)
          // Moteur de synchro et migration locale : chargés à la demande (après le
          // premier rendu / au premier lancement), hors du bundle de démarrage.
          if (id.includes('packages/adapter-web/src/sync/engine')) return 'kinetic-sync-engine';
          // Repli sur l'ancienne base (panne de la base du compte) : même lot, à la demande.
          if (
            id.includes('packages/adapter-web/src/sync/legacy-migration') ||
            id.includes('packages/adapter-web/src/sync/fallback-storage')
          ) {
            return 'kinetic-sync-migration';
          }
          if (id.includes('packages/adapter-web/')) return 'kinetic-core';
          // Stores Alpine — partagés entre toutes les pages
          if (id.includes('apps/web/src/stores/')) return 'stores';
          // Libs utilitaires
          // Petits modules partagés entre le démarrage (migrations, lecture des séances)
          // et des lots à la demande (export, sauvegarde) : rangés avec le démarrage.
          // Sinon Rollup les met dans le lot à la demande, alors chargé au démarrage.
          if (STARTUP_SHARED_LIBS.some((m) => id.includes(m))) return 'stores';
          const text = Object.keys(CONTENT_WEB_CHUNKS).find((m) => id.includes(m));
          if (text) return CONTENT_WEB_CHUNKS[text]!;
          const small = Object.keys(SMALL_COMPANIONS).find((m) => id.includes(m));
          if (small) return SMALL_COMPANIONS[small]!;
          if (id.includes('apps/web/src/lib/training/')) {
            const lazy = LAZY_TRAINING_MODULES.find((m) => id.includes(m));
            return lazy ? `lib-training-${lazy.split('/').pop()!}` : 'stores';
          }
          if (id.includes('apps/web/src/lib/user/')) return 'lib-user';
          // Pages secondaires. Rollup range avec elles tout ce qu'elles importent : jamais une
          // page qui se sert du routeur, il partirait du démarrage avec elle.
          if (id.includes('apps/web/src/pages/photos.page')) return 'page-photos';
          if (id.includes('apps/web/src/pages/achievements.page')) return 'page-achievements';
          if (id.includes('apps/web/src/pages/plates.page')) return 'page-plates';
          // Photos lib : dépendances DOM lourdes (canvas), seulement utiles sur /photos
          if (id.includes('apps/web/src/lib/photos.ts')) return 'lib-photos';
          // Error reporter : non critique, peut être chargé séparément
          if (id.includes('apps/web/src/lib/error-reporter.ts')) return 'lib-error-reporter';
          // Le reste : découpage par défaut de Rollup.
          return undefined;
        },
        assetFileNames: 'static/assets/[name]-[hash][extname]',
        chunkFileNames: 'static/chunks/[name]-[hash].js',
        entryFileNames: 'static/[name]-[hash].js',
        // Rollup recopiait dans chaque lot un `import"…"` vide par dépendance indirecte (jusqu'à
        // vingt par lot) pour les télécharger plus tôt. Vite le fait déjà : `modulepreload` dans
        // index.html, puis `__vitePreload` avec la liste complète à chaque import().
        // 7,6 KiB gzip de moins, mêmes fichiers préchargés.
        hoistTransitiveImports: false,
      },
    },
  },

  server: {
    port: 3000,
  },

  preview: {
    port: 4173,
    headers: { 'Cache-Control': 'no-store' },
  },

  optimizeDeps: {
    include: ['@alpinejs/csp', 'idb-keyval'],
  },

  esbuild: {
    // console.error + console.warn kept in prod: vital for diagnosing APK bugs
    // without DevTools. The global handler in main.ts also persists them to
    // localStorage so errors surface even on device.
    // console.log/debug/info/trace: marked pure so esbuild drops them as
    // side-effect-free dead code (their return values are always unused).
    pure:
      process.env['NODE_ENV'] === 'production'
        ? ['console.log', 'console.debug', 'console.info', 'console.trace']
        : [],
    drop: process.env['NODE_ENV'] === 'production' ? ['debugger'] : [],
    legalComments: 'none',
  },
});
