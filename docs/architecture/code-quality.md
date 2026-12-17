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

Mesure du 26/11/2026 (lignes / branches / fonctions), et seuils fixés un peu en dessous :

| Périmètre                       | Mesure             | Seuils (lignes, instructions / branches / fonctions) |
| ------------------------------- | ------------------ | ---------------------------------------------------- |
| Global                          | 85,2 / 89,0 / 90,3 | 83, 83 / 87 / 88                                     |
| `packages/core/src`             | 98,8 / 91,4 / 98,6 | 97, 97 / 89 / 97                                     |
| `packages/adapter-web/src/sync` | 89,8 / 81,9 / 85,7 | 87, 87 / 79 / 83                                     |
| `apps/web/src/lib/training`     | 96,5 / 91,2 / 96,7 | 94, 94 / 88 / 94                                     |

Règle : on remonte un seuil quand la couverture progresse. On ne le baisse jamais pour
faire passer la CI : on ajoute le test manquant.

Les pages (`apps/web/src/pages/**`) restent exclues de la couverture unitaire. Elles
sont couvertes par Playwright. La logique critique qu'elles appellent (lib/training,
synchro, core) est mesurée, elle.

## Exceptions connues

- **Pages qui importent encore `@kinetic/adapters-web`** (listées dans `eslint.config.js`) :
  - `auth-callback.page.ts` et `profile.page.ts` : client d'authentification (échange du
    code OAuth, déconnexion, suppression du compte). C'est voulu.
  - `seances.page.ts` et `photos.page.ts` : `new UuidGenerator()`. À remplacer par
    `(await getDeps()).idGen`, comme `timers.page.ts`, puis retirer ces deux fichiers
    de la liste d'exceptions ESLint.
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
≤ 420 KiB (écrans chargés à la demande compris, plus `sw.js`), gabarits de pages
(`.txt`) ≤ 120 KiB, CSS ≤ 30 KiB, tout `dist` ≤ 3 MiB. Le script affiche aussi les
10 plus gros fichiers JS : c'est par eux qu'il faut commencer quand un seuil approche.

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
autotest iOS (activé à l'exécution par un fichier déposé par la CI dans le build de
production : il doit rester), données (glossaire, consignes, noms français) : déjà
bien compressées par gzip, gain de quelques centaines d'octets pour beaucoup de risque.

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

## QA-14 : duplications (plan, non migré)

Mesure : 113 `dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_NOTIFY, …))` dans 33
fichiers, dont 13 petites fonctions locales `notify()` presque identiques. La détection
de plateforme passe surtout par `Capacitor.isNativePlatform()` de `@capacitor/core`.
C'est l'API officielle, pas une vraie duplication. Seules trois lectures de
`window['Capacitor']` (auth, stores/auth, auth-callback) la contournent, pour ne pas
charger `@capacitor/core` au démarrage.

La migration n'a pas été faite dans ce lot, pour deux raisons :

1. Le budget du JS de démarrage est presque plein (129,1 / 130 KiB gzip). Un nouveau
   module partagé entre les stores (démarrage) et des écrans à la demande peut changer le
   découpage de Rollup et ajouter un lot au démarrage. Il faut le ranger explicitement
   (`STARTUP_SHARED_LIBS` dans `apps/web/vite.config.ts`) et vérifier le budget.
2. Les fichiers concernés sont en cours de modification par d'autres chantiers
   (séances, stockage, photos).

Plan :

1. Créer `apps/web/src/lib/notify.ts` :
   `notify(kind: 'success' | 'error' | 'warning' | 'info', message: string)` et
   `notifyError(message, err)`, qui journalise puis notifie. L'ajouter à
   `STARTUP_SHARED_LIBS`.
2. Remplacer les 13 fonctions locales `notify()`, fichier par fichier. Garder les textes
   à l'identique : les tests e2e lisent les toasts.
3. Remplacer les dispatch en ligne restants, en commençant par `seances.page.ts` (environ 30).
4. `lib/platform.ts` : `isNativeShell()` (lecture de `window.Capacitor` sans importer
   `@capacitor/core`) pour les trois lectures directes.
5. Réutiliser `plain()` (lib/training/storage.ts), à exporter, à la place des
   `JSON.parse(JSON.stringify(…))` qui retirent les proxys Alpine.

À chaque étape : `node scripts/check-bundle-size.mjs` (JS initial inchangé ou en baisse)
et `pnpm e2e` sur mobile-chrome.

## QA-11 : découpage du composant Séances (plan, non fait)

`apps/web/src/pages/seances.page.ts` compte environ 3 350 lignes, dont près de 3 000
pour la fabrique `seances()` (218 méthodes). Le découpage n'est pas fait dans ce lot :
c'est le composant le plus utilisé, et seules sa logique de stockage (lib/training) et
ses parcours e2e sont couverts.

Principe : chaque tranche devient une fabrique `xxxSlice(host)` dans
`apps/web/src/pages/seances/` (ou dans `lib/training/` quand elle n'a pas de DOM).
Elle est étalée dans l'objet Alpine (`...restTimerSlice()`), avec le même nom de
propriétés, pour que le gabarit `seances.html` ne change pas. Le build CSP impose des
expressions simples dans le HTML : on garde les mêmes méthodes publiques.

Ordre proposé, du moins risqué au plus risqué, avec un test par tranche :

| #   | Tranche (sections actuelles)                                                                           | Destination                                                                               | Test à écrire avant                                       |
| --- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1   | Catégorisation musculaire (`getMuscleCategory`, complexité 33)                                         | table de correspondance dans `packages/core`                                              | unitaire, table exhaustive des catégories actuelles       |
| 2   | Affichage des séries chronométrées / supersets, records (PR)                                           | `lib/training/format.ts` (pur)                                                            | unitaire sur des séances types                            |
| 3   | Chronomètre intégré, minuteur de repos                                                                 | `seances/rest-timer.slice.ts` (s'appuie sur `lib/training/rest-timer.ts`)                 | unitaire avec horloge factice                             |
| 4   | Mode salle, menus contextuels, raccourcis +/-                                                          | `seances/gym-mode.slice.ts`, `seances/shortcuts.slice.ts`                                 | unitaire + e2e existant                                   |
| 5   | Correction d'une série et annulation (`undoSet`), édition d'une séance passée (`saveEditedSession`)    | `seances/history-edit.slice.ts`, finalisation pure dans `lib/training/session-edit.ts`    | intégration (étendre `training-session-flow.test.ts`)     |
| 6   | Séance en cours : saisie, exercice actif, substitution, forme basse, persistance, `saveCurrentSession` | `seances/current-session.slice.ts`, finalisation pure dans `lib/training/session-save.ts` | intégration (déjà en place) + e2e « terminer une séance » |
| 7   | Coach, progression, objectifs de force                                                                 | `seances/insights.slice.ts` (chargé à la demande si possible)                             | unitaire                                                  |

Ensuite, abaisser `complexity` de 35 à 25 dans `eslint.config.js`. Corriger d'abord les
trois fonctions du core qui sont au seuil (`recap.domain.ts`, `week-plan.domain.ts`,
`progress-report.domain.ts`). Les autres grandes fabriques (profil, nutrition,
progression, mensurations, `stores/vitalite.ts`) suivront le même modèle.
