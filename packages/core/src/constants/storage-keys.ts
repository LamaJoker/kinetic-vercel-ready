/**
 * STORAGE_KEYS — constantes centralisées pour toutes les clés IndexedDB / Supabase.
 *
 * Pourquoi centraliser ?
 *   Les magic strings dispersées dans 8+ fichiers créent des bugs silencieux :
 *   une typo dans une clé → les données ne sont jamais lues, sans erreur visible.
 *   Un objet typé ici force une erreur TS dès la compile si une clé est mal orthographiée.
 *
 * Convention : `kinetic:<domaine>:<sous-clé>` (lowercase, séparateurs `:`)
 *
 * IMPORTANT : certaines clés (_DEBUG, _ERRORS, _COACH_GOAL, _AUTO_TEMPLATE) ciblent
 * localStorage / sessionStorage plutôt que StoragePort (IDB). Elles sont listées ici
 * pour garantir la cohérence des noms.
 */

// ─── XP & Niveaux ─────────────────────────────────────────────
export const STORAGE_KEYS = {
  // XP global
  XP: 'kinetic:xp' as const,

  // Streak
  STREAK: 'kinetic:streak' as const,

  // XP gagné par date ISO (kinetic:xp:earned:YYYY-MM-DD)
  XP_EARNED: (date: string) => `kinetic:xp:earned:${date}` as const,
  // Préfixe pour le scan de maintenance (storage-maintenance.ts)
  XP_EARNED_PREFIX: 'kinetic:xp:earned:' as const,

  // ─── Vitalité ─────────────────────────────────────────────────
  // Tâches complétées par date (kinetic:vitalite:done:YYYY-MM-DD)
  VITALITE_DONE: (date: string) => `kinetic:vitalite:done:${date}` as const,
  // Préfixe pour le scan de maintenance
  VITALITE_DONE_PREFIX: 'kinetic:vitalite:done:' as const,
  // Tâches de base (définition)
  VITALITE_TASKS: 'kinetic:vitalite:tasks' as const,
  // Tâches personnalisées créées par l'utilisateur
  VITALITE_CUSTOM_TASKS: 'kinetic:vitalite:custom-tasks' as const,
  // IDs des tâches par défaut masquées par l'utilisateur (réversible)
  VITALITE_HIDDEN_TASKS: 'kinetic:vitalite:hiddenIds' as const,
  // Date de dernière complétion par tâche à intervalle (non-quotidienne)
  VITALITE_INTERVAL_LAST_DONE: 'kinetic:vitalite:interval-last-done' as const,
  // Modifications des tâches par défaut (titre, icône, XP, priorité), par id, datées (at)
  VITALITE_TASK_EDITS: 'kinetic:vitalite:task-edits' as const,

  // ─── Nutrition ────────────────────────────────────────────────
  NUTRITION_LOG: (date: string) => `kinetic:nutrition:log:${date}` as const,
  NUTRITION_PLAN: 'kinetic:nutrition:plan' as const,
  /** Jours « impossibles à noter » : { AAAA-MM-JJ: { off, at } }, hors moyennes. */
  NUTRITION_UNLOGGABLE: 'kinetic:nutrition:unloggable' as const,
  NUTRITION_CUSTOM_FOODS: 'kinetic:nutrition:custom-foods' as const,
  /** Derniers aliments utilisés, avec leur dernière quantité (RecentFood[]). */
  NUTRITION_RECENTS: 'kinetic:nutrition:recents' as const,
  /** Aliments épinglés (FoodPer100[]). */
  NUTRITION_FAVORITES: 'kinetic:nutrition:favorites' as const,
  /** Recettes (Recipe[]) : macros calculées par portion. */
  NUTRITION_RECIPES: 'kinetic:nutrition:recipes' as const,
  /** Réglages : repas par jour, objectif de protéines par repas, rappel du soir. */
  NUTRITION_PREFS: 'kinetic:nutrition:prefs' as const,

  // ─── Entraînement ─────────────────────────────────────────────
  /** @deprecated Format historique (tableau unique). Lu uniquement pour la migration v2. */
  TRAINING_SESSIONS: 'kinetic:training:sessions' as const,
  /** Une clé par séance — évite la limite 1 MB et les conflits LWW sur tout l'historique. */
  TRAINING_SESSION: (id: string) => `kinetic:training:session:${id}` as const,
  TRAINING_SESSION_PREFIX: 'kinetic:training:session:' as const,
  TRAINING_TEMPLATES: 'kinetic:training:templates' as const,
  TRAINING_EXERCISES: 'kinetic:training:exercises' as const,
  /** Version du catalogue d'exercices stocké (cf. EXERCISE_CATALOG_VERSION), locale à l'appareil. */
  TRAINING_CATALOG_VERSION: 'kinetic:training:catalog-version' as const,
  /** Exercices créés par l'utilisateur (custom: true) : à part du catalogue, qui peut être remplacé. */
  TRAINING_CUSTOM_EXERCISES: 'kinetic:training:custom-exercises' as const,
  /** Écrans visités et leurs hauteurs (sessionStorage : « Retour » survit au rechargement). */
  NAV_MEMORY: 'kinetic:nav-memory' as const,
  /** Modèle ouvert dans l'éditeur (sessionStorage, survit au rechargement). */
  TEMPLATE_EDITOR_ID: 'kinetic:template-editor:id' as const,
  /** Séance en cours (brouillon + repos), locale à l'appareil : survit au changement d'onglet,
   *  au rechargement et à la fermeture de l'app par l'OS. Effacée à la sauvegarde ou à l'abandon. */
  TRAINING_ACTIVE_SESSION: 'kinetic:training:active-session' as const,
  /** Préréglages des minuteurs HIIT (TimerPreset[], page Minuteurs) : sauvegardés. */
  TIMER_PRESETS: 'kinetic:training:timer-presets' as const,
  /** Routines de mobilité faites (MobilityLogEntry[], Récup › Mobilité) : synchronisées. */
  MOBILITY_LOG: 'kinetic:mobility:log' as const,
  /** Tests d'amplitude saisis (RomTestEntry[], Récup › Mobilité › Tests) : synchronisés. */
  MOBILITY_ROM_TESTS: 'kinetic:mobility:rom-tests' as const,
  /** Programme de mobilité suivi ({ programId, startedAt, updatedAt }) : synchronisé (lww). */
  MOBILITY_PROGRAM: 'kinetic:mobility:program' as const,
  /** localStorage : dernier objectif filtré et version (courte / complète) de Mobilité ({ goal, version, sound }). */
  MOBILITY_PREFS: 'kinetic:mobility:prefs' as const,
  /** localStorage : « Mode salle » (grand format) de la séance en cours, '1' = actif. */
  GYM_MODE: 'kinetic:gym-mode' as const,
  /** localStorage : zone affichée et rappel (14 | 28 j) de la page Mensurations { m, r }. */
  MENS_PREFS: 'kinetic:mens-prefs' as const,
  /** localStorage : filtre et regroupement de l'historique des séances ({ filter, group }). */
  HISTORY_PREFS: 'kinetic:seances:history' as const,
  /** localStorage : filtre « Mes modèles / Tous » des listes d'exercices (Records) : 'templates' | 'all'. */
  EXERCISE_SCOPE: 'kinetic:exercises:scope' as const,
  /** localStorage : filtre par séance de l'historique / des courbes de chaque exercice ({ [exerciseId]: clé }). */
  EXERCISE_SESSION_FILTER: 'kinetic:exercises:session-filter' as const,

  /** localStorage : dernière année dont l'histoire (Bilan) a été ouverte, « 2026 ». */
  YEAR_STORY_SEEN: 'kinetic:recap:year-seen' as const,

  // ─── Programme ────────────────────────────────────────────────
  PROGRAM: 'kinetic:program' as const,
  PROGRAM_ACTIVE: 'kinetic:program:active' as const,
  PROGRAM_GENERATED_COUNT: 'kinetic:program:generatedCount' as const,
  PROGRAM_COMPLETED_DAYS: (weekKey: string) => `kinetic:program:completedDays:${weekKey}` as const,
  PROGRAM_TODO_STATUS: (dayKey: string) => `kinetic:program:todoStatus:${dayKey}` as const,
  // Clé sessionStorage : template pré-sélectionné depuis la page Programme
  PROGRAM_AUTO_TEMPLATE: 'kinetic:program:auto-template' as const,
  /**
   * Clé sessionStorage : choix fait sur l'accueil (coach du jour) pour la séance qui démarre :
   * un AdaptationChoix, ou 'semaine' (lance la semaine allégée).
   */
  DAY_CHOICE: 'kinetic:coach:day-choice' as const,
  // Clé sessionStorage : dernier lien de lancement traité (raccourcis, lib/deep-link.ts)
  DEEP_LINK_LAUNCH: 'kinetic:deep-link:launch' as const,
  /** Semaine qui s'adapte : { week, programId, moves, skipped, unavailable } (semaine en cours). */
  PROGRAM_WEEK_PLAN: 'kinetic:program:week-plan' as const,

  // ─── Objectif coach séance (localStorage) ─────────────────────
  COACH_GOAL: 'kinetic:coach-goal' as const,

  // ─── Mesures corporelles ──────────────────────────────────────
  BODYWEIGHT_ENTRIES: 'kinetic:bodyweight:entries' as const,
  BODYWEIGHT_GOAL: 'kinetic:bodyweight:goal' as const,
  /** Jour de la pesée d'où part l'objectif, quand il a changé de sens (absent : première pesée). */
  BODYWEIGHT_GOAL_SINCE: 'kinetic:bodyweight:goal-since' as const,
  MEASUREMENTS_ENTRIES: 'kinetic:measurements:entries' as const,
  MEASUREMENTS_PHOTOS: 'kinetic:measurements:photos' as const,
  MEASUREMENT_PHOTO_DATA: (id: string) => `kinetic:measurements:photo:${id}` as const,

  // ─── Profil utilisateur ───────────────────────────────────────
  USER_PROFILE: 'kinetic:userProfile' as const,
  /** Mode démo : liste des clés écrites par le jeu de données de démo (pour le retirer proprement). */
  /** sessionStorage : compte supprimé (message sur l'écran de connexion). */
  ACCOUNT_DELETED: 'kinetic:account-deleted' as const,
  DELETE_ACCOUNT_RESUME: 'kinetic:delete-account:resume' as const, // localStorage, horodatage : reconnexion demandée pour supprimer le compte (SEC-11), la feuille se rouvre au retour (30 min)
  DEMO_MANIFEST: 'kinetic:demo:manifest' as const,
  PROFILE: 'kinetic:profile' as const, // displayName et préférences UI
  /** Photo de profil recadrée (AvatarPhoto, apps/web/src/lib/avatar.ts) : à part du profil, qui s'écrit plus souvent. */
  AVATAR: 'kinetic:avatar' as const,
  STATS: 'kinetic:stats' as const, // stats agrégées en cache (totalSessions, etc.)

  // ─── Objectifs ────────────────────────────────────────────────
  GOALS: 'kinetic:goals' as const,
  GOALS_WEEKLY: 'kinetic:goals:weekly' as const,
  /** Objectifs de force (« Squat 140 kg ») : StrengthGoal[]. */
  STRENGTH_GOALS: 'kinetic:goals:strength' as const,
  /** Alertes de plateau masquées : exercice → date ISO de fin du masquage. */
  PLATEAU_DISMISSED: 'kinetic:plateau:dismissed' as const,
  /** Charge maximale disponible par exercice (haltères jusqu'à 64 kg) : exercice → kg, 0 = aucune. */
  LOAD_CAPS: 'kinetic:training:load-caps' as const,

  // ─── Forme du jour & hydratation (wellness.domain) ────────────
  /** Check-ins du matin : { 'AAAA-MM-JJ': CheckIn } (120 derniers jours). */
  WELLNESS_CHECKINS: 'kinetic:wellness:checkins' as const,
  /** Verres d'eau par jour : { 'AAAA-MM-JJ': ml[] } (60 derniers jours). */
  WELLNESS_WATER: 'kinetic:wellness:water' as const,
  /** Réglages de l'eau : { goalMl (null = d'après le poids), glassMl }. */
  WELLNESS_WATER_PREFS: 'kinetic:wellness:water-prefs' as const,
  /**
   * localStorage : choix « Adapter la séance ? » de la séance en cours
   * { sessionId, choice: AdaptationChoix, from: 'convergence' | 'declaration' }. Avant le
   * coach transversal : { sessionId, choice: 'apply' | 'keep' } (relu : alleger_10 / normal).
   */
  FORM_LIGHTEN: 'kinetic:form:lighten' as const,
  /** localStorage : semaine allégée { startedAt?, snoozedAt? } (deload.domain). */
  DELOAD_WEEK: 'kinetic:training:deload-week' as const,
  /**
   * Niveaux du coach des 30 derniers jours [{ day, niveau, at }] (phrase de persistance).
   * StoragePort, synchronisé (collection par `day`, le plus récent `at` gagne) depuis la
   * v9.36.0 ; avant : localStorage de l'appareil (même nom, relu une fois puis retiré).
   */
  COACH_HISTORY: 'kinetic:coach:history' as const,
  /** localStorage : vue de la carte des muscles ('volume' | 'recovery'). */
  MUSCLE_MAP_VIEW: 'kinetic:muscle-map:view' as const,

  // ─── Récompenses ──────────────────────────────────────────────
  REWARDS_UNLOCKED: 'kinetic:rewards:unlocked' as const,
  REWARDS_FREEZE_TOKENS: 'kinetic:rewards:freeze-tokens' as const,
  REWARDS_FREEZE_WEEK: 'kinetic:rewards:freeze-replenished-week' as const,
  REWARDS_THEME: 'kinetic:rewards:theme' as const,

  // ─── Achievements (badges débloqués par exploit) ──────────────
  ACHIEVEMENTS_UNLOCKED: 'kinetic:achievements:unlocked' as const,
  /** Défis acceptés / personnels et défis réussis (challenges.domain : ChallengeStore). */
  CHALLENGES: 'kinetic:challenges' as const,

  // ─── Préférences UI ───────────────────────────────────────────
  PREF_UNIT: 'kinetic:pref:unit' as const, // 'kg' | 'lb'

  // ─── Plate calculator ─────────────────────────────────────────
  PLATE_PREFS: 'kinetic:plate-prefs' as const,

  // ─── Séance ou profil reçus par un lien (lib/shared-link.ts) ──
  // sessionStorage, le temps d'entrer dans l'app et de répondre.
  PENDING_SHARE: 'kinetic:pending-share' as const,

  // ─── Tâches internes (usecases) ───────────────────────────────
  AWARDED_IDS: 'kinetic:awarded-ids' as const,
  COMPLETED_KEYS: 'kinetic:completed-keys' as const,
  VITALITE_LAST_RESET: 'kinetic:vitalite:last-reset' as const,
  PENDING_TASK_MUTATION: 'kinetic:pending:task-mutation' as const,

  // ─── Sync interne ─────────────────────────────────────────────
  SYNC_LAST_AT: 'kinetic:sync:last-at' as const,
  /** Curseur serveur (updated_at max reçu) — remplace SYNC_LAST_AT basé sur l'horloge client. */
  SYNC_CURSOR: 'kinetic:sync:cursor' as const,
  /** Outbox persistante des écritures non confirmées par le cloud (survit au reload). */
  SYNC_OUTBOX: 'kinetic:sync:outbox' as const,
  /**
   * Suppressions d'éléments d'une collection synchronisée : clé sœur `{ [idÉlément]: dateIso }`
   * (sync.md « Fusion par domaine »), écrite dans la même transaction que la collection.
   */
  ITEM_TOMBSTONES: (collectionKey: string) => `kinetic:deleted:${collectionKey}` as const,
  ITEM_TOMBSTONES_PREFIX: 'kinetic:deleted:' as const,
  /** sessionStorage : horodatage du dernier reload après un chunk introuvable (anti-boucle). */
  PRELOAD_RELOAD_AT: 'kinetic:preload-reload-at' as const,
  /** sessionStorage : horodatage du dernier reload après un blocage d'IndexedDB (anti-boucle). */
  STORAGE_UNRESPONSIVE_RELOAD_AT: 'kinetic:idb-unresponsive-reload-at' as const,
  SYNC_INITIAL_DONE: '_kinetic:initial-sync-done' as const,
  /** Ancienne base `keyval-store` : nom de la base par compte qui a reçu ses données (migration locale). */
  SYNC_MIGRATED_TO: 'kinetic:migrated-to' as const,
  /**
   * Ancienne base `keyval-store` utilisée en REPLI (base du compte impossible à ouvrir) :
   * clés écrites pendant le repli, par base cible. Reprises à la prochaine ouverture.
   */
  SYNC_FALLBACK_JOURNAL: 'kinetic:sync:fallback-journal' as const,
  /** localStorage : propriétaires dont l'app a tourné en repli (écritures à reprendre). */
  SYNC_FALLBACK_OWNERS: 'kinetic:sync:fallback-owners' as const,
  /**
   * localStorage : compte de la dernière session de CET appareil ({ id, email, full_name,
   * avatar_url }, jamais de jeton). Session disparue sans déconnexion volontaire → l'app
   * garde la base de ce compte (sync.md § 4.12). Effacé par la déconnexion volontaire et la
   * suppression du compte.
   */
  DEVICE_ACCOUNT: 'kinetic:device-account' as const,
  DEVICE_ID: 'kinetic:deviceId' as const,

  // ─── Rappels & Notifications ──────────────────────────────────
  NOTIFICATIONS_ENABLED: 'kinetic:notifications:enabled' as const,
  REMINDER_DATE: 'kinetic:reminder:lastDate' as const,
  REMINDER_PREFS: 'kinetic:reminder:prefs' as const, // localStorage, réglages des rappels
  BACKUP_LAST_AT: 'kinetic:backup:lastAt' as const, // localStorage, date du dernier export
  AUTO_BACKUP_LAST_AT: 'kinetic:backup:autoLastAt' as const, // localStorage, dernière sauvegarde auto (natif)
  AUTO_BACKUP_OFF: 'kinetic:backup:autoOff' as const, // localStorage, '1' = sauvegarde auto désactivée
  AUTO_BACKUP_FAILED_AT: 'kinetic:backup:autoFailedAt' as const, // localStorage, dernier échec d'écriture de la sauvegarde auto (natif)
  /** IDB (propre à l'appareil) : valeurs d'avant la dernière restauration d'une sauvegarde, pour l'annuler. */
  BACKUP_RESTORE_UNDO: 'kinetic:backup:restore-undo' as const,
  /** localStorage : stockage persistant déjà demandé au navigateur (navigator.storage.persist). */
  PERSIST_ASKED: 'kinetic:storage:persist-asked' as const,
  FIRST_SEEN_AT: 'kinetic:firstSeenAt' as const, // localStorage, premier lancement
  REST_ALERT_ASKED: 'kinetic:restAlert:asked' as const, // localStorage, permission d'alerte de repos déjà demandée
  BACKUP_REMINDED_AT: 'kinetic:backup:remindedAt' as const, // localStorage, dernier rappel de sauvegarde programmé
  APP_UPDATE: 'kinetic:app-update' as const, // localStorage, dernière version publiée connue (app installée)
  BACKUP_NUDGE_SNOOZED_UNTIL: 'kinetic:backup:nudgeSnoozedUntil' as const, // localStorage, carte « Sauvegarde » de l'accueil repoussée jusqu'à (ms)
  HEALTH_ENABLED: 'kinetic:health:enabled' as const, // localStorage, Health Connect activé
  // ─── Apple Santé via Raccourcis (health-import.domain) ───────
  /** Données Santé par jour { 'AAAA-MM-JJ': HealthDayRecord } (35 jours) : synchronisées. */
  HEALTH_DAYS: 'kinetic:health:days' as const,
  /** Énergie et FC moyenne mesurées pendant une séance { idSéance: HealthSessionMetric } : synchronisées. */
  HEALTH_SESSION_METRICS: 'kinetic:health:session-metrics' as const,
  /** Activités détaillées de Santé (HealthActivity[], 90 jours) : synchronisées. */
  HEALTH_ACTIVITIES: 'kinetic:health:activities' as const,
  /** Jours dont la pesée a été supprimée : jamais réimportée de Santé (string[]) : synchronisés. */
  HEALTH_DISMISSED_WEIGHTS: 'kinetic:health:dismissed-weights' as const,
  /** localStorage : réglages de l'iPhone { auto, sendWeights }. */
  HEALTH_SHORTCUT_PREFS: 'kinetic:health:shortcut' as const,
  /** localStorage : date ISO du dernier import réussi. */
  HEALTH_LAST_IMPORT: 'kinetic:health:last-import' as const,
  /**
   * localStorage : derniers lancements { import?, weight? : { n: jeton, at: ISO } } (liens de
   * retour ; `n` vidé une fois le retour reçu, `at` garde l'heure pour l'anti-boucle).
   */
  HEALTH_PENDING: 'kinetic:health:pending' as const,
  /** localStorage : tâches pas / sommeil décochées à la main { day, ids } (plus validées par Santé ce jour-là). */
  HEALTH_AUTO_OFF: 'kinetic:health:auto-off' as const,
  /** localStorage, propre à l'appareil : import Health Connect { lastImport?, lastAttempt? } (ISO). */
  HEALTH_HC_STATE: 'kinetic:health:hc-state' as const,
  /**
   * localStorage, propre à l'appareil, JAMAIS synchronisé ni sauvegardé : clé API Personal
   * Garmin (lib/garmin), sa date d'expiration saisie (« AAAA-MM-JJ ») et l'état de la synchro
   * { lastSync?, lastAttempt?, error?, remindedDay? }.
   */
  GARMIN_KEY: 'kinetic:garmin:key' as const,
  GARMIN_KEY_EXPIRES: 'kinetic:garmin:key-expires' as const,
  GARMIN_STATE: 'kinetic:garmin:state' as const,
  DAILY_LOG: (date: string) => `kinetic:dailyLog:${date}` as const,
  PWA_INSTALL_DISMISSED: 'kinetic:pwa:install-dismissed' as const, // localStorage, timestamp du dernier dismiss
  PROGRESS_PHOTOS: 'kinetic:progress-photos' as const, // IDB, blobs photos compressés
  ACTIVE_PROGRAM: 'kinetic:active-program' as const, // user-selected program state
  PROGRAM_ONE_RMS: 'kinetic:program:one-rms' as const, // user 1RM input for programs
  AVAILABLE_EQUIPMENT: 'kinetic:available-equipment' as const, // user inventory for substitutions
  STRENGTH_SCORE_PROFILE: 'kinetic:strength-score-profile' as const, // bw + sex pour Wilks/IPF GL/DOTS
  THEME_MODE: 'kinetic:theme-mode' as const, // 'system' | 'dark' | 'light' — defaut dark
  DISPLAY_DENSITY: 'kinetic:display-density' as const, // 'simple' | 'advanced' — defaut simple
  HAPTICS_ENABLED: 'kinetic:haptics' as const, // localStorage, '0' = vibrations coupées (défaut : actives)
  USAGE_OPT_IN: 'kinetic:usage:opt-in' as const, // localStorage, '1' : comptage anonyme des écrans activé (défaut : non)
  USAGE_SCREENS: 'kinetic:usage:screens' as const, // localStorage, UsageStats (écran → ouvertures), jamais envoyé seul
  HOME_HIDDEN_CARDS: 'kinetic:home:hidden-cards' as const, // localStorage, JSON des cartes d'accueil masquées (défaut : toutes visibles)
  HOME_TOP: 'kinetic:home:top' as const, // localStorage, hauteur (px) du haut de l'accueil la dernière fois : sa place pendant la lecture
  WAKE_LOCK_ENABLED: 'kinetic:wake-lock' as const, // localStorage, '0' = écran libre en séance (défaut : gardé allumé)
  TEXT_SIZE: 'kinetic:text-size' as const, // localStorage, 'system' | 'normal' | 'large' | 'xlarge' (défaut : system)
  FIRST_RUN_TOUR: 'kinetic:first-run-tour' as const, // localStorage, visite guidée : 'pending' | 'replay' | 'done'
  ONBOARDED_HINT: 'kinetic:onboarded-hint' as const, // localStorage, '1' : profil créé sur cet appareil (préchargement de la page d'arrivée seulement)
  WHATS_NEW_SEEN: 'kinetic:whats-new-seen' as const, // localStorage, dernière version dont les nouveautés ont été vues (« 9.43.0 »)

  // ─── Amis (docs/architecture/friends.md § 7) ───────────────────
  /**
   * localStorage : compte dont le partage avec les amis est actif sur cet appareil (id), ''
   * sinon. Seul ce drapeau est lu au démarrage : sans lui, rien n'est chargé ni appelé.
   */
  FRIENDS_ACTIVE: 'kinetic:friends:active' as const,
  /** localStorage, par compte : visibilité, dernière publication des stats, envois en attente. */
  FRIENDS_STATE: (userId: string) => `kinetic:friends:state:${userId}` as const,
  /** localStorage : code d'invitation reçu avant connexion ({ code, at }), proposé ensuite. */
  FRIENDS_PENDING_INVITE: 'kinetic:friends:invite' as const,

  // ─── Schéma IDB & Diagnostics ─────────────────────────────────
  SCHEMA_VERSION: 'kinetic:schema-version' as const,
  SCHEMA_MIGRATION_LOCK: 'kinetic:schema-migration' as const,
  AUTH_DEBUG: 'kinetic:auth-debug' as const, // localStorage, diagnostic OAuth APK
  OAUTH_PROVIDER: 'kinetic:oauth-provider' as const, // sessionStorage, fournisseur de la connexion en cours (message d'échec)
  ERRORS: 'kinetic:errors' as const, // localStorage, buffer d'erreurs runtime

  // ─── Événements DOM (CustomEvent names) ────────────────────────
  EVENT_NOTIFY: 'kinetic:notify' as const,
  EVENT_AUTH_CHANGED: 'kinetic:auth-changed' as const,
  EVENT_AUTH_READY: 'kinetic:auth-ready' as const,
  EVENT_DEPS_READY: 'kinetic:deps-ready' as const,
  EVENT_ONBOARDING_COMPLETE: 'kinetic:onboarding-complete' as const,
  EVENT_LEVELUP: 'kinetic:levelup' as const,
  EVENT_CELEBRATE: 'kinetic:celebrate' as const, // record battu, routine à 100 % (lib/celebration.ts)
  EVENT_XP_UPDATED: 'kinetic:xp-updated' as const,
  EVENT_STREAK_UPDATED: 'kinetic:streak-updated' as const,
  EVENT_SESSION_SAVED: 'kinetic:session-saved' as const,
  EVENT_SESSION_DELETED: 'kinetic:session-deleted' as const, // détail { id } (Séances › Supprimer)
  EVENT_ACTIVE_SESSION_CHANGED: 'kinetic:active-session-changed' as const, // bandeau « Séance en cours »
  EVENT_SYNC_FAILED: 'kinetic:sync-failed' as const,
  EVENT_SYNC_STATUS: 'kinetic:sync-status' as const, // état de synchro (SyncStatus), sync.md § 4.9
  EVENT_SYNC_APPLIED: 'kinetic:sync-applied' as const, // clés modifiées par la synchro ou un autre onglet
  EVENT_ROUTE_CHANGED: 'kinetic:route-changed' as const,
  EVENT_THEME_CHANGED: 'kinetic:theme-changed' as const,
  EVENT_DENSITY_CHANGED: 'kinetic:density-changed' as const,
  EVENT_PHONE_TEXT_SIZE: 'kinetic:phone-text-size' as const, // réglage Android changé (KineticTextSizePlugin.java)
  EVENT_WAKE_LOCK_CHANGED: 'kinetic:wake-lock-changed' as const, // réglage « Garder l'écran allumé en séance »
  EVENT_REFRESH: 'kinetic:refresh' as const, // tirer pour rafraîchir (lib/native-gestures.ts)
  EVENT_CHECKIN_SAVED: 'kinetic:checkin-saved' as const, // check-in du matin enregistré (components/wellness.ts)
  EVENT_HEALTH_IMPORTED: 'kinetic:health-imported' as const, // données Santé importées (lib/health-shortcut.ts)
  EVENT_HEALTH_ATTEMPT: 'kinetic:health-attempt' as const, // retour du raccourci Santé ou fin d'une synchro Garmin, réussi ou non (Profil)
  EVENT_NEW_DAY: 'kinetic:new-day' as const, // passage à minuit, application restée ouverte (main.ts)
  ERRORS_LAST_FLUSH: 'kinetic:errors:last-flush' as const, // localStorage, throttle exfiltration
} as const;

/** Type union de toutes les clés statiques (sans les fonctions) */
export type StaticStorageKey = {
  [K in keyof typeof STORAGE_KEYS]: (typeof STORAGE_KEYS)[K] extends string
    ? (typeof STORAGE_KEYS)[K]
    : never;
}[keyof typeof STORAGE_KEYS];
