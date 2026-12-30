# Qualité du code : garde-fous et chantiers

Ce document suit les constats « qualité » de l'audit de novembre 2026 (QA-05, QA-06,
QA-11 à QA-14) : ce qui est corrigé et vérifié par un test, et ce qui reste à faire, avec
un plan.

## Garde-fous en place

| Constat                                                                                                                               | Garde-fou                                                                                                                                                                                                                                                                                    | Preuve                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| QA-05 : `tsc --build` écrivait du JS, des `.d.ts` et des sourcemaps dans `apps/web/dist` (copié dans les apps natives par `cap sync`) | `apps/web/tsconfig.json` émet seulement les déclarations, dans `node_modules/.cache/tsc-web`. `scripts/check-bundle-size.mjs` échoue si `dist` contient des `.ts`, `.map`, `.tsbuildinfo` ou un dossier `src/`                                                                               | `tests/unit/typecheck-output.test.ts`                                 |
| QA-06 : flux enregistrement / suppression de séance non testé, seuils de couverture jamais vérifiés                                   | Tests d'intégration du flux réel (`saveSession`, `deleteSession`, séance en cours, édition, annulation, restauration forcée) sur la pile de synchro réelle. Seuils de couverture globaux et par dossier critique, vérifiés en CI par `pnpm test:coverage`                                    | `tests/integration/training-session-flow.test.ts`, `vitest.config.ts` |
| QA-12 : pages qui instancient des adaptateurs, core compilé avec la lib DOM                                                           | Core compilé sans DOM (`lib: ["ES2022"]`, `types: []`, globaux communs dans `packages/core/src/platform-globals.d.ts`). ESLint `no-restricted-imports` : le core n'importe ni adaptateur, ni app, ni SDK ; les pages n'importent pas `@kinetic/adapters-web` (elles passent par `getDeps()`) | `tests/unit/architecture-boundaries.test.ts`                          |
| QA-13 : code mort                                                                                                                     | `apps/web/src/lib/sync.ts` (jamais importé par l'app) et son test supprimés ; dépendance `vite-tsconfig-paths` (jamais utilisée) retirée                                                                                                                                                     | `pnpm typecheck`, `pnpm test`                                         |
| Tests SQL hors CI                                                                                                                     | Job `sql` de `.github/workflows/ci.yml` : `pnpm test:sql` sur Postgres 16                                                                                                                                                                                                                    | CI                                                                    |

### Seuils de couverture (`pnpm test:coverage`)

Mesure du 30/12/2026, avec Vitest 5 (lignes, instructions / branches / fonctions), et seuils
fixés un peu en dessous :

| Périmètre                       | Mesure                   | Seuils           |
| ------------------------------- | ------------------------ | ---------------- |
| Global                          | 88,2, 87,3 / 85,2 / 88,9 | 86, 85 / 84 / 88 |
| `packages/core/src`             | 99,5, 98,6 / 94,1 / 99,8 | 98, 97 / 92 / 98 |
| `packages/adapter-web/src/sync` | 93,3, 88,6 / 79,9 / 87,7 | 91, 87 / 79 / 85 |
| `apps/web/src/lib/training`     | 98,2, 96,3 / 91,7 / 98,1 | 96, 94 / 90 / 96 |

Vitest 5 compte plus finement que Vitest 2 : chaque côté d'une condition, et toutes les
branches d'un fichier essayé seulement au navigateur (gestes, feuilles, visite guidée), qui
comptait pour une seule. Mêmes tests, même code : le total affiché passe de 91,6 à 88,2 % des
lignes et de 93,1 à 85,2 % des branches. Le seuil des branches du total est le seul baissé
(87 → 84), pour cette raison ; dix autres sont remontés.

Règle : on remonte un seuil quand la couverture progresse. On ne le baisse jamais pour
faire passer la CI : on ajoute le test manquant.

Les pages (`apps/web/src/pages/**`) restent exclues de la couverture unitaire. Elles
sont couvertes par Playwright. La logique critique qu'elles appellent (lib/training,
synchro, core) est mesurée, elle.

## Exceptions connues

- **Pages qui importent encore `@kinetic/adapters-web`** (listées dans `eslint.config.js`) :
  - `auth-callback.page.ts` et `profile.page.ts` : client d'authentification (échange du
    code OAuth, déconnexion, suppression du compte). C'est voulu.
  - Les ids des pages Séances et Photos passent par `apps/web/src/ids.ts` (`newId()`), le
    même générateur que `getDeps().idGen` : plus d'import d'adaptateur dans ces pages
    (QA-12, corrigé en v9.56.0).
- **`HybridStorage`** (packages/adapter-web/src/supabase) : l'app ne s'en sert plus
  (remplacé par `SyncedStorage`). Il est gardé parce que les tests de migration
  (`sync-scenarios`, `sync-compat-migration`) s'en servent pour reproduire les données
  écrites par l'ancien client. Le constat F14 (restauration forcée qui réécrivait une
  séance supprimée hors-ligne) concernait ce code. Avec `SyncedStorage`, la restauration
  forcée est un pull complet en mode resync qui garde les écritures en attente. C'est
  vérifié par `training-session-flow.test.ts` › « F14 ».
- **Fonctions Edge `ai-coach` et `send-push`** : sans appelant dans l'app, mais
  durcies et documentées dans `security.md`. Les supprimer est une décision serveur
  (tables et RPC liées). Elle n'est pas prise ici.

## Budget des bundles (`scripts/check-bundle-size.mjs`)

Seuils (gzip) : JS initial ≤ 130 KiB (ce que paie chaque ouverture de l'app), total JS
≤ 538 KiB (écrans chargés à la demande compris, plus `sw.js`), contenu et dessins (lots
`data-…`) ≤ 58 KiB, gabarits de pages (`.txt`) ≤ 127 KiB, CSS ≤ 31 KiB, tout `dist`
≤ 2,9 MiB (sans les copies de `index.html`, propres au site). Le script affiche les octets
libres avant chaque seuil et passe en jaune (« à alléger avant tout ajout ») sous 1 %. Il
affiche aussi les 10 plus gros fichiers JS : c'est par eux qu'il faut commencer quand un seuil
approche.

`pnpm size:why` va plus loin : il classe les **fichiers sources** par poids gzip estimé
(plugin `bundleWhyReport` de `apps/web/vite.config.ts`, actif seulement avec
`KINETIC_BUNDLE_WHY=1`, puis `scripts/bundle-why.mjs`). Décembre 2026 : en tête,
`seances.page.ts` (~22 KiB), Alpine CSP (~20), la bibliothèque de mobilité (~19, chargée
seulement sur /mobilite), `mobility.page.ts` (~13). Aucun module n'est dupliqué entre lots.
Interrupteurs : classe `.k-switch` (styles.css) plutôt que la longue liste d'utilitaires.

Novembre 2026, le total était plein (349,7 / 350). Économies réelles, sans changement
visible, plutôt que relever le seuil :

| Économie                                                                                                                                                                                                                    | Total JS      | JS initial    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------- |
| Méthodes de `supabase.auth` jamais appelées (mot de passe, inscription, MFA, passkeys, SSO, Web3, serveur OAuth, liaison d'identités, `getClaims`) vidées au build : `GOTRUE_UNUSED_METHODS` dans `apps/web/vite.config.ts` | −5,8 KiB      | −5,6 KiB      |
| Implémentations web des plugins Capacitor utilisés seulement dans l'app native (photo, fichiers, partage, vibrations, écran de lancement, cycle de vie, notifications, codes-barres) : `CAPACITOR_NATIVE_ONLY_PLUGINS`      | −8,9 KiB      | 0             |
| **Résultat mesuré par le script**                                                                                                                                                                                           | 349,7 → 334,5 | 124,4 → 118,7 |

Garde-fous : le build échoue si une méthode listée disparaît de GoTrueClient (mise à jour
de supabase-js) ; `tests/unit/supabase-auth-stubs.test.ts` vérifie que l'app n'appelle
aucune de ces méthodes ; `tests/unit/capacitor-stubs.test.ts` vérifie que chaque fichier
qui utilise un de ces plugins teste `Capacitor.isNativePlatform()`. Pour réutiliser une
fonction retirée : l'enlever de la liste correspondante.

Pistes examinées et écartées : fusion automatique des petits lots
(`experimentalMinChunkSize` : le JS initial passait à 133-137 KiB), minification
terser (nouvelle dépendance), cible ES plus récente (déjà `es2022`, rien à gagner),
données (glossaire, consignes, noms français) : déjà bien compressées par gzip, gain de
quelques centaines d'octets pour beaucoup de risque.

Parcours automatique (`lib/autotest.ts`, 3,4 Ko gzip) : jusqu'à la 10.15.0, il était dans
l'app publiée, qui le chargeait et cherchait son plan à chaque ouverture. Depuis la 10.15.1,
`VITE_AUTOTEST` ne le met que dans les apps d'essai (`android-test.yml`, `ios-test.yml`).

Réglages de l'appareil : `localStorage` peut lever une erreur (navigation privée, stockage
plein). Depuis la 10.15.2, `lib/device-store.ts` s'en charge à la place d'une trentaine de
`try/catch` identiques : 0,5 Ko gzip, la place de « Coller un lien reçu ». Les fichiers de
quelques lignes vont dans le lot dont ils ont de toute façon besoin (`SMALL_COMPANIONS`).

Noms de stockage : la liste `STORAGE_KEYS` (180 noms) partait entière au démarrage, alors que
chaque écran n'en lit que quelques-uns. Depuis la 10.15.3, la construction écrit chaque nom là où il
sert (`apps/web/storage-names.ts`) : −5,9 Ko gzip au total, dont 3,3 au démarrage. Sources, essais
et serveur de développement lisent toujours la liste. Un nom changé par erreur ferait perdre une
donnée : `tests/unit/storage-names.test.ts` compare les 180 noms écrits à la liste, et refuse un
usage qui la ramènerait entière (`Object.keys(STORAGE_KEYS)`).

Place retrouvée avant la 10.17 (la 10.16.0 finissait à 6,4 Ko des 3,05 MiB et à 4,8 Ko du
total JS) : 38 Ko en tout, dont 7,5 Ko de code gzip et 2,6 Ko au démarrage. Aucun écran
retiré, aucun seuil relevé.

- **Moins de fichiers, mieux compressés.** Ce qui est toujours demandé ensemble tient dans un
  seul fichier : les stores avec les calculs d'entraînement, le cœur avec son stockage, les
  bibliothèques entre elles, le coach avec ses compagnons (`apps/web/vite.config.ts`). Un lot
  de démarrage unique ferait gagner 1,7 Ko de plus, mais une mise à jour sur deux ferait
  retélécharger le cœur (29 Ko) pour rien : il change une fois sur deux, les stores toujours.
  Aucun écran ne télécharge davantage qu'avant.
- **Dessins d'exercices.** `shortPath()` (`scripts/exercise-illustrations/kit.mjs`) écrit
  chaque segment sous sa forme la plus courte, et la largeur de trait la plus courante est
  donnée une fois pour toutes sur la racine : −25 Ko. Comparés point par point dans Chrome et
  Safari : même image. La mettre dans la feuille de style aurait gagné bien plus, mais une
  version déjà installée lirait les nouveaux fichiers sans elle et tracerait des traits fins.
- **Feuille de style.** Les outils Tailwind dont l'app ne se sert pas (`corePlugins`) et deux
  animations mortes : −0,5 Ko. On écrit `bg-kinetic-ink/50`, jamais `bg-opacity-50`.

Garde-fous : `tests/unit/bundle-budget.test.ts` et `tests/unit/app-weight.test.ts`.

Schémas d'exercices et de mobilité : jusqu'à la 10.19, 204 fichiers SVG (370 Ko), qui ne servent
plus qu'aux appareils sans 3D. Depuis la 10.20, un seul fichier, `lib/exercise-illustrations.json`
(129 Ko, 31 Ko gzip), dans une écriture courte que l'app remet en SVG au moment de montrer le
schéma (`drawIllustration`). Même image, au caractère près : la limite de tout `dist` a été
**abaissée** de 3,05 à 2,9 MiB. Copié avec les autres fichiers de la version, il marche hors ligne
sans règle à part. Il se génère (`node scripts/generate-exercise-illustrations.mjs`) et un test
vérifie qu'il est à jour.

Une partie de cette place a servi aux dessins des succès et des défis (10.17) : 31 dessins, 5,7 Ko
en clair et 2,5 Ko gzip, écrits en tracés dans le code plutôt qu'en fichiers SVG. Une image de plus
par badge demanderait 39 fichiers à la première visite, et ne prendrait pas la couleur du texte.

Décembre 2026 (système d'amis, accord explicite de l'utilisateur) : total JS relevé de
350 à 400 KiB et gabarits de 100 à 120 KiB ; tout le code des amis est dans un seul lot
à la demande (`lib-friends`, `FRIENDS_MODULES` dans `apps/web/vite.config.ts`), JS initial
+0,5 KiB seulement (120,5 → 120,9 KiB).

Décembre 2026 (Récup › Mobilité, dépassement réel) : total JS relevé de 400 à 410 KiB.
Le contenu rédigé et sourcé (lot `core-mobility`, 16,7 KiB) et la page `/mobilite`
(5,2 KiB) sont chargés à la demande ; total 381,2 → 404,0 KiB, JS initial +0,2 KiB.
Lot 2 (échauffement suggéré d'après la séance, tests d'amplitude suivis, programmes,
minutes par muscle) : relevé de 410 à 420 KiB (total 415,5 KiB ; `core-mobility`
22,4 KiB, page 10,5 KiB, toujours à la demande). JS initial 121,6 KiB : lots 1 et 2
ensemble +395 octets gzip depuis l'état d'avant Mobilité (sous la règle des +512 o) ; le
lien « Échauffement ciblé » de l'accueil est dans le gabarit, sans code.

Avant cela, le seuil du total restait 350 KiB : la marge retrouvée (environ 15 KiB) couvre plusieurs
écrans. S'il faut le relever un jour, le faire après avoir cherché des économies, avec
la raison en commentaire dans `BUDGETS` : le total compte les écrans à la demande, qui
ne ralentissent pas l'ouverture ; celle-ci reste tenue par le seuil du JS initial.

Décembre 2026 (après la 10.7.2, publiée à 5 Ko des 3 MiB) : allégé de 200 Ko, sans
changement visible et sans relever le seuil. Garde-fous dans `tests/unit/app-weight.test.ts`
et `tests/unit/latin-ext-font.test.ts`.

| Économie sur tout `dist`                                                                                                                                       | Gain   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 204 dessins d'exercices : tracés plus courts, couleurs dans la feuille de style (`lib/exercise-illustrations.css`) au lieu d'être répétées dans chaque fichier | 105 Ko |
| Police des lettres rares (« Łódź ») réduite aux langues européennes latines : `scripts/generate-latin-ext-font.sh`                                             | 65 Ko  |
| Cinq tailles d'icône qu'aucun appareil ne demandait : `scripts/generate-icons.mjs`                                                                             | 29 Ko  |

Essayé et abandonné : retirer les 37 règles CSS sans usage (0,3 Ko après compression).

L'app **Android** a sa propre limite (5 Mo, `apps.yml`) : 12 Mo jusqu'à la 10.7.2, 4 Mo
depuis que R8 retire le code jamais appelé (`docs/tests-mobiles.md`) et que l'extension
« appareil photo », jamais utilisée, est désinstallée (les photos passent par la WebView).

## QA-14 : duplications (fait en v9.57.0)

Points uniques, vérifiés par `tests/unit/qa14-duplication.test.ts` (qui échoue si une
copie locale réapparaît dans `apps/web/src`) :

- **Notifications** : `lib/notify.ts` (`notify(kind, message, duration?)`) est le seul à
  émettre `EVENT_NOTIFY`. La séance en cours (`active-session.ts`) et « Effacer les
  données » (Profil) passaient encore par un `dispatchEvent` en ligne. Les petites
  fonctions `notify` de `challenges.ts` et `strength-goals.ts` ne font que changer
  l'ordre des arguments de `toast` : gardées.
- **Copie sans proxy Alpine** : `lib/plain.ts` remplace les dix
  `JSON.parse(JSON.stringify(…))` (stockage des séances, séance en cours, Nutrition,
  Minuteurs, Mobilité, édition d'une séance passée).
- **App installée sans Capacitor** : `lib/platform.ts` (`isNativeShell()`), seule
  lecture de `window.Capacitor` (diagnostic d'authentification). Ailleurs,
  `Capacitor.isNativePlatform()` reste l'API officielle.

Ces modules sont rangés avec le démarrage (`STARTUP_SHARED_LIBS` dans
`apps/web/vite.config.ts`) : sans ça, Rollup les place dans le lot d'une page à la
demande, qui serait alors chargé au démarrage.

## QA-11 : découpage du composant Séances (fait en v9.55.0)

`apps/web/src/pages/seances.page.ts` comptait 4 593 lignes, presque toutes dans la
fabrique `seances()`. Il en compte moins de 1 800 : l'état (champs), les getters et le
cœur de la séance en cours (saisie, exercice actif, substitution, persistance,
enregistrement) restent dans la page ; les méthodes des autres thèmes sont dans 13
tranches `apps/web/src/pages/seances/*.ts` :

| Tranche               | Contenu                                                             |
| --------------------- | ------------------------------------------------------------------- |
| `context-menu.ts`     | menus contextuels (appui long), minuteur de repos                   |
| `coach-adapt.ts`      | coach transversal, « Adapter la séance ? »                          |
| `targets.ts`          | feuille « Objectif » d'un exercice                                  |
| `draft-steppers.ts`   | raccourcis +/- de la saisie                                         |
| `measure-timer.ts`    | mesure d'un exercice (durée, distance), chronomètre intégré         |
| `gym-mode.ts`         | supersets, mode salle                                               |
| `load-plan.ts`        | charge proposée (plan de progression)                               |
| `last-time.ts`        | objectifs de force, plateaux, « la dernière fois », précédent       |
| `exercise-history.ts` | feuille Historique d'un exercice, filtre par séance                 |
| `warmup.ts`           | échauffement                                                        |
| `history.ts`          | historique complet, évolution du modèle filtré                      |
| `past-sessions.ts`    | corriger une série, modifier ou ajouter une séance passée           |
| `progress.ts`         | coach, progression, affichage des séries chronométrées et supersets |
| `shared.ts`           | types, constantes et petites fonctions communs (ex-haut de la page) |

Modèle : chaque tranche exporte une interface (`XxxSlice`) dont les méthodes déclarent
`this: SeancesPage` (`SeancesPage = ReturnType<typeof seances>`), et une fabrique
`xxxSlice(records?)` étalée dans l'objet Alpine. L'interface explicite est nécessaire :
sans elle, le type de `seances()` dépendrait de lui-même. Le texte des méthodes est
inchangé, les noms publics aussi : le gabarit `seances.html` ne change pas. Les tranches
qui lisent le cache dérivé (PERF-06) le reçoivent en paramètre. L'état et les getters
restent dans la page (un getter étalé serait évalué une seule fois).

Garde-fou : `tests/unit/seances-slices.test.ts` (chaque méthode d'une tranche arrive
telle quelle sur la page, aucun doublon, page < 2 000 lignes, tranche < 600).

Gabarit (v9.58.0) : `seances.html` passe de 3 660 à moins de 1 000 lignes. Cinq blocs
sont dans `pages/seances/*.html` (mode salle, exercices de la séance, historique,
fenêtres, progression), appelés par une ligne `<!-- @include seances/xxx.html -->`.
`apps/web/page-includes.ts` les recolle au build (`compactPageHtml`) et en dev (plugin
`page-includes-dev`, rechargement quand un bloc change) : le HTML servi est le même
qu'avant. Une inclusion introuvable ou circulaire fait échouer le build. Les tests qui
lisent un gabarit passent par `tests/helpers/page-html.ts` (`pageHtml()`), qui résout les
inclusions. Garde-fou : `tests/unit/page-includes.test.ts` (blocs inclus une seule fois,
aucun orphelin, balises équilibrées, page < 1 000 lignes).

Complexité (v9.61.0) : seuil `complexity` abaissé de 35 à 30 dans `eslint.config.js`. Six
fonctions découpées en petites fonctions nommées, comportement inchangé (tests existants) :
`engine.ts` (envoi de la file : `recordPushFailure`), `planNextLoad` (`firstPlan`,
`bodyweightPlan`), `buildRecap` (`recordGain`, `milestonesIn`), `planWeek`
(`planMessages`), `buildProgressReport` (`setNotes`, `weighInNotes`) et
`renderProgressReportPdf` (`summaryStats`, `deltaColor`).

Palier suivant, 25 : douze fonctions entre 26 et 30, dont `pullPass` et la boucle
d'écriture de `SyncedStorage` (synchro : à découper avec les scénarios de
`sync-scenarios`), `saveEditedSession` (Séances), `auth-callback` `init`,
`hcToPayload`, `stallAdvice`, `constatsPerformance`, `recentRecords`,
`templateProgress`, `parseOpenFoodFactsProduct`, `drawShareCard` et `week-plan.ts`
(composant). Liste à jour : `npx eslint . --rule '{"complexity":["error",25]}'`.

## Gabarits : pages groupées (v9.99.3)

Les gabarits étaient pleins (126,7 / 127 KiB). Les pages secondaires sont émises par groupes
(`apps/web/page-groups.ts`), un fichier par groupe : 111,6 KiB. Une nouvelle page secondaire se
range dans un groupe (16 KiB au plus) ; les pages du démarrage restent seules.
`tests/e2e/page-build.spec.ts` vérifie que chaque page livrée est la même que sa source.

Examiné et écarté : dictionnaire commun de fragments (−3 KiB pour un téléchargement de plus au
premier écran), retrait des classes CSS sans usage (−0,2 KiB, dont des règles du thème clair).
