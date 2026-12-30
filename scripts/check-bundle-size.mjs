#!/usr/bin/env node
/**
 * scripts/check-bundle-size.mjs
 *
 * Vérifie que les bundles de production respectent les budgets.
 * Échoue (exit 1) si un seuil est dépassé.
 *
 * Utilisation : pnpm size
 *
 * Deux budgets JS complémentaires :
 *  - « JS initial » : ce que le navigateur télécharge et exécute AVANT le premier
 *    écran = le script d'entrée + ses <link rel="modulepreload"> dans
 *    dist/index.html (le graphe statique d'imports, calculé par Vite). C'est ce
 *    qui ralentit le démarrage : budget serré.
 *  - « Total JS » : tous les chunks, y compris ceux chargés à la demande (pages,
 *    import/export, gestes…), qui restent téléchargés puis mis en cache hors-ligne.
 *    Plafond plus large, contre l'embonpoint général.
 *
 * Règle pour ajouter du code (voir aussi apps/web/src/page-components.ts) :
 *  - une page = un gabarit src/pages/<page>.html (émis en fichier .txt, hors JS)
 *    + son composant enregistré dans page-components.ts, jamais importé par main.ts ;
 *  - une fonction rare (import, export, partage, célébration…) = import() à
 *    l'endroit où elle sert, pas d'import statique depuis main.ts, un store ou
 *    lib/training/storage.ts ;
 *  - une grosse donnée de packages/core propre à un écran : l'ajouter à
 *    LAZY_CORE_MODULES (vite.config.ts), sans appel de fonction au niveau du
 *    module (ou annoté « @__PURE__ »), sinon Rollup l'importe partout. Un appel annoté
 *    garde quand même ses ARGUMENTS : envelopper le tout (`/* @__PURE__ *\/ (() => …)()`) ;
 *  - jamais `import('@kinetic/core')` ni `import('@kinetic/adapters-web')` : l'import()
 *    du point d'entrée d'un paquet garde TOUS ses exports dans le lot de démarrage
 *    (tests/unit/startup-bundle.test.ts).
 */

import { readdirSync, statSync, readFileSync } from 'node:fs';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { entryCopies } from './native-prune.mjs';
import { chunkName, isStartupChunk, STARTUP_CHUNKS } from './startup-chunks.mjs';

const DIST = join(process.cwd(), 'apps', 'web', 'dist');

// Budgets en octets (raw / gzip / brotli)
export const BUDGETS = {
  // Tout dist (police, données, gabarits…), sauf les copies de index.html propres au site :
  // l'app est installée sur le téléphone, relevé de 2 à 3 MiB ; la vitesse d'ouverture reste
  // tenue par initialJsGzip. Relevé à 3,05 MiB pour la v10.12.0, puis abaissé à 2,9 MiB pour la
  // v10.20.0 : les 204 schémas d'exercices tiennent dans un seul fichier, −241 Ko.
  totalDist: Math.round(2.9 * 1024 * 1024),
  singleJsRaw: 350 * 1024, // 350 KiB par fichier JS
  singleJsGzip: 110 * 1024, // 110 KiB gzip par fichier JS
  initialJsGzip: 130 * 1024, // 130 KiB gzip chargés avant le premier écran
  // Tout le JS, écrans chargés à la demande compris. Le démarrage est tenu par
  // initialJsGzip ; ce plafond évite seulement une dérive globale (relevé de 250 à
  // 350 KiB : les écrans à la demande sont dans l'app et ne ralentissent pas l'ouverture).
  // Avant de le relever : chercher des économies (docs/architecture/code-quality.md,
  // section « Budget des bundles »).
  // Décembre 2026 : relevé de 350 à 400 KiB (accord explicite de l'utilisateur) pour le
  // système d'amis (pages Amis / Ami, publication des résumés, client RPC, encodeur QR :
  // ~14 KiB gzip), entièrement chargé à la demande dans le lot « lib-friends » — le JS
  // initial n'a pris que +0,5 KiB. Le total était déjà à 345,4 / 350 avant cet ajout.
  // Décembre 2026 : relevé de 400 à 410 KiB (dépassement réel, relèvement modéré autorisé
  // par l'utilisateur) pour Récup › Mobilité : contenu rédigé et sourcé (53 mouvements,
  // 17 routines, 6 tests, 37 sources : lot « core-mobility », 16,7 KiB gzip) et la page
  // (/mobilite, ~5,2 KiB), tous deux chargés à la demande. Le JS initial n'a pris que
  // +0,2 KiB (onglet Récup allumé sur /mobilite). Avant cet ajout : 381,2 / 400.
  // Décembre 2026 : relevé de 410 à 420 KiB (dépassement réel : 415,1 / 410, relèvement
  // modéré autorisé par l'utilisateur) pour Mobilité lot 2 : échauffement suggéré d'après
  // la séance, tests d'amplitude suivis, programmes de plusieurs semaines, minutes par
  // muscle (lot « core-mobility » 16,7 → 22,4 KiB, page /mobilite 5,2 → 10,5 KiB), tout
  // chargé à la demande. JS initial : lots 1 et 2 ensemble +395 octets gzip depuis l'état
  // d'avant Mobilité (sous la règle des +512 o : onglet Récup, imports partagés de
  // lib-training) ; le lien de l'accueil est dans le gabarit, sans code.
  // Décembre 2026 : relevé de 420 à 421 KiB (dépassement réel : 420,3 / 420, relèvement
  // modéré autorisé par l'utilisateur pour une limite dépassée) pour les correctifs de
  // relecture du lot 2 « séance d'origine » : légende et filtre des courbes de Séances
  // (seances.page +0,19 KiB), évolution « Toutes » sans fausse baisse et segments limités
  // aux séances qui ont une courbe (progression.page +0,14 KiB), dates en jours calendaires
  // (records.page +0,04 KiB). Le lot 2 avait déjà retiré ~0,4 KiB de code mort pour tenir
  // dans 420 (45 octets de marge avant ces correctifs). JS initial inchangé (120,9 KiB).
  // Décembre 2026 : relevé de 421 à 422 KiB (dépassement réel : 421,9 / 421 ; avant le lot :
  // 420,8) pour Mobilité « vrais exos » (v9.32.0) : +1 151 octets gzip, tous hors démarrage —
  // 48 noms usuels et 35 schémas déclarés (core-mobility +665), schéma, nom usuel et miroir
  // dans la page /mobilite (+186), loadIllustration partagé entre Séances et Mobilité donc
  // sorti dans son propre lot (+119 net), liste de précache du service worker pour les 28
  // nouveaux schémas (+238, vite.config intouché). Économies cherchées : déclarer les schémas
  // par une liste d'identifiants ne gagnait que 26 octets. JS initial : +0,1 KiB (121,0).
  // Décembre 2026 : relevé de 422 à 423 KiB (dépassement réel : 422,4 / 422 ; avant le lot :
  // 422,0, soit 0 octet de marge) pour l'essai Apple Santé (v9.33.0, lot 5A) : +386 octets
  // gzip — lib/health.ts dans le lot « stores » (+255 : plateforme iPhone gardée par
  // isPluginAvailable, masse grasse en fraction, union des phases de sommeil de plusieurs
  // sources), libellé et messages Apple Santé du Profil (profile.page +142). Le module
  // santé est importé par le store vitalite au démarrage : le déplacer dans un lot à la
  // demande n'aurait rien retiré du total. Aucun code mort trouvé à retirer (les exports
  // non utilisés par l'app sont déjà éliminés au build). JS initial : +0,26 KiB (121,2).
  // Décembre 2026 : relevé de 423 à 433 KiB (dépassement réel : 431,9 / 423 ; avant le lot :
  // 422,7) pour Apple Santé via Raccourcis, lot A (v9.34.0) : +9 466 octets gzip, tous hors
  // démarrage sauf 499 — lot « core-health-import » (+5 308 : lecture et bornes du lien de
  // retour, jeton de lancement, x-callback-url, dates ISO, sommeil par nuit, pesées,
  // rattachement aux séances, import idempotent), lib/health-shortcut (+2 586 : lancement,
  // import groupé, retours erreur / annulation, import auto, tâches décochées à la main),
  // page Poids (+406 : relecture après import, libellé « (Santé) »), démo (+294),
  // shortcut-actions (+228), règles de synchro (+163), sauvegarde (+85). Bornes du poids et
  // de la masse grasse reprises de la saisie (aucune table dupliquée). JS initial : +499
  // octets (121,7 : clés de stockage, garde iPhone de la routine, liens de retour masqués
  // dans le journal de debug). Marge laissée : ~1 KiB ; le lot B devra relever encore.
  // Décembre 2026 : relevé de 433 à 437 KiB (dépassement réel : 436,4 / 433 ; avant le lot :
  // 431,9) pour Apple Santé via Raccourcis, lot B (interface) : +4 570 octets gzip, tous hors
  // démarrage sauf 38 — lot « core-health-import » (≈ +1,3 KiB : tendances FC repos / VFC bornées,
  // conseil de récupération, mini-barres, journal Activités, état du dernier import), cartes
  // Récupération (health-vitals, ≈ +1,2 KiB, à la demande), section Profil et guide
  // (health-shortcuts, +943 o, iPhone seulement), hôte des cartes (wellness ≈ +0,2 KiB), mesures de
  // la montre dans Séances (health-session dans le lot de l'historique ≈ +0,2 KiB, seances.page
  // ≈ +0,2 KiB), 2e retour du même lancement ignoré (health-shortcut ≈ +0,1 KiB). JS initial :
  // +38 octets (121,8 : deux entrées de LAZY_COMPONENTS). Gabarits : +1,9 KiB (118,9 / 120,
  // non relevé : le guide in-app reste court, le détail est dans docs/iphone.md).
  // Décembre 2026 : relevé de 437 à 438 KiB (dépassement réel : 447 522 o pour 447 488, soit
  // 34 octets de trop après allègement ; avant : 436,4 KiB) pour les correctifs des relectures
  // du lot B, ≈ +0,6 KiB, tous hors démarrage : Profil (health-shortcuts 943 → 1 140 o :
  // copie de l'adresse de retour, contrôle « rien renvoyé » app restée ouverte, « Dernier
  // essai : échoué »), retour du raccourci (health-shortcut ≈ +0,2 KiB : message « code n »,
  // échec retenu, activités comptées), « core-health-import » (≈ +0,2 KiB : activités datées
  // et dédoublonnées, mesure liée au début de la séance, conseil arrondi comme le chiffre
  // affiché), Séances (≈ +0,1 KiB : relecture après un import). Un bouton « raccourci tout
  // fait » (lien iCloud pas encore publié) a été retiré et le composant du Profil allégé
  // (≈ −0,1 KiB) pour rester sobre. En échange, l'import ne télécharge plus le lot de
  // l'historique des séances (−2,4 KiB par import, non compté ici : bornes des séances en
  // deux tables, avec un test d'égalité).
  // JS initial inchangé (121,8). Gabarits : 119,2 / 120 (non relevé).
  // Décembre 2026 : relevé de 438 à 439 KiB (dépassement réel : 448 607 o pour 448 512, soit
  // 95 octets de trop après allègement ; avant les correctifs : 448 368 o) pour les correctifs
  // des relectures du lot C (envoi des pesées à Santé), ≈ +240 o, tous hors démarrage :
  // pas d'import automatique juste après un envoi (un seul passage par Raccourcis), IPA
  // d'essai sans accès HealthKit qui passe par le raccourci, « Dernier import » inchangé
  // quand Santé n'a rien donné, copie de l'adresse de « Kinetic Pesée », messages plus
  // clairs (accès à Santé, raccourci trop ancien, « installe d'abord le raccourci »). Le
  // contrôle des délais a été mis en commun (−90 o). JS initial inchangé (121,8).
  // Gabarits : 122 716 / 122 880 o (non relevé).
  // Décembre 2026 : relevé de 439 à 443 KiB (dépassement réel : 453 208 o pour 449 536 ;
  // avant le lot : 448 607 o, soit 929 o de marge) pour Garmin, lot G1 (Health Connect élargi,
  // Android) : +4 601 o gzip, tous hors démarrage sauf 265 — lot « core-health-import »
  // (7,00 → 8,53 KiB : lecture bornée des réponses Health Connect, pesées de Kinetic
  // ignorées, priorité garmin > hc > sante pour les jours, pesées, mesures de séance et
  // activités, dédoublonnage des activités, km), lib/device-health + health-connect-import
  // (+1,86 KiB, Android seulement : lectures isolées, fenêtres des séances, permissions sans
  // feuille, anti-boucle, verrou), lib/health-store (+0,71 KiB, écriture commune sortie de
  // health-shortcut qui perd 0,32 KiB), Profil (+0,46 KiB : « Autoriser les nouvelles
  // données », « Importer maintenant »), Pesées (+0,09 KiB : source affichée). Économies :
  // l'orchestrateur et l'import Health Connect partagent un lot, la table des sources sert
  // aux trois sources, aucune table de bornes dupliquée. JS initial : +265 o (122,0 : garde
  // de 2 h, permissions Android, clé d'état). Gabarits : 122 771 / 122 880 o (non relevé).
  // Le lot G2 (API Garmin) devra relever encore (~ +4 KiB estimés).
  // Puis relevé de 443 à 444 KiB (dépassement réel : 453 947 o pour 453 632) par les
  // correctifs des relectures du lot G1 : +738 o gzip, tous hors démarrage — guide « Relier
  // ta montre Garmin » (texte dans profile.page, ~ +200 o, pour ne pas dépasser les
  // gabarits : 122 875 / 122 880 o), totaux par jour justes au changement d'heure
  // (dayRanges), panne totale distinguée d'un Health Connect vide, message d'un toucher
  // pendant un import automatique, FC des activités et des séances gardée d'un import à
  // l'autre, « Ouvrir Health Connect » / « Import en cours… », « Dernier import » relu après
  // un import automatique. Économies : guide en un seul
  // x-text (−50 o de gabarit), import du Profil mis en commun (−16 o), chevron retiré.
  // Décembre 2026 : relevé de 444 à 451 KiB (dépassement réel : 461 287 o pour 454 656 ;
  // avant le lot : 453 947 o) pour Garmin, lot G2 (API Personal Garmin, v9.35.0) : +7 340 o
  // gzip, tous hors démarrage sauf 211 — lot « core-health-import » (+2 657 : lecture bornée
  // des réponses Garmin en liste blanche de champs, heures GMT sans « Z », nuits par jour de
  // réveil, pesées en g ou kg, FC de séance depuis la FC de la journée, fenêtre de 28 jours,
  // chemins en liste blanche, expiration de la clé, Body Battery / stress / « /100 »),
  // lib/garmin (sync.js +2 234 : échange de la clé, jeton en mémoire, nouvel échange sur
  // 401, codes d'erreur sans message natif, lectures séquentielles, état de l'appareil,
  // rappel d'expiration), section du Profil (garmin-connect +1 452, app seulement),
  // device-health (+276 : Garmin après Health Connect, une source à la main), health-store
  // (+246 : pas et sommeil du jour relus pour la routine, sortis de health-shortcut −62),
  // Récupération (health-vitals +117 : lignes Body Battery et Stress moyen), Profil
  // (profile.page +78), démo (+18), lot partagé page-achievements (+78). Économies : un seul appel
  // « dailysummaries » au lieu de 4 points d'accès, guide court (détail dans
  // docs/android.md), textes de la section mis dans le composant pour les gabarits, import
  // direct de la synchro dans le composant (−185 o de table d'imports), aucune table de
  // bornes dupliquée. JS initial : +211 o (stores, kinetic-core ; 122,2 KiB, +476 o depuis la
  // v9.34 : garde Garmin du démarrage, repli de la routine sur HEALTH_DAYS, clés de l'appareil).
  // Puis relevé de 451 à 452 KiB (dépassement réel : 461 991 o pour 461 824, soit 167 o de
  // trop après allègement ; avant : 461 287 o) par les correctifs des relectures du lot G2 :
  // +704 o gzip, tous hors démarrage — section Garmin du Profil (garmin-connect 1 452 →
  // 1 675 o : « Remplacer la clé », champ réaffiché pour une clé refusée ou expirée, « Colle
  // d'abord ta clé », date confirmée, guide plus clair, Profil relu à la fin de chaque
  // synchro), lib/garmin (arrêt au premier échec réseau / 429, 403 d'un GET ≠ clé refusée,
  // tout 4xx de l'échange = clé refusée, synchro « partial » visible, rappel quotidien d'une
  // clé refusée, garde de 2 h même clé expirée), core-health-import (kcal actives
  // `calories − bmrCalories`, pesées datées par calendarDate), device-health (toucher d'une
  // autre source relancé après l'import en cours), Profil (clé Garmin effacée avec
  // l'appareil ou le compte), Récupération (barres de 0 à 100). Économies (−383 o de JS) :
  // lien direct vers connect.garmin.com au lieu du plugin Browser, présentation et aide de
  // la date dans le gabarit. JS initial inchangé. Gabarits : 123 413 / 123 904 o (non relevé).
  // Puis relevé de 452 à 453 KiB (dépassement réel en CI : « Production Build » du commit
  // 76a506a à 452,0 KiB, au-dessus de 462 848 o ; la CI compte ~300 o de plus qu'en local,
  // métadonnées de build). Cause : moteur du coach transversal lot 1 (VFC par source
  // `hrvBy`, `formScoreWithoutSleep`, marque `sleepFrom`, 63 jours de santé) puis la
  // « dernière fois » du même modèle (v9.35.2, `lastPerformanceIndex`, ≈ +220 o). En local :
  // 462 761 o. Relèvement accordé pour le coach (jusqu'à ~459 KiB) ; seul 1 KiB est pris.
  // Décembre 2026 : relevé de 453 à 459 KiB, plafond accordé pour le coach transversal, pour
  // le lot 2 (carte « Adapter la séance ? » de Séances). Mesuré en local : 473 811 o (avant
  // le lot : 462 761 o), soit +11 050 o gzip, tous hors démarrage — « core-coach » +10 069 o
  // (moteur et textes du lot 1, jusque-là importés par aucun écran, ≈ 9 300 ; feuille
  // « Pourquoi ? » ≈ 770), lib/coach +843 (lecture des données du jour), seances.page +101.
  // Économies : bandeau « Deload recommandé », note de périodisation et carte « Forme basse »
  // retirés avec leur code (kinetic-core −127, stores −19 ; JS initial −145 o). Le mesuré
  // dépassait encore ce plafond de 3 795 o : relevé à 470 KiB (accord explicite de
  // l'utilisateur, décembre 2026) pour les lots 2 et 3 du coach, avec ~300 o d'écart CI.
  // Puis relevé de 470 à 474 KiB (accord explicite de l'utilisateur, décembre 2026) pour
  // l'« Évolution du modèle » (v9.39.0, demande d'un bêta-testeur) : dépassement réel de
  // 2 605 o (483 885 o en local) — core-template-progress ≈ 1 000 o (calcul force / volume /
  // reps / RPE, bilan), lib/line-chart (courbe partagée avec Progression), seances.page
  // (carte, menu « Évolution »). Marge gardée pour l'écart CI (~300 o).
  // Puis relevé de 474 à 478 KiB (signalé à l'utilisateur avec la livraison) pour la mesure
  // au téléphone des tests de mobilité (v9.40.0) : dépassement réel de 1 572 o (486 948 o en
  // local) — deux tests en degrés avec protocole, repères et 5 sources vérifiées
  // (core-mobility), inclinomètre pur (accéléromètre, valeur stable), lib/motion-sensor et
  // mobility.page (mesure guidée). Tout hors démarrage ; marge pour l'écart CI (~300 o).
  // Puis relevé de 478 à 482 KiB (signalé à l'utilisateur avec la livraison) pour les
  // « Nouveautés » après une mise à jour et les consignes de Mensurations (v9.43.0, demande
  // de l'utilisateur) : dépassement réel d'environ 1,9 KiB — core-release-notes (notes des
  // versions, décision d'affichage), lib/whats-new (feuille), consignes par mesure
  // (mensurations.page). Tout hors démarrage (JS initial inchangé) ; marge pour l'écart CI.
  // Puis relevé de 482 à 486 KiB (signalé à l'utilisateur avec la livraison) pour la routine
  // modifiable et l'historique de mobilité (v9.45.0, demande de l'utilisateur) : dépassement
  // réel d'environ 2 KiB (484,0 KiB en local) — core-routine-tasks (édition, régularité),
  // semaines et totaux de mobilité (core-mobility), feuille d'édition (stores/vitalite),
  // écran Historique et courbe des tests (mobility.page). Tout hors démarrage ; marge CI.
  // Puis relevé de 486 à 491 KiB (signalé à l'utilisateur avec la livraison) pour la
  // navigation (v9.47.0, demande de l'utilisateur) : dépassement réel de 2,6 KiB (488,6 KiB
  // en local) — plan de l'app « Tout Kinetic » (core-app-map, textes et synonymes de 22
  // fonctionnalités), page explorer, visite guidée réécrite (10 étapes) et v9.46.0 (journée
  // impossible à noter, recherche d'aliments). Tout hors démarrage ; marge pour l'écart CI.
  // Puis relevé de 491 à 500 KiB (signalé à l'utilisateur avec la livraison) pour les
  // chantiers 1 à 9 (v9.49.0, demande de l'utilisateur) : dépassement réel de 6 KiB (497,0 KiB
  // en local) — séries par muscle et par semaine (core weekly-volume, Progression › Volume),
  // objectif principal modifiable (goal-guide, carte Profil, badges Programme/Programmes),
  // reprise après une pause (load-progression), « Une idée, un souci ? » et comptage anonyme
  // (feedback, usage-stats). Tout hors démarrage (JS initial 125,9 KiB inchangé à 0,3 près),
  // aucun gain sûr trouvé ailleurs (pnpm size:why) ; marge pour l'écart CI.
  // Puis relevé de 500 à 504 KiB (signalé à l'utilisateur avec la livraison) pour la v9.52.0
  // (demande de l'utilisateur : mesurer si les conseils du coach servent) : dépassement réel
  // de 0,6 KiB (500,6 KiB en local) — bilan des conseils (core coach-outcomes, dans le lot du
  // coach à la demande), carte Récupération et retour anonyme. Hors démarrage ; marge CI.
  // Puis relevé de 504 à 508 KiB (signalé à l'utilisateur avec la livraison) pour la v9.53.0
  // (demande de l'utilisateur : fiabiliser les recommandations d'entraînement) : dépassement
  // réel de 0,4 KiB (504,4 KiB en local) — bilan 16 semaines (core training-review, lot de
  // Progression à la demande : stagnation durable, charges proposées rejouées, volume ×
  // progrès). JS initial inchangé (126,1 KiB) ; marge pour l'écart CI.
  // Puis relevé de 508 à 512 KiB (signalé à l'utilisateur avec la livraison) pour la v9.61.0
  // (« je te laisse faire pour le reste ») : dépassement réel de 0,3 KiB (508,3 KiB en
  // local) — bilan 16 semaines actionnable (v9.59.0), semaine allégée (v9.60.0, lot de
  // Séances) et découpage de six fonctions pour le seuil de complexité 30 (v9.61.0).
  // Tout hors démarrage : JS initial inchangé (126,6 KiB) ; marge pour l'écart CI.
  // Décembre 2026 (v10.6.0) : relevé de 512 à 520 KiB (dépassement réel : 515,7 / 512) pour
  // le choix d'exercice commun (recherche tolérante, filtres, création sur place) et la
  // recherche d'aliments de marque, chargés à la demande. Allégé d'abord : noms français et
  // liste des schémas sortis du code (lots « data-… »), JSON compactés, SVG −24 %.
  // Puis relevé de 520 à 524 KiB (signalé à l'utilisateur avec la livraison) pour la v10.8.0
  // (sa demande : exercices animés en 3D) : dépassement réel de 0,6 KiB (520,6) — moteur 3D
  // écrit pour Kinetic, sans bibliothèque (8,8 KiB), chargé seulement quand on ouvre une fiche.
  // JS initial inchangé (123,7 KiB). Corps et mouvements (150 Ko) : dans le total de dist.
  // Puis relevé de 524 à 530 KiB (signalé à l'utilisateur avec la livraison) pour la v10.12.0
  // (sa demande : séances avec un exercice en étirement et un en contraction par muscle, écrans
  // Programmes) : dépassement réel de 5,6 KiB (529,6), tout à la demande. JS initial allégé
  // (123,7 → 122,7 KiB).
  // Puis relevé de 530 à 538 KiB (signalé à l'utilisateur avec la livraison) pour la v10.15.0
  // (sa demande : lancer la séance du programme suivi avec ses charges, Madcow et nSuns comme
  // les originaux) : dépassement réel de 6,4 KiB (536,4), tout à la demande : progression des
  // cinq programmes (4,3 KiB), leur page (1,5), Séances et le reste. JS initial inchangé (123,0).
  totalJsGzip: 538 * 1024,
  // Gabarits de pages (.txt) : relevé de 100 à 120 KiB en décembre 2026 (accord explicite
  // de l'utilisateur) pour les pages Amis / Ami et la section « Amis et partage » du Profil
  // (~6,6 KiB gzip) ; téléchargés à l'affichage, hors démarrage. Avant : 98,6 / 100.
  // Puis relevé de 120 à 121 KiB pour Garmin, lot G2 (dépassement réel : 123 226 o pour
  // 122 880 ; avant le lot : 122 875 o, soit 5 o de marge) : section « Garmin Connect » du
  // Profil (+374 o : champ de clé masqué, date d'expiration, « Enregistrer », « Synchroniser
  // maintenant », « Supprimer la clé », guide repliable), Récupération −23 o (lignes de la
  // carte en x-for). Après allègement : textes (web, confidentialité, guide) et alertes
  // fusionnées passés dans le JS (−92 o).
  // Puis relevé de 121 à 122 KiB (accord explicite de l'utilisateur, décembre 2026) pour la
  // carte « Évolution » de Séances › Historique (dépassement réel : 124 073 o pour 123 904) :
  // titre, mesures, bilan, courbe, périodes et détail par exercice, en x-for.
  // Puis relevé de 122 à 124 KiB (signalé à l'utilisateur avec la livraison) pour la v9.45.0
  // (dépassement réel : 122,7 KiB) : feuille « Modifier la tâche » et carte « Régularité »
  // (Récupération › Routine), écran « Historique et progrès » et courbe des tests (Mobilité).
  // Puis relevé de 124 à 126 KiB (signalé à l'utilisateur avec la livraison) pour la v9.47.0
  // (dépassement réel : 124,2 KiB) : page « Tout Kinetic » (recherche, sections en x-for),
  // bouton d'accès en haut de l'accueil, ligne du Profil, tuile Mobilité de l'accueil.
  // Puis relevé de 126 à 127 KiB (signalé à l'utilisateur avec la livraison) pour la v9.52.0
  // (dépassement réel : 126,2 KiB) : « Bilan des conseils » de Récupération › Lecture croisée,
  // case « Joindre le bilan du coach » du retour (Profil), reconnexion avant suppression.
  totalTemplatesGzip: 127 * 1024,
  // Contenu rédigé (lots `data-…`, voir CONTENT_CORE_CHUNKS dans vite.config.ts) : mouvements
  // et routines de Mobilité, glossaire, consignes d'exécution. Sorti du « Total JS » en
  // décembre 2026 (v9.77.0, accord explicite de l'utilisateur) pour que ce budget ne mesure
  // plus que du code : 26,3 KiB mesurés au découpage (code : 506,0 → 480,1 KiB). Marge pour
  // de nouvelles routines ou fiches. Toujours à la demande (vérifié ci-dessous : un lot de
  // contenu dans le JS initial fait échouer l'audit).
  // Puis relevé de 32 à 52 KiB (signalé à l'utilisateur avec la livraison) pour la v10.19.0
  // (dépassement réel : 51,4 KiB) : une image par famille d'aliments et par repas, 183 dessins
  // (12,2 KiB) et les mots qui les choisissent, marques comprises (6,7 KiB). Ce lot n'est chargé
  // qu'avec les pages Nutrition. La base d'aliments livrée perd deux champs jamais lus (−1,9 Ko
  // gzip).
  // Puis relevé de 52 à 58 KiB (signalé à l'utilisateur avec la livraison) pour la v10.20.0
  // (dépassement réel : 57,7 KiB) : 52 dessins à la place des derniers emojis (amis, récompenses
  // de niveau, Bilan, tâches de Vitalité), lus à la première page qui en montre un.
  contentJsGzip: 58 * 1024,
  // Tout le CSS. Relevé de 30 à 31 KiB (signalé à l'utilisateur avec la livraison) pour la
  // v10.4.0 (dépassement réel : 30,7 KiB) : barre et disques animés du bilan en histoire.
  // Ces règles sont dans le CSS de la page Bilan, chargé seulement quand on l'ouvre.
  totalCssGzip: 31 * 1024,
};

/**
 * Lot de contenu rédigé (`static/chunks/data-<nom>-<hash>.js`), mesuré à part du code.
 * @param {string} rel chemin relatif à dist
 */
export function isContentChunk(rel) {
  return /(^|\/)data-[a-z0-9-]+-[\w-]{8}\.js$/.test(rel);
}

/**
 * Fichiers JS du chargement initial, d'après dist/index.html : script(s) module
 * d'entrée + modulepreload. Chemins relatifs à dist (sans « / » initial).
 * @param {string} indexHtml
 * @returns {string[]}
 */
export function initialJsFiles(indexHtml) {
  const files = new Set();
  for (const tag of indexHtml.match(/<(script|link)\b[^>]*>/g) ?? []) {
    const isEntry = /^<script/.test(tag) && /type="module"/.test(tag);
    const isPreload = /^<link/.test(tag) && /rel="modulepreload"/.test(tag);
    if (!isEntry && !isPreload) continue;
    const url = tag.match(/(?:src|href)="([^"]+\.js)"/)?.[1];
    if (url && !/^(https?:)?\/\//.test(url)) files.add(url.replace(/^\//, ''));
  }
  return [...files];
}

/**
 * Lots chargés au démarrage sans y être attendus. Cause habituelle : un calcul au niveau d'un
 * module à la demande (`Array.from`, `new Set(….split(' '))`…), que Rollup doit alors exécuter
 * partout où le paquet est importé. Le budget seul ne le voit pas tant qu'il reste de la marge.
 * @param {string[]} files sortie d'initialJsFiles
 * @returns {string[]}
 */
export function unexpectedInitial(files) {
  return files.filter((f) => !isStartupChunk(f));
}

/**
 * Lots attendus au démarrage mais absents : à la demande, ils ne seraient plus préchargés avec
 * la page qui s'en sert (elle les découvrirait un aller-retour plus tard). Un lot vide n'a rien
 * à charger : sans serveur (copie publique, demandes Dependabot), une bibliothèque peut disparaître.
 * @param {string[]} files sortie d'initialJsFiles
 * @param {string[]} [empty] fichiers JS du build qui ne contiennent rien
 * @returns {string[]}
 */
export function missingInitial(files, empty = []) {
  const settled = [...files, ...empty].map(chunkName);
  return STARTUP_CHUNKS.filter((name) => !settled.includes(name));
}

/**
 * Lots importés sans rien y prendre (`import"./lot.js"`). Un seul calcul au niveau d'un module
 * de packages/core suffisait : son lot était recopié dans 87 des 158 fichiers et chargé au
 * démarrage pour rien (2,2 KiB gzip). `"sideEffects": false` (packages/core/package.json)
 * l'évite ; ce contrôle le signale s'il revient.
 * @param {string} code contenu d'un fichier JS du build
 * @returns {string[]} noms des lots, sans leur empreinte
 */
export function emptyImports(code) {
  return [...code.matchAll(/\bimport"([^"]+\.js)"/g)].map((m) => chunkName(m[1] ?? ''));
}

/**
 * Sorties du compilateur TypeScript égarées dans dist (QA-05) : déclarations, sourcemaps,
 * tsbuildinfo ou le dossier `src/` qu'émettait `tsc --build`. dist est copié tel quel
 * dans les apps natives (`cap sync`) : ces fichiers y livreraient le code source.
 * @param {string[]} relPaths chemins relatifs à dist, séparés par « / »
 * @returns {string[]}
 */
export function compilerLeftovers(relPaths) {
  return relPaths.filter((rel) => /\.(ts|map|tsbuildinfo)$/.test(rel) || rel.startsWith('src/'));
}

/**
 * Les `n` plus gros fichiers JS (gzip), du plus lourd au plus léger : par où
 * commencer quand un budget se rapproche de son plafond.
 * @param {{ rel: string, gz: number, raw: number, initial: boolean }[]} entries
 * @param {number} n
 */
export function largestJs(entries, n = 10) {
  return [...entries].sort((a, b) => b.gz - a.gz || a.rel.localeCompare(b.rel)).slice(0, n);
}

const PALETTE = {
  ok: '\x1b[32m',
  warn: '\x1b[33m',
  err: '\x1b[31m',
  dim: '\x1b[2m',
  reset: '\x1b[0m',
};

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function fmt(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
}

/**
 * Octets restants avant une limite. « Serré » sous 1 % : il faut alléger AVANT le prochain
 * ajout (la 10.7.2 a été publiée à 5 Ko de la limite totale, sans que rien ne prévienne).
 *
 * @param {number} actual
 * @param {number} budget
 */
export function margin(actual, budget) {
  const left = budget - actual;
  return { left, tight: left >= 0 && left < budget / 100 };
}

function check(label, actual, budget) {
  const pct = ((actual / budget) * 100).toFixed(0);
  const { left, tight } = margin(actual, budget);
  const [color, icon] =
    left < 0 ? [PALETTE.err, '✗'] : tight ? [PALETTE.warn, '!'] : [PALETTE.ok, '✓'];
  const rest = `${Math.abs(left).toLocaleString('fr-FR')} octets ${left < 0 ? 'de trop' : 'libres'}`;
  console.log(
    `${color}${icon}${PALETTE.reset} ${label}: ${fmt(actual)} / ${fmt(budget)} (${pct}%, ${rest}${tight ? ' : à alléger avant tout ajout' : ''})`,
  );
  return left >= 0;
}

/**
 * Adresse et clé publique du serveur : le build de GitHub les inscrit dans la page et dans le
 * code (~0,7 Ko). Un build de travail ne les a pas ; leur poids est compté quand même, sinon
 * le contrôle passe ici et échoue là-bas (vu en 10.7.2, à 86 octets de la limite).
 *
 * @param {string} indexHtml contenu de dist/index.html
 */
export function serverSettingsShare(indexHtml) {
  return /https:\/\/[\w-]+\.supabase\.co/.test(indexHtml) ? 0 : 1024;
}

function main() {
  try {
    statSync(DIST);
  } catch {
    console.error(
      `${PALETTE.err}✗ Pas de build trouvé à ${DIST}.${PALETTE.reset} Lance d'abord \`pnpm build\`.`,
    );
    process.exit(1);
  }

  const files = walk(DIST);
  const indexHtml = readFileSync(join(DIST, 'index.html'), 'utf8');
  const initial = new Set(initialJsFiles(indexHtml));
  let totalSize = serverSettingsShare(indexHtml);
  // Copies de index.html pour Vercel : absentes de l'app installée (native-prune.mjs).
  const siteOnly = new Set(entryCopies(DIST));
  let totalJsGzip = 0;
  let contentJsGzip = 0;
  let initialJsGzip = 0;
  let totalTemplatesGzip = 0;
  let totalCssGzip = 0;
  let allOk = true;
  /** @type {{ rel: string, gz: number, raw: number, initial: boolean }[]} */
  const jsEntries = [];
  /** @type {string[]} */
  const useless = [];

  console.log(`\n${PALETTE.dim}=== Bundle audit ===${PALETTE.reset}\n`);

  for (const f of files) {
    const st = statSync(f);
    if (!siteOnly.has(relative(DIST, f))) totalSize += st.size;
    const rel = f
      .replace(DIST + '\\', '')
      .replace(DIST + '/', '')
      .replace(/\\/g, '/');
    // Gabarits de pages émis par compactPageHtml (vite.config.ts).
    if (/^static\/assets\/.+\.txt$/.test(rel)) {
      totalTemplatesGzip += gzipSync(readFileSync(f)).length;
      continue;
    }
    if (!/\.(js|css)$/.test(f)) continue;

    const content = readFileSync(f);
    const gz = gzipSync(content).length;
    const br = brotliCompressSync(content).length;
    const mark = initial.has(rel) ? '*' : ' ';

    console.log(
      `${mark} ${PALETTE.dim}${rel.padEnd(60)}${PALETTE.reset} ` +
        `raw=${fmt(st.size).padStart(10)}  gz=${fmt(gz).padStart(10)}  br=${fmt(br).padStart(10)}`,
    );

    if (f.endsWith('.js')) {
      jsEntries.push({ rel, gz, raw: st.size, initial: initial.has(rel) });
      useless.push(...emptyImports(content.toString()));
      if (isContentChunk(rel)) {
        contentJsGzip += gz;
        if (initial.has(rel)) {
          console.error(
            `    ${PALETTE.err}✗ Contenu chargé au démarrage : ${rel} (doit rester à la demande)${PALETTE.reset}`,
          );
          allOk = false;
        }
      } else totalJsGzip += gz;
      if (initial.has(rel)) initialJsGzip += gz;
      if (st.size > BUDGETS.singleJsRaw) {
        console.error(
          `    ${PALETTE.err}✗ JS individuel ${fmt(st.size)} > ${fmt(BUDGETS.singleJsRaw)}${PALETTE.reset}`,
        );
        allOk = false;
      }
      if (gz > BUDGETS.singleJsGzip) {
        console.error(
          `    ${PALETTE.err}✗ JS gzip ${fmt(gz)} > ${fmt(BUDGETS.singleJsGzip)}${PALETTE.reset}`,
        );
        allOk = false;
      }
    } else if (f.endsWith('.css')) {
      totalCssGzip += gz;
    }
  }

  const leftovers = compilerLeftovers(
    files.map((f) => f.slice(DIST.length + 1).replace(/\\/g, '/')),
  );
  if (leftovers.length > 0) {
    console.error(
      `${PALETTE.err}✗ Sorties de tsc dans dist (à ne pas livrer) : ${leftovers.slice(0, 5).join(', ')}` +
        `${leftovers.length > 5 ? '…' : ''}${PALETTE.reset}`,
    );
    allOk = false;
  }

  for (const rel of unexpectedInitial([...initial])) {
    console.error(
      `${PALETTE.err}✗ Lot chargé au démarrage : ${rel} (calcul au chargement d'un module ?)${PALETTE.reset}`,
    );
    allOk = false;
  }
  // Rollup écrit un lot vidé de son code comme un simple saut de ligne.
  const empty = jsEntries.filter((e) => e.raw <= 1).map((e) => e.rel);
  for (const name of missingInitial([...initial], empty)) {
    console.error(
      `${PALETTE.err}✗ Lot absent du démarrage : ${name} (à retirer de startup-chunks.mjs ?)${PALETTE.reset}`,
    );
    allOk = false;
  }

  for (const name of new Set(useless)) {
    const times = useless.filter((n) => n === name).length;
    console.error(
      `${PALETTE.err}✗ Lot importé pour rien : ${name}, ${times} fois (effet de bord d'un module ?)${PALETTE.reset}`,
    );
    allOk = false;
  }

  if (initial.size === 0) {
    console.error(`${PALETTE.err}✗ Aucun script d'entrée trouvé dans index.html${PALETTE.reset}`);
    allOk = false;
  }

  console.log(`\n${PALETTE.dim}* = chargé au démarrage (index.html)${PALETTE.reset}\n`);
  console.log('10 plus gros fichiers JS (gzip) :');
  largestJs(jsEntries, 10).forEach((e, i) => {
    const share = ((e.gz / Math.max(totalJsGzip, 1)) * 100).toFixed(1);
    console.log(
      `  ${String(i + 1).padStart(2)}. ${e.initial ? '*' : ' '} ${e.rel.padEnd(56)} ` +
        `gz=${fmt(e.gz).padStart(10)}  raw=${fmt(e.raw).padStart(10)}  ${share.padStart(4)} % du total`,
    );
  });
  console.log('');
  allOk = check('Total dist', totalSize, BUDGETS.totalDist) && allOk;
  allOk = check('JS initial gzip', initialJsGzip, BUDGETS.initialJsGzip) && allOk;
  allOk = check('Total JS gzip (code)', totalJsGzip, BUDGETS.totalJsGzip) && allOk;
  allOk = check('Contenu gzip (data-…)', contentJsGzip, BUDGETS.contentJsGzip) && allOk;
  allOk = check('Gabarits de pages gzip', totalTemplatesGzip, BUDGETS.totalTemplatesGzip) && allOk;
  allOk = check('Total CSS gzip', totalCssGzip, BUDGETS.totalCssGzip) && allOk;

  if (!allOk) {
    console.error(`\n${PALETTE.err}✗ Bundle audit failed — budget dépassé.${PALETTE.reset}\n`);
    process.exit(1);
  }

  console.log(`\n${PALETTE.ok}✓ Bundle audit passed.${PALETTE.reset}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
