# Kinetic — Blueprint produit & technique

> Ce que fait Kinetic, pourquoi, et comment c'est construit. Écrit en mai 2026 pour passer d'une
> to-do list sportive à une app complète de suivi d'entraînement ; l'état de chaque fonction
> (tableaux de la partie 2) est tenu à jour à chaque version.

---

## 1. Analyse produit

### Faiblesses d'une to-do list classique appliquée à la musculation

| #   | Problème                                                 | Impact utilisateur                   |
| --- | -------------------------------------------------------- | ------------------------------------ |
| 1   | Une "tâche" ne décrit pas une série (poids × reps × RPE) | Impossible de suivre le progrès réel |
| 2   | Pas de notion de **surcharge progressive**               | Stagnation sans alerte               |
| 3   | Aucune **récupération** modélisée (fatigue, deload)      | Plateau, blessures                   |
| 4   | Pas d'**agrégats** (volume, tonnage, PR)                 | Aucun insight à long terme           |
| 5   | Pas de **timer de repos**                                | UX friction en pleine séance         |
| 6   | Aucun **historique/graphe** par exercice                 | Pas de feedback motivant             |
| 7   | Checklist = binaire (fait / pas fait)                    | Nuance perdue (RPE, réserve)         |
| 8   | Pas de **génération automatique** de séance              | Charge cognitive haute               |

### Vision produit

> **Kinetic = un coach de poche qui pense à ta place entre les séries.**
> Offline-first, mobile-first, gamifié, data-driven — mais toujours simple
> à utiliser pieds humides avec une main dans les gants.

**Cible principale**

- 18-40 ans, salle de sport classique ou home gym
- Niveau intermédiaire (≥ 6 mois d'entraînement)
- Veut progresser sans y penser → délègue les calculs à l'app

**Cible secondaire**

- Débutants qui sortent d'un programme guidé et veulent autonomie
- Athlètes qui veulent un carnet propre, exportable, partageable

**Différenciation**

1. **Auto-progression RPE** — charge suivante suggérée à chaque série (pas juste "coche la tâche")
2. **Offline-first sérieux** — IndexedDB + outbox persistante + sync Supabase sur horloge serveur
3. **PWA native-feel** — pas besoin d'installer 200 Mo, tout tourne dans le navigateur
4. **Gamification honnête** — XP + streak, mais liée à la _qualité_ de la séance (pas juste présence)
5. **Data ownership** — export JSON/CSV en 1 clic, pas de lock-in

---

## 2. Roadmap fonctionnelle structurée

### 🧠 Suivi intelligent — _partiellement livré dans cette branche_

| Feature                                                                           | État                           | Module                                                                                                                                                                                                |
| --------------------------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tracking poids / reps / RPE                                                       | ✅ existant                    | `lib/training/types.ts`                                                                                                                                                                               |
| Historique par exercice                                                           | ✅ existant                    | stockage IDB                                                                                                                                                                                          |
| **Historique et courbe par séance d'origine**                                     | ✅ v9.30.0                     | `core/domain/session-history.domain.ts` (`sessionType`, filtres)                                                                                                                                      |
| **Muscle principal et secondaires (exos perso)**                                  | ✅ v9.31.0                     | `core/domain/exercise-muscles.domain.ts` (½ série par secondaire)                                                                                                                                     |
| **Mobilité : noms usuels et schémas animés**                                      | ✅ v9.32.0                     | `core/domain/mobility-library.domain.ts` (`alias`, `illustration`)                                                                                                                                    |
| **Apple Santé (via Raccourcis, iPhone)**                                          | ✅ v9.34.0                     | `core/domain/health-import.domain.ts`, `lib/health-shortcut.ts`                                                                                                                                       |
| **Garmin (Health Connect + API Personal)**                                        | ✅ v9.35.0                     | `core/domain/garmin-import.domain.ts`, `core/domain/hc-import.domain.ts`, `lib/garmin/`, `lib/health-connect-import.ts`                                                                               |
| **Modifier un exo perso depuis modèle/séance**                                    | ✅ v9.35.1                     | `template-editor.page.ts` (`isCustom`, `/exercices?modifier=<id>`, même id : historique gardé)                                                                                                        |
| **PR = record battu, pas égalé**                                                  | ✅ v9.35.1                     | `lib/pr-index.ts` (`prSetIndex`, `timedPrSetIndexes`) : badge sur la 1re série au nouveau max                                                                                                         |
| **« Dernière fois » du même modèle**                                              | ✅ v9.35.2                     | `lastPerformanceIndex` (core) : Préc., Dernière fois et pré-remplissage viennent de la dernière séance du modèle en cours, sinon de toutes                                                            |
| **Coach transversal : accueil et Récupération**                                   | ✅ v9.36.0                     | `core/domain/coach.domain.ts` (`coachCourt`, `coachFamilles`, `healthReference`), `components/coach-card.ts` : ligne du coach sur l'accueil, « Lecture croisée », réf. 4 sem., « Estimation Kinetic » |
| **Nutrition dans la barre du bas**                                                | ✅ v9.37.0                     | `index.html` (6 onglets), `lib/nav-motion.ts` (`isNutritionTab`), `nutrition.page.ts` (`nutritionRingsAria`, `nutritionEmptyHint`) : anneaux étiquetés, « + Ajouter un repas »                        |
| **Fil des amis : séances + records**                                              | ✅ v9.37.0                     | `lib/friends/feed.ts` (`mergeFeed`, `loadFriendRecords`), `lib/friends/feed-card.ts` : carte de l'accueil, records des amis dans /amis                                                                |
| **Nutrition : profil validé, planchers, IMC 25**                                  | ✅ v9.37.1                     | `core/domain/nutrition.domain.ts` (`toUserMeasurements`, `proteinReferenceKg`), `lib/user/nutrition.ts` : même cible à l'inscription et dans Nutrition                                                |
| **Jours locaux, import nettoyé, stores relus**                                    | ✅ v9.37.2                     | `core/domain/analytics.domain.ts` (`isoLocalDay`, `toIsoWeek`), `lib/training/import.ts` (`sanitizeSession`), `lib/store-refresh.ts`                                                                  |
| **Palier 3 : thème Cyber**                                                        | ✅ v9.37.3                     | `core/domain/xp.domain.ts` (`REWARDS`), `stores/rewards.ts` (`availableThemes`, `level` par palette)                                                                                                  |
| **Coach : dégressives, rest-pause, volume**                                       | ✅ v9.38.0                     | `core/domain/workout-sets.domain.ts` (`IntensityKind`), `load-progression.domain.ts` (`refOf`), `plateau.domain.ts` (`volume`, `intensify`)                                                           |
| **Évolution d'un modèle**                                                         | ✅ v9.39.0                     | `core/domain/template-progress.domain.ts` (`templateProgress`, `templateSummary`), `lib/line-chart.ts`, carte de Séances › Historique                                                                 |
| **Tests de mobilité au téléphone**                                                | ✅ v9.40.0                     | `core/domain/inclinometer.domain.ts` (`tiltFromVerticalDeg`, `elevationDeg`, `steadyAngle`), `romReferenceText`, `lib/motion-sensor.ts`, Récup › Mobilité › test                                      |
| **Objectif calorique recalculé (stagnation)**                                     | ✅ v9.41.0                     | `core/domain/energy-calibration.domain.ts` (`stallAdvice`), `buildNutritionPlan(m, { maintenanceKcal })`, carte de Nutrition                                                                          |
| **Viandes et poissons cuits (CIQUAL)**                                            | ✅ v9.42.0                     | `public/foods.fr.json` (versions « cuit », `aliases` des anciens noms), `loadFoodDb`                                                                                                                  |
| **Nouveautés après une mise à jour**                                              | ✅ v9.43.0                     | `core/domain/release-notes.domain.ts` (`RELEASE_NOTES`, `whatsNewDecision`), `lib/whats-new.ts`, accueil                                                                                              |
| **Consignes de mesure (Mensurations)**                                            | ✅ v9.43.0                     | `MEASURE_HINTS`, `fieldHint` (`mensurations.page.ts`), sous chaque mesure                                                                                                                             |
| **Favoris par repas (Nutrition)**                                                 | ✅ v9.44.0                     | `FavoriteFood.meals`, `toggleFavorite(…, repas)`, `favoritesUsedIn`, `inferFavoriteMeals` (`nutrition-library.domain.ts`), onglet Favoris                                                             |
| **Routine modifiable**                                                            | ✅ v9.45.0                     | `routine-tasks.domain.ts` (`routineTaskEdit`, `applyRoutineTaskEdit`, `routineRegularity`), `stores/vitalite.ts`                                                                                      |
| **Historique de mobilité**                                                        | ✅ v9.45.0                     | `mobilityWeeks`, `mobilityTotals` (`mobility.domain.ts`), `mobility.page.ts` (`?historique=1`)                                                                                                        |
| **Journée impossible à noter (Nutrition)**                                        | ✅ v9.46.0                     | `withUnloggable`, `unloggableDates` (`nutrition-history.domain.ts`), `stores/nutrition.ts` (`setDayUnloggable`)                                                                                       |
| **Plats pour repas dehors + recherche**                                           | ✅ v9.46.0                     | `apps/web/public/foods.fr.json` (298 aliments), `searchFoodDb` (`nutrition-library.domain.ts`), `foodResultHint`                                                                                      |
| **Tout Kinetic (plan de l'app)**                                                  | ✅ v9.47.0                     | `app-map.domain.ts` (`APP_MAP`, `searchAppMap`), `pages/explorer.*`                                                                                                                                   |
| **Retour vers l'écran précédent**                                                 | ✅ v9.47.0                     | `backGoesToPrevious` (`lib/nav-motion.ts`), `router.ts`                                                                                                                                               |
| **Visite guidée des fonctionnalités phares**                                      | ✅ v9.47.0                     | `TOUR_STEPS` (`first-run-tour.domain.ts`)                                                                                                                                                             |
| **Accueil personnalisable**                                                       | ✅ v9.48.0                     | `home-cards.domain.ts` (`HOME_CARDS`), `lib/home-cards.ts`, feuille de `dashboard.html`                                                                                                               |
| **Profil allégé (récompenses repliées)**                                          | ✅ v9.48.0                     | `rewardsDigest` (`profile.page.ts`), `profile.html`                                                                                                                                                   |
| **Séries par muscle et par semaine**                                              | ✅ v9.49.0                     | `weekly-volume.domain.ts` (`weeklyVolumeReport`), Progression › Volume                                                                                                                                |
| **Objectif principal modifiable**                                                 | ✅ v9.49.0                     | `goal-guide.domain.ts` (`GOAL_GUIDES`), `components/goal-card.ts`                                                                                                                                     |
| **Reprise après une pause**                                                       | ✅ v9.49.0                     | `planNextLoad` (`load-progression.domain.ts`, règles 10 et 11)                                                                                                                                        |
| **Une idée, un souci ? / comptage anonyme**                                       | ✅ v9.49.0                     | `feedback.domain.ts`, `components/feedback-card.ts`, `lib/usage-stats.ts`                                                                                                                             |
| **Suppression de compte : reconnexion récente**                                   | ✅ v9.50.0                     | `delete-account/handler.ts` (`REAUTH_MAX_AGE_SECONDS`), `lib/account.ts`                                                                                                                              |
| **Restauration fusionnée clé par clé**                                            | ✅ v9.50.0                     | `lib/backup.ts` (`restoredValue`, règles `domain-merge`)                                                                                                                                              |
| **Accueil : un compteur de séances, objectif du programme**                       | ✅ v9.51.0                     | `effectiveSessionTarget` (`goals.domain.ts`), `stores/goals.ts` (`usePlanTarget`), `dashboard.html`                                                                                                   |
| **Bilan des conseils du coach**                                                   | ✅ v9.52.0                     | `coach-outcomes.domain.ts`, `coachOnHome`, `components/coach-card.ts`, `feedback-card.ts`                                                                                                             |
| **Bilan d'entraînement 16 semaines**                                              | ✅ v9.53.0                     | `training-review.domain.ts`, `lib/training-review.ts`, Progression › Volume                                                                                                                           |
| **Tests vérifiés par TypeScript (QA-06)**                                         | ✅ v9.54.0                     | `tsconfig.tests.json`, `pnpm typecheck:tests` dans `pnpm typecheck`                                                                                                                                   |
| **Page Séances découpée (QA-11)**                                                 | ✅ v9.55.0                     | `pages/seances/*.ts`, `seances-slices.test.ts`                                                                                                                                                        |
| **Stockage plein guidé (F9q)**                                                    | ✅ v9.56.0                     | `lib/storage-space.ts`, `storage-space.test.ts`, `seances-records-perf.test.ts`                                                                                                                       |
| **Duplications retirées (QA-14)**                                                 | ✅ v9.57.0                     | `lib/notify.ts`, `lib/plain.ts`, `lib/platform.ts`, `qa14-duplication.test.ts`                                                                                                                        |
| **Gabarit Séances découpé**                                                       | ✅ v9.58.0                     | `apps/web/page-includes.ts`, `pages/seances/*.html`, `page-includes.test.ts`                                                                                                                          |
| **Bilan 16 semaines actionnable**                                                 | ✅ v9.59.0                     | `training-review.domain.ts` (`reviewActions`), `training-review-actions.test.ts`, e2e `goal-volume-feedback`                                                                                          |
| **Semaine allégée (deload)**                                                      | ✅ v9.60.0                     | `deload.domain.ts`, `deload.test.ts`, `seances-coach-adapt.test.ts`, e2e `seances-history`                                                                                                            |
| **Complexité ≤ 30**                                                               | ✅ v9.61.0                     | `eslint.config.js`, `docs/architecture/code-quality.md`                                                                                                                                               |
| **Coach : semaine plus légère sur la charge actuelle, tendance au travail total** | ✅ v9.62.0                     | `plateau.domain.ts`, `exercise-history.domain.ts`, `plateau.domain.test.ts`, `exercise-history.domain.test.ts`                                                                                        |
| **Reprise après une pause selon le rythme habituel**                              | ✅ v9.62.1                     | `load-progression.domain.ts`, `load-progression.domain.test.ts`, e2e `targets-notes`                                                                                                                  |
| **Évolution par exercice selon la mesure (volume, reps, RPE)**                    | ✅ v9.63.0                     | `template-progress.domain.ts`, `seances/history.ts`, `template-progress.domain.test.ts`, `seances-template-progress.test.ts`                                                                          |
| **Allègement (terser, gabarits compactés) et guide du site web**                  | ✅ v9.64.0                     | `vite.config.ts`, `page-template.test.ts`, `docs/ops/SITE-WEB.md`                                                                                                                                     |
| **Coach réglé sur de vraies séances (RPE 10, plage réelle, plaques des poulies)** | ✅ v9.65.0                     | `load-progression.domain.ts`, `used-loads.domain.ts`, `plateau.domain.ts`                                                                                                                             |
| **Montée à une charge bien plus lourde (6-10 reps)**                              | ✅ v9.66.0                     | `load-progression.domain.ts`, `load-progression.domain.test.ts`                                                                                                                                       |
| **Charge max disponible par exercice**                                            | ✅ v9.67.0                     | `load-progression.domain.ts` (`capToMaxKg`), `seances/load-plan.ts`, `seances-load-cap.test.ts`, e2e `load-cap`                                                                                       |
| **Volume par séance et semaine contre semaine (Historique)**                      | ✅ v9.68.0                     | `exercise-history.domain.ts`, `seances/exercise-history.ts`, `modals.html`                                                                                                                            |
| **Carte « Tes données » (synchro et sauvegarde)**                                 | ✅ v9.69.0                     | `lib/data-safety.ts`, `stores/sync.ts`, `dashboard.html`                                                                                                                                              |
| **Défi de la semaine (Amis)**                                                     | ✅ v9.70.0                     | `friends-week.domain.ts`, `lib/friends/week.ts`, `friends.html`                                                                                                                                       |
| **Réactions rapides (Amis)**                                                      | ✅ v9.71.0                     | `013_friends_reactions.sql`, `lib/friends/reactions.ts`, `FriendsRemote.ts`                                                                                                                           |
| **iPhone via le site**                                                            | ✅ v9.72.0                     | `lib/email-code.ts`, `stores/auth.ts`, `lib/pwa-install.ts`, `login.html`                                                                                                                             |
| **Démarrage de séance sans vol de focus**                                         | ✅ v9.73.0                     | `seances/shared.ts` (`_userMovedOn`), `release-notes.domain.ts` (5 versions gardées)                                                                                                                  |
| **Import Strong / Hevy rattaché au catalogue**                                    | ✅ v9.74.0                     | `lib/training/import-match.ts`, `import.ts` (`matchedExercises`), `profile.html`                                                                                                                      |
| **Aperçu de la prochaine séance**                                                 | ✅ v9.75.0                     | `seances/load-plan.ts`, `seances/modals.html`, `deload.domain.ts`                                                                                                                                     |
| **Corriger une série en un geste**                                                | ✅ v9.76.0                     | `seances/past-sessions.ts`, `seances/history.html`                                                                                                                                                    |
| **Code et contenu mesurés à part**                                                | ✅ v9.77.0                     | `vite.config.ts`, `scripts/check-bundle-size.mjs`                                                                                                                                                     |
| **Démarrage plus rapide**                                                         | ✅ v9.78.0                     | router.ts, vite.config.ts, index.html, styles.css, lib/mobile.ts, capacitor.config.ts                                                                                                                 |
| **Rien de caché en bas d'écran**                                                  | ✅ v9.79.0                     | styles/native-feel.css, seances.html, capacitor.config.ts, tests/e2e/bottom-nav-clearance.spec.ts                                                                                                     |
| **Alertes techniques**                                                            | ✅ v9.80.0                     | vite.config.ts, styles.css, tests/e2e/compositing.spec.ts, tests/e2e/chrome-issues.spec.ts                                                                                                            |
| **Parcours réels testés de bout en bout**                                         | ✅ v9.81.0                     | tests/e2e/sync-devices.spec.ts, tests/e2e/nutrition-scan.spec.ts, tests/e2e/permissions.spec.ts                                                                                                       |
| **Relecture professionnelle de la mobilité**                                      | ✅ v9.82.0                     | packages/core/src/domain/mobility-review.domain.ts, mobility-review-sheet.ts, docs/mobilite-relecture/                                                                                                |
| **Pages plus fluides**                                                            | ✅ v9.83.0                     | seances/history.html, progression.html, lib/scroll-guard.ts, router.ts, tests/e2e/dom-budget.spec.ts                                                                                                  |
| **Champs de formulaire nommés**                                                   | ✅ v9.84.0                     | `apps/web/src/pages/*.html`, `tests/unit/form-field-names.test.ts`, `tests/e2e/chrome-issues.spec.ts`                                                                                                 |
| **Fiabilité sur iPhone**                                                          | ✅ v9.85.0                     | `apps/web/src/pages/nutrition.html`, `tests/e2e/sync-devices.spec.ts`, `tests/e2e/pages.spec.ts`, `tests/e2e/nutrition-scan.spec.ts`                                                                  |
| **Retour : ferme la feuille ouverte**                                             | ✅ v9.86.0                     | Bouton Android et retour du navigateur ; la page et la saisie restent (lib/overlay-back.ts)                                                                                                           |
| Navigation en ordre                                                               | ✅ v9.87.0                     | Retour à la même hauteur, onglet toujours allumé, entraînement regroupé dans Séances                                                                                                                  |
| Profil rangé                                                                      | ✅ v9.88.0                     | Moi, Réglages, Données : chaque rubrique à une seule place                                                                                                                                            |
| Accueil et Séances rangés                                                         | ✅ v9.89.0                     | Quatre raccourcis sur l'accueil, tout l'entraînement dans Séances                                                                                                                                     |
| Mensurations repliées, pages lourdes accélérées                                   | ✅ v9.90.0                     | Saisie ouverte sur place ; Séances et Succès affichés en deux temps                                                                                                                                   |
| Poids et Nutrition allégés, navigation Safari fiabilisée                          | ✅ v9.91.0                     | Saisie sur place, repères repliés, historique toujours complet                                                                                                                                        |
| Fluidité des changements de page                                                  | ✅ v9.92.0                     | Formateurs français réutilisés (fr-format), rangées de filtres mesurées ensemble                                                                                                                      |
| Saisie protégée après une lecture ratée ou lente                                  | ✅ v9.93.0                     | Listes relues avant d'être modifiées, rien d'écrit si elles sont illisibles                                                                                                                           |
| Eau, 1RM et objectifs protégés                                                    | ✅ v9.94.0                     | Relus avant d'être enregistrés, rien d'écrit si illisibles                                                                                                                                            |
| Réglages touchés dès l'ouverture gardés                                           | ✅ v9.95.0                     | Une lecture tardive ne remplace plus la saisie                                                                                                                                                        |
| Pages longues raccourcies                                                         | ✅ v9.96.0                     | Succès 7,4 → 3,1 écrans, Mensurations 4,1 → 3,1, Tout Kinetic 3,6 → 1,1 ; détail à une touche                                                                                                         |
| Bilan, Records, Récupération                                                      | ✅ v9.97.0                     | Bilan 10,6 → 4,6 écrans, partage dès le premier ; Records 3,3 → 2,2 ; Lecture croisée : la conclusion, puis le détail                                                                                 |
| Navigation et ordre des pages                                                     | ✅ v9.98.0                     | Séances, Mobilité, Historique nutrition, Profil                                                                                                                                                       |
| Accueil et Progression dans l'ordre                                               | ✅ v9.99.0                     | Forme pas à pas, eau et routine avant la semaine, courbes remontées                                                                                                                                   |
| Avertissement de nouvelle version                                                 | ✅ v9.99.1                     | App installée par fichier ; une vérification par jour, « Plus tard » 3 jours (lib/app-update.ts)                                                                                                      |
| Protection des données de l'app installée                                         | ✅ v9.99.2                     | Serveurs autorisés (csp.ts), règles de copie Android vérifiées en émulateur, reprise au premier lancement (lib/first-launch-restore.ts)                                                               |
| Place dans l'app : pages groupées, copies du site retirées de l'app installée     | ✅ v9.99.3                     |
| Schémas des 132 exercices, départ et arrivée                                      | ✅ v9.99.4                     |
| Coach : une seule décision par exercice                                           | ✅ v9.99.5                     | Charge et alerte de stagnation décidées ensemble (exercise-decision.domain), garanties vérifiées sur des mois de séances simulées                                                                     |
| Coach du jour et récapitulatif animé                                              | ✅ v9.99.6                     | Une décision par jour, suivie par la séance ; fatigue repérée sur les charges réelles ; histoire plein écran depuis Bilan et l’accueil (20 décembre – 10 janvier)                                     |
| Fin de séance et source AltStore                                                  | ✅ v9.99.7                     | Résumé par exercice avec la prochaine charge, égal à la décision du coach ; mises à jour iPhone proposées dans AltStore                                                                               |
| Version 10                                                                        | ✅ v10.0.0                     | Une décision du jour suivie partout, fin de séance utile, année en histoire ; données des versions 9.99 gardées                                                                                       |
| Coach : effort, repos et volume selon l'exercice (Helms, consensus IUSCA)         | ✅ v10.1.0                     | effort-guide.domain                                                                                                                                                                                   |
| Nutrition : point de la semaine et vitesse du poids (Iraki, Helms)                | ✅ v10.2.0                     | nutrition-week.domain                                                                                                                                                                                 |
| Saisie en séance rapide                                                           | ✅ v10.3.0                     | Série précédente reproposée (une rep de moins après un échec), bouton fixe, « Suivant : … »                                                                                                           |
| Bilan animé sur la barre                                                          | ✅ v10.4.0                     | Un disque par statistique, chargé page après page ; un athlète la soulève, rappel des chiffres à la fin                                                                                               |
| Exercices un côté à la fois (unilatéral) ou les deux                              | ✅ v10.5.0                     | Séances, éditeur de modèle                                                                                                                                                                            |
| Choix des exercices et des aliments                                               | ✅ v10.6.0                     | Recherche tolérante, filtre par muscle, création sans quitter la séance, saisie « Pour ce que je mange »                                                                                              |
| Repas en une phrase, geste de chaque exercice                                     | ✅ v10.7.0                     | Phrase lue puis vérifiée avant l'ajout, fiche d'exécution pour les 244 exercices, remplacement par le même geste                                                                                      |
| Hors ligne dès la première visite (site)                                          | ✅ v10.7.1                     | Une version ne s'active que complète ; réseau muet : copie locale au bout de 3 s                                                                                                                      |
| Import Strong et Hevy des téléphones en français                                  | ✅ v10.7.2                     | Points-virgules, virgules décimales, « 5 févr. », durée des séances ; date illisible : ligne ignorée                                                                                                  |
| App légère                                                                        | ✅ v10.7.3                     | Android de 12 à 4 Mo (code jamais appelé retiré), site −200 Ko, mêmes fonctions                                                                                                                       |
| Exercices en 3D                                                                   | ✅ v10.8.0                     | Mannequin articulé fait pour Kinetic : 244 mouvements, matériel, muscles en couleur, pause et rotation ; le schéma si l'appareil refuse la 3D                                                         |
| Mobilité en 3D                                                                    | ✅ v10.9.0                     | 53 mouvements et 8 tests d'amplitude par le même mannequin, dans la fiche et en routine guidée ; boutons toujours à l'écran sur petit téléphone                                                       |
| Carte des muscles en 3D                                                           | ✅ v10.10.0                    | Séries ou récupération de chaque zone sur le mannequin, de face et de dos : accueil, Progression, bilan ; toucher un muscle ouvre son détail                                                          |
| Images 3D des exercices                                                           | ✅ v10.11.0                    | Le geste en petit dans les listes (choix, séance, historique, records, modèles, mobilité), les muscles de la séance du jour ; un doigt dessus ouvre la fiche                                          |
| Séances par paires, étirement et contraction                                      | ✅ v10.12.0                    | Pour chaque muscle, un exercice de chaque sorte : générateur, « Mon programme », modèles fournis ; « À compléter » dans l'éditeur                                                                     |
| Pages montrées complètes                                                          | ✅ v10.12.1                    | Titre d'abord, le reste une fois les données lues (deux secondes au plus) ; retour par glissement sur iPhone sans clignoter                                                                           |
| Mensurations : où passer le mètre, et démo dans l'app publiée                     | ✅ v10.13.0                    | Le mannequin et son ruban pour les 11 mesures ; « Voir la démo » jamais mêlée à de vraies données                                                                                                     |
| Programmes publiés en français, conseillés pour l'objectif                        | ✅ v10.14.0                    | `programs-catalog.domain.ts` : séances nommées d'après leur mouvement, un programme débutant et un intermédiaire par objectif                                                                         |
| Programme publié suivi                                                            | ✅ v10.15.0                    | `program-progress.domain.ts`, `lib/today-session.ts` : séance du jour avec ses charges, qui avancent selon ses règles ; s'arrête (v10.15.2), se reprend et se refait avec ses charges (v10.15.3)      |
| Séance et profil partagés par un lien                                             | ✅ v10.15.1                    | `share-link.domain.ts`, `lib/received-share.ts` : tout est dans le lien, sans serveur ; un lien reçu se colle aussi dans l'app (v10.15.2), et s'ouvre directement dans l'app Android (v10.15.3)       |
| Premiers jours : exemples et import sur les pages encore vides                    | ✅ v10.16.0                    | `progression.html`, `records.html`, `friends.html` : exemple encadré, chiffres inventés et dits comme tels ; `components/import-shortcut.ts` : fichier de Strong ou Hevy lu sur place                 |
| Succès et défis dessinés                                                          | ✅ v10.17.0                    | `lib/medals/` : 24 dessins pour les 39 badges, 7 pour les défis, les mêmes sur tous les téléphones ; badges verrouillés en gris lisible                                                               |
| Taille du texte du téléphone suivie sur Android                                   | ✅ v10.18.0                    | `lib/text-size.ts`, `KineticTextSizePlugin.java` : la page grandit d'un bloc, avec les mêmes règles que sur iPhone ; `lib/text-fit.ts` mesure les textes coupés sur chaque page, au plus grand        |
| Nutrition en images                                                               | ✅ v10.19.0                    | `lib/food/`, `food-picture.domain.ts` : 183 dessins générés, choisis d'après le nom de l'aliment ou du repas ; une assiette pour un nom inconnu                                                       |
| Photo de profil, montrée aux amis si on le demande                                | ✅ v10.20.0                    | `components/avatar-sheet.ts`, `lib/avatar-crop.ts` : choisie, cadrée, gardée en 256 points ; `lib/friends/photo.ts`, migration 014 : l'appareil décide, le serveur suit                               |
| Derniers emojis dessinés                                                          | ✅ v10.20.0                    | `lib/emoji/`, `lib/emoji-directive.ts` : 52 dessins générés (amis, médailles, niveaux, Bilan, Récupération) ; les données gardent l'emoji                                                             |
| Un seul logo, corail partout, widget Android compris                              | ✅ v10.21.0                    | `scripts/logo.mjs` : un seul dessin pour le site, les apps, le widget et le Play Store ; `tests/unit/logo.test.ts` lit les vraies images et refuse une autre couleur                                  |
| Compte gardé si le serveur refuse un instant de le prolonger                      | ✅ v10.21.0                    | `adapter-web` avec Supabase 2.121 : une connexion encore valable reste ouverte ; la synchronisation repart dès le retour du réseau                                                                    |
| Accueil et réactions des amis lus en entier par un lecteur d'écran                | ✅ v10.21.0                    | `dashboard.html`, `lib/friends/reactions.ts` : une carte est nommée par son contenu, une réaction dit son nombre ; `tests/e2e/a11y.spec.ts` ouvre l'accueil avec ses cartes                           |
| App en français partout, séances enregistrées inchangées                          | ✅ v10.22.0                    | `session-names.domain.ts` : un ancien nom de l'app est montré en français à la lecture, jamais réécrit ; `tests/unit/french-texts.test.ts` relit tous les textes et refuse l'anglais traduisible      |
| Définitions du glossaire lues en entier dans la liste                             | ✅ v10.22.0                    | `glossaire.html`, `components/week-plan.ts` (`shortName`) ; `tests/e2e/large-text.spec.ts` lit chaque nom de séance de 320 à 411 points                                                               |
| Série de jours : une séance, une routine de mobilité ou une tâche                 | ✅ v10.23.0                    | `streak.domain.ts`, `lib/streak.ts` : recomptée d'après les historiques, série et record acquis gardés ; `tests/e2e/streak-days.spec.ts`                                                              |
| Tâches « protéines » et « eau » d'après le journal et l'objectif de chacun        | ✅ v10.23.0                    | `lib/routine-task.ts`, `water-goal.domain.ts` : cochée et décochée par le journal du jour, jamais contre une coche à la main ; `tests/e2e/routine-auto.spec.ts`                                       |
| Dates et calories écrites partout pareil, « 1er » compris                         | ✅ v10.23.0                    | `fr-format.domain.ts` : une seule fonction par écriture ; `tests/domain/fr-format.test.ts` refuse les autres                                                                                          |
| TestFlight (compte Apple payant)                                                  | 🧪 prêt, inactif sans secrets  | `.github/workflows/testflight.yml`, `docs/testflight.md`                                                                                                                                              |
| Apple Santé direct (IPA d'essai HealthKit)                                        | 🧪 optionnelle (compte payant) | `lib/health.ts` (`healthPlatform`), `scripts/ios-health-test.mjs`                                                                                                                                     |
| Estimation e1RM (Epley)                                                           | ✅ existant                    | `lib/training/rpe.ts`                                                                                                                                                                                 |
| **Suggestion automatique de progression**                                         | ✅ **NEW**                     | `core/domain/progression.domain.ts`                                                                                                                                                                   |
| **Charte RPE→%1RM (RTS) + charge cible**                                          | ✅ **NEW**                     | `core/domain/rpe-chart.domain.ts` (branché dans `suggestProgression`)                                                                                                                                 |
| **Détection de deload (fatigue chronique)**                                       | ✅ **NEW**                     | `needsDeload()`                                                                                                                                                                                       |
| Suggestion de charge de départ (profil-aware)                                     | ✅ existant                    | `suggestStartingWeight()` (sexe/niveau/poids)                                                                                                                                                         |

### 📅 Planification avancée

| Feature                                                                  | État                                                                                        |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Poussée / Tirage / Jambes, Haut / Bas, Tout le corps, Un muscle par jour | ✅ existant (`program.domain.ts`)                                                           |
| Génération automatique depuis un split + objectifs                       | ✅ existant (`workout-generator.domain.ts`)                                                 |
| Adaptation fatigue/récupération (insert deload semaine)                  | ✅ semaine allégée proposée (v9.60), séance allégée ou repos par le coach du jour (v9.99.6) |
| Planning par jour de la semaine                                          | ✅ existant (`todayFocus()`)                                                                |

### 📊 Analytics — _livré dans cette branche_

| Feature                                         | Module                 |
| ----------------------------------------------- | ---------------------- |
| **Tonnage hebdomadaire**                        | `weeklyVolume()`       |
| **Stats par exercice** (tonnage, meilleur e1RM) | `perExerciseStats()`   |
| **Heatmap muscles**                             | `muscleDistribution()` |
| **Détection PR automatique**                    | `detectPRs()`          |
| **Score de régularité (N semaines)**            | `consistencyScore()`   |

### 🔔 Engagement

| Feature                                       | État                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| XP + niveaux (8 paliers)                      | ✅ existant                                                                          |
| Série de jours (séance, mobilité ou tâche)    | ✅ existant ; séances et mobilité comptées depuis la v10.23                          |
| **Timer de repos (vibration + notification)** | ✅ **NEW** (`lib/training/rest-timer.ts`)                                            |
| Push Web réelle (Service Worker + VAPID)      | ❌ retirée (décembre 2026) : rappels de l'application installée (`lib/reminders.ts`) |
| Objectifs hebdo (3 séances, X kg tonnage)     | ✅ existant (`goals.domain.ts` + store)                                              |

### 👤 UX

| Feature                                           | État                                  |
| ------------------------------------------------- | ------------------------------------- |
| Mobile-first, dark, minimal                       | ✅ existant                           |
| Onboarding multi-étapes                           | ✅ existant                           |
| Quick-start séance (dernière ou template du jour) | ✅ existant (quick-restart)           |
| Raccourci +1 rep / +incrément                     | ✅ existant                           |
| Timer plein écran entre séries                    | ✅ mode salle (`seances/gym-mode.ts`) |

### 🌐 Social — _livré_

| Feature                             | État                                                                                              |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| Profil public (best lifts, streaks) | ✅ amis et leurs records (v9.37) ; profil par lien, montré à l'arrivée (v10.15.1)                 |
| Défis entre amis                    | ✅ défi de la semaine, au nombre de séances (v9.70)                                               |
| Partage de template via lien        | ✅ site et app installée, exercices créés compris (v10.15.1), ouvert par l'app Android (v10.15.3) |

### 🧩 Extras différenciants — _livré_

| Feature                              | État                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------ |
| Mode offline complet                 | ✅ existant                                                              |
| Sync cloud (Supabase + RLS + outbox) | ✅ existant                                                              |
| **Export JSON / CSV des séances**    | ✅ **NEW** (`lib/training/export.ts`)                                    |
| Import depuis Strong / Hevy          | ✅ Profil › Données, et sur Progression et Records encore vides (v10.16) |
| Wearables (montres et balances)      | ✅ Health Connect, Apple Santé par Raccourcis, Garmin (v9.34, v9.35)     |

---

## 3. Architecture technique

### Stack existante (déjà solide — à garder)

```
Frontend  : Alpine.js 3 + Vite + Tailwind 3 (PWA, service worker)
Langage   : TypeScript strict (monorepo pnpm)
Storage   : IndexedDB (idb-keyval) + Supabase (Postgres, RLS)
Auth      : Supabase (magic link + OAuth Google)
Sync      : HybridStorage (IDB→cloud, outbox persistante, LWW par clé)
Tests     : Vitest (unitaires/intégration) + Playwright (E2E)
CI/CD     : GitHub Actions → Vercel (Paris CDN)
```

### Découpage des packages (clean architecture)

```
packages/core           # Pure TS — domaine, zero I/O
├── domain/             # Règles métier (xp, streak, task, nutrition, program,
│                       #                 progression ★, analytics ★)
├── ports/              # Interfaces (Storage, Clock, Notifier, IdGen)
└── usecases/           # Orchestration (complete-task, award-xp…)

packages/adapter-web    # Implémentations navigateur
├── IdbStorage          # IndexedDB
├── SystemClock         # Date.now
└── supabase/           # SupabaseStorage, HybridStorage, auth, entitlements

apps/web                # UI Alpine
├── pages/              # HTML + .page.ts par route
├── stores/             # auth, xp, vitalite, nutrition, notifications, offline
├── lib/
│   ├── training/       # types, storage, seed, rpe, calories,
│   │                   #  rest-timer ★, export ★
│   └── user/           # profil
└── router.ts           # SPA History API
```

★ = modules livrés dans cette branche.

### API design (quand on introduira un backend dédié)

> Aujourd'hui Supabase suffit (auth + Postgres RLS + storage).
> Quand un backend métier deviendra nécessaire (coach IA, fédération sociale),
> on ajoute une fonction Edge Supabase avec ces endpoints :

```
POST   /api/v1/sessions                  # Créer une séance
GET    /api/v1/sessions?from=&to=        # Historique paginé
POST   /api/v1/sessions/:id/sets         # Ajouter un set
GET    /api/v1/progression?exerciseId=   # Suggestion charge prochaine
GET    /api/v1/analytics/weekly          # Agrégats tonnage
GET    /api/v1/analytics/prs             # Records personnels
POST   /api/v1/export?format=json|csv    # Export server-side (gros historiques)
POST   /api/v1/programs/generate         # Génération split + templates
```

Contrats typés via `packages/core` (DTO = Domain types).

### Modèle de données (PostgreSQL — à ajouter)

Migration `004_training_tables.sql` (suggérée) :

```sql
create table public.workout_sessions (
  id           uuid primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  name         text not null,
  template_id  uuid,
  started_at   timestamptz not null,
  ended_at     timestamptz,
  duration_min int,
  avg_rpe      numeric(3,1),
  calories_kcal int,
  created_at   timestamptz default now()
);

create table public.workout_sets (
  id           uuid primary key,
  session_id   uuid not null references workout_sessions(id) on delete cascade,
  exercise_id  text not null,
  set_index    int  not null,
  reps         int  not null check (reps between 0 and 100),
  weight_kg    numeric(6,2) not null check (weight_kg >= 0),
  rpe          numeric(3,1) check (rpe between 6 and 10),
  performed_at timestamptz not null default now()
);

create index on workout_sessions (user_id, started_at desc);
create index on workout_sets     (session_id, set_index);
create index on workout_sets     (exercise_id, performed_at desc);

alter table workout_sessions enable row level security;
alter table workout_sets     enable row level security;

create policy "own sessions" on workout_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own sets" on workout_sets
  for all using (
    exists (select 1 from workout_sessions s
            where s.id = session_id and s.user_id = auth.uid())
  );
```

---

## 4. UI / UX

### Direction design

- **Langage visuel** — inspiré d'iOS, « nuit profonde et corail » : fond bleu nuit (`#0B0E1A`),
  cartes ardoise (`#151A2C`) au liseré discret, listes groupées à filets fins, barre d'onglets
  translucide. Mode clair équivalent (`#F4F3FA` / blanc). Tokens dans `apps/web/src/styles.css`.
- **Couleur** — un accent corail (`#FF7A66`), réservé à l'action principale et à la donnée clé ;
  quatre autres se débloquent avec les niveaux. Violet pour l'info et l'XP, turquoise pour ce qui va
  bien, ambre pour l'attention, rouge rosé pour les erreurs : une couleur, un sens. Le logo et le
  widget Android suivent la même palette. Une seule lueur, en haut de page.
- **Typographie** — San Francisco sur Apple, Inter ailleurs. Échelle iOS : grand titre 34,
  titres 28/22/20, corps 17, notes 13 ; titres en gras 700, jamais plus.
- **Densité** — gros boutons (48 px tactile mini), une action principale par écran.
- **Feedback** — confettis sur PR, vibration sur fin de repos, toast sur XP.

### Écrans clés

**Dashboard**

- XP bar + niveau (gradient purple → violet)
- Streak avec flamme animée
- "Prochaine séance" (bouton primaire plein écran)
- 3 mini-stats : volume semaine, PR du mois, score régularité

**Séance en cours**

- 1 exercice à la fois (swipe horizontal entre exos)
- Chaque set = 3 champs XXL : reps / kg / RPE
- **Suggestion IA** en dessous : "100 kg × 8 @ RPE 8" avec justification
- Bouton "⏱️ Repos 90 s" après validation d'un set → timer plein écran
- Progress bar : 3 sets sur 4 validés

**Progression**

- Onglets : Force | Volume | Muscles | Records
- **Force** : courbe e1RM par exo sélectionné
- **Volume** : bar chart tonnage / semaine
- **Muscles** : heatmap corps humain (SVG)
- **Records** : timeline des PR avec date + vidéo (phase 2)

**Profil**

- Photo + niveau + titre
- Objectifs (poids cible, date)
- **Export de données** (JSON / CSV) — un tap
- Réglages (unités kg/lbs, thème, notifs)

### Mobile-first

- Navigation bottom tab 5 items, toujours visible
- Toutes les actions destructives → confirmation dialog natif (`<dialog>`)
- `vh` bug iOS : on utilise `100dvh` + fallback `window.innerHeight`
- Safe area insets respectées (`env(safe-area-inset-bottom)`)

---

## 5. Code — exemples concrets (livrés)

### 5.1 Suggestion de progression (RPE-based autoregulation)

> **v9.29.0** — Les charges proposées suivent ton historique ; le poids visé du modèle
> n'est plus qu'un point de départ. La page Séances (pré-remplissage, coach, « Cible »,
> « Proposé · Pourquoi ? ») utilise un seul moteur : `planNextLoad`
> (`packages/core/src/domain/load-progression.domain.ts`) — double progression dans une
> fourchette de reps, série de tête (back-off ignorées), décharge après 2 séances en
> échec, jamais moins de 90 % de la dernière charge hors décharge. `suggestProgression`
> ci-dessous reste dans le domaine (testé) mais n'est plus branché sur l'interface.
>
> **v9.35.0** — Garmin : pesées, activités (avec distance), sommeil par phases, pas,
> kcal actives, FC au repos, VFC, Body Battery et stress. Deux voies qui se complètent :
> Health Connect sur Android (élargi : pesées d'autres apps, activités, cœur, calories ;
> « Autoriser les nouvelles données » pour les testeurs déjà inscrits) et la clé API
> Personal Garmin (Profil › Garmin Connect, app iPhone et Android ; clé gardée sur le
> téléphone seulement). Priorité Garmin > Health Connect > Santé, saisies à la main jamais
> remplacées, activités dédoublonnées. Récupération : lignes Body Battery et Stress moyen.
> Guide : `docs/android.md`.
>
> **v9.34.0** — Apple Santé sur iPhone par l'app Raccourcis (compte Apple gratuit) :
> « Kinetic Santé » importe pas, activité, sommeil, FC au repos, VFC, pesées et mesures de
> la montre pendant les séances (Profil, Récupération, Séances, Pesées) ; « Kinetic Pesée »
> (option) envoie les pesées saisies dans Kinetic à Santé. Liens validés et bornés, jeton à
> usage unique. Définitions : `docs/raccourcis/`. L'IPA d'essai HealthKit n'est plus publiée
> (construction à la demande pour un compte payant).
>
> **v9.33.0** — Exercice présent dans plusieurs modèles (squat en Jambes A et Jambes B) : le
> plan de charge, la décharge et la périodisation partent de l'historique du modèle en
> cours dès qu'il en a un (sinon, séance libre ou première fois : toutes les séances) ;
> « Dernière fois » affiche le nom actuel du modèle.

`packages/core/src/domain/progression.domain.ts`

```ts
import { suggestProgression, type PerformedSet } from '@kinetic/core';

const history: PerformedSet[] = [
  { reps: 8, weightKg: 100, rpe: 7, at: '2025-04-15T18:00:00Z' },
  { reps: 8, weightKg: 102.5, rpe: 8, at: '2025-04-18T18:00:00Z' },
];

const suggestion = suggestProgression({
  exerciseId: 'squat',
  targetReps: 8,
  targetRpe: 8,
  incrementKg: 2.5,
  history,
});

// suggestion.strategy        → 'increase_weight' | 'increase_reps' | 'hold' | 'deload' | 'first_time'
// suggestion.suggestedWeight → 105
// suggestion.rationale       → "RPE 7 < cible 8 avec reps ok — +2.5 kg."
// suggestion.confidence      → 0..1
```

**Règles d'autorégulation** :

1. Historique vide → `first_time`
2. 3 dernières séances RPE ≥ 9.5 + e1RM plat/négatif → `deload` (-10 %)
3. Dernier set RPE ≤ cible − 1 et reps atteintes → `increase_weight` (+incrément)
4. RPE ≈ cible mais reps manquantes → `increase_reps` (double progression)
5. Sinon → `hold`

### 5.2 Analytics — tonnage hebdomadaire

`packages/core/src/domain/analytics.domain.ts`

```ts
import { weeklyVolume, perExerciseStats, detectPRs, type AnalyticsSet } from '@kinetic/core';

const sets: AnalyticsSet[] = sessions.flatMap((sess) =>
  sess.entries.flatMap((e) =>
    e.sets.map((s) => ({
      sessionId: sess.id,
      exerciseId: e.exerciseId,
      muscles: exerciseCatalog.get(e.exerciseId)?.muscles ?? [],
      reps: s.reps,
      weightKg: s.weightKg,
      rpe: s.rpe,
      performedAt: s.performedAt,
    })),
  ),
);

const volume = weeklyVolume(sets); // → [{ isoWeek, tonnageKg, totalSets, totalReps }]
const byExo = perExerciseStats(sets); // → classé par tonnage décroissant
const prs = detectPRs(sets); // → timeline des records e1RM croissants
```

### 5.3 Rest timer avec vibration + notification

`apps/web/src/lib/training/rest-timer.ts`

```ts
import { startRestTimer, requestNotificationPermission, suggestedRestSec } from './rest-timer';

// 1. Demander la permission notif au premier tap utilisateur
await requestNotificationPermission();

// 2. Démarrer le timer après validation d'un set
const timer = startRestTimer({
  durationSec: suggestedRestSec(lastRpe), // 60 / 90 / 180 selon RPE
  onTick: (remaining) => (document.getElementById('rest')!.textContent = `${remaining}s`),
  onDone: () => playReadySound(),
  label: 'Série suivante — go !',
});

// 3. Contrôles
timer.pause();
timer.resume();
timer.skip();
timer.stop();
```

### 5.4 Export JSON / CSV

`apps/web/src/lib/training/export.ts`

```ts
import { exportAsJson, exportAsCsv } from './export';

document.getElementById('btn-export-csv')!.addEventListener('click', () => {
  exportAsCsv(allSessions, allExercises); // télécharge kinetic-export-YYYY-MM-DD.csv
});
```

### 5.5 Structure d'une séance (types déjà existants)

`apps/web/src/lib/training/types.ts`

```ts
interface WorkoutSession {
  id: WorkoutSessionId;
  name: string;
  templateId?: WorkoutTemplateId;
  startedAt: IsoDateTime;
  endedAt?: IsoDateTime;
  entries: readonly SessionExerciseEntry[];
  durationMin?: number;
  avgRpe?: number;
  caloriesKcal?: number;
}

interface SessionExerciseEntry {
  exerciseId: ExerciseId;
  sets: readonly SetEntry[];
}

interface SetEntry {
  setIndex: number;
  reps: number;
  weightKg: number;
  rpe: number; // 6..10
  performedAt: IsoDateTime;
}
```

---

## 6. Optimisation business

> **Abandonné en décembre 2026.** Kinetic est entièrement gratuit, sans offre payante ni limite.
> Cette partie est gardée pour mémoire.

### Modèle de monétisation — **Freemium + abonnement**

| Tier      | Prix                   | Ce qu'on débloque                                                                                                                          |
| --------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Free**  | 0 €                    | Tracking illimité, XP, streak, 1 programme actif, 30 jours d'historique                                                                    |
| **Pro**   | 4,99 €/mois ou 39 €/an | Historique illimité, analytics avancées (heatmap, PR timeline), IA auto-progression, export, sync cloud multi-device, programmes illimités |
| **Coach** | 19 €/mois              | Pro + partage de programmes, suivi d'élèves (5 max) — phase 3                                                                              |

**Gates naturelles** :

- L'historique > 30 j = vrai valeur ajoutée (motivation, analytics)
- L'auto-progression = la feature qui _remplace un coach_ → payant justifié
- Export = data ownership → rassure même les non-abonnés

### Leviers de rétention

1. **Streak visuel** avec rappel push si on est à H-4 du reset (engagement +30 %)
2. **PR notification** — célébration instantanée après la série, confettis + partage
3. **Bilan hebdo automatique** — email / push chaque dimanche avec 3 chiffres (tonnage, nouveau PR, streak)
4. **Challenges mensuels** — "100 pompes par jour", "squat 1× poids de corps" → badges non monétisés
5. **Onboarding < 90 s** — 3 questions (sexe / objectif / niveau) → 1ère séance proposée direct
6. **Empty states utiles** — jamais d'écran vide, toujours "commence ici"
7. **Referral** — 1 mois Pro offert pour chaque ami inscrit qui complète 3 séances

### Métriques à tracker (déjà `lib/analytics.ts`)

- D1 / D7 / D30 retention
- Séances/semaine (médiane)
- Conversion Free → Pro (cible 4-6 % à M+3)
- Churn mensuel < 5 %
- NPS in-app après 10 séances complétées

---

## 7. Prochaines étapes (priorisées)

> Ces trois phases sont closes. La suite est en tête de [`ROADMAP.md`](ROADMAP.md).

### Phase 1 — 2 semaines _(immédiat, bas risque)_

- [x] Moteur de progression RPE (`progression.domain.ts`) ← livré
- [x] Module analytics (`analytics.domain.ts`) ← livré
- [x] Rest timer + notifications ← livré
- [x] Export JSON/CSV ← livré
- [x] Brancher `suggestProgression()` dans `seances.page.ts` sous chaque exo
- [x] Écran "Progression" avec graphes — onglets Force / Volume / Muscles / Records
      (`progression.page.ts` + `progression.html`, route `/progression`, SVG natif)
- [x] Bouton "Exporter mes données" dans Profil

### Phase 2 — 1 mois

- [x] Génération automatique de templates depuis un split choisi
      (bouton "⚡ Générer" dans `program.html`, mapping muscles → exercices IDB)
- [x] Push Web réel — rappel streak local à 20h (`lib/streak-reminder.ts`,
      Notification API, planifié au démarrage, pas de VAPID requis)
- [x] Objectifs hebdomadaires (3 séances, X kg tonnage) avec XP bonus +100
      (`stores/goals.ts`, widget dashboard, reload sur `kinetic:session-saved`)
- [x] Migration SQL `004_training_tables.sql` — workout_sessions, workout_sets,
      bodyweight_entries, weekly_goals (RLS activé)
- [x] UI bodyweight refaite — hero poids, barre objectif, graphe avec grille +
      goal line, historique avec indicateurs de tendance ↑↓→

### Phase 3 — 2-3 mois

- [x] Partage de template via lien public (site ; app installée depuis la v10.15.1)
- [x] Santé : Health Connect, Apple Santé par Raccourcis, Garmin (v9.34, v9.35)
- [x] Scanner code-barres pour nutrition (OpenFoodFacts gratuit)
- Paywall + Stripe pour tier Pro : abandonné, tout est gratuit

---

## 8. Contraintes respectées

- ✅ **Simplicité** — chaque feature livrée a une API < 5 paramètres
- ✅ **Pas de gadget** — zéro IA externe facturée, tout tourne en TS pur
- ✅ **Mobile-first** — timer avec Vibration API + Notification API
- ✅ **Code production** — tests verts, TS strict, zéro dépendance ajoutée
- ✅ **Offline-first préservé** — tous les nouveaux modules sont pure functions, compatibles IDB

---

_Document vivant — à mettre à jour à chaque merge de phase._
