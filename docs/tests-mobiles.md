# Tests mobiles : iPhone et Android

Deux workflows parcourent l'application native à chaque push sur une branche
`claude/**` qui touche `apps/web/**` (ou lancés à la main, onglet « Actions ») :

| Workflow                 | Fichier                              | Machine                         | Pilote                   | Artefact             |
| ------------------------ | ------------------------------------ | ------------------------------- | ------------------------ | -------------------- |
| Test iPhone (simulateur) | `.github/workflows/ios-test.yml`     | macOS, simulateur               | `tests/ios/drive.py`     | `ios-test`           |
| Test Android (émulateur) | `.github/workflows/android-test.yml` | Ubuntu, émulateurs 30, 34 et 36 | `tests/android/drive.py` | `android-test-<API>` |

## Principe commun

Aucun toucher simulé. Le pilote dépose un plan `kinetic-autotest.json` dans le
stockage privé de l'application ; au démarrage natif, `apps/web/src/lib/autotest.ts`
(appelé par `lib/mobile.ts`) le lit, charge la démonstration sur une installation
neuve, puis affiche chaque route. Avant chaque capture, l'app écrit
`kinetic-autotest-step.json` (route, texte affiché, erreurs de la console, sonde du
stockage, message de secours, rechargements) et attend `kinetic-autotest-ack.json`.
Le plan survit aux rechargements de la page. Sans plan, rien ne se passe.

Ce module n'est que dans les apps d'essai : les deux workflows construisent l'app avec
`VITE_AUTOTEST=true` ; les apps publiées (`apps.yml`) et le site ne le contiennent pas.

Étape « photo » : l'app choisit une photo de profil (dessinée sur place), la montre cadrée, la garde,
la relit dans l'avatar et la retire ; `photo` dit « gardée » ou ce qui a manqué. C'est la vue web du
téléphone qui lit l'image et fabrique le JPEG.

Dernière étape, « fiche » : l'app ouvre un exercice depuis la recherche et dit si son
mannequin 3D est dessiné (`mannequin`) ; c'est la vue web du téléphone qui le dessine.

Dossier du plan (`autotestDirectory`) :

- **iPhone** : `Documents` de l'app (conteneur obtenu par `simctl get_app_container`) ;
- **Android** : `Data` de Capacitor, c'est-à-dire `context.getFilesDir()`
  (`/data/data/com.lamajoker.kinetic/files`). `Documents` y serait le dossier public du
  téléphone (autorisations, stockage restreint d'Android 10+). Le pilote y accède par
  `adb shell run-as`, possible seulement sur l'**APK d'essai** (`assembleEssai`) : le code
  de l'APK publié, plus ce parcours, ouvert au pilote par son manifeste (`src/essai`).

Chaque pilote enchaîne plusieurs installations neuves (`KINETIC_REPEAT` : 6 sur
iPhone, 2 sur Android) et termine par la ligne `PROBLÈMES: [...]`, reprise dans
`problems.json`. La dernière installation a le texte du téléphone agrandi : × 2 sur Android
(le plus grand réglage d'Android 14 et suivants), « Accessibilité, grand » sur iPhone. À chaque
écran, l'app donne la taille de son texte (`base`) et la liste de ce qu'on ne lit pas en entier
(`illisible`), avec la règle des essais du navigateur (`apps/web/src/lib/text-fit.ts`,
`tests/e2e/large-text.spec.ts`).

## Problèmes détectés

- stockage bloqué (la sonde ne répond pas « N clés, M séances » en 9 s), ou lent plusieurs fois :
  une seule réponse entre 3 et 9 s est notée sans faire échouer l'essai (machine chargée) ;
- message de secours « stockage ne répond pas » affiché ;
- parcours incomplet (plus de 7 min) ou abandonné (rechargements répétés) ;
- application arrêtée pendant ou à la fin du parcours ;
- photo de profil non gardée, ou mannequin 3D d'une fiche d'exercice non dessiné ;
- texte coupé, caché, collé à un autre ou sorti de son cadre, en taille normale comme agrandie ;
  taille du texte du téléphone non suivie (`packages/core/src/domain/text-size.domain.ts`) ;
- iPhone seulement : scanner de codes-barres (plugin natif `KineticBarcode`) non enregistré
  — la sonde `scanner` de l'étape doit valoir « enregistré (caméra absente) » dans le
  simulateur ;
- Android seulement : `FATAL EXCEPTION` de l'app dans logcat, app bloquée (« ANR », sauf image
  lente à dessiner, voir plus bas), et arrêt détecté dès l'étape en cours (`pidof`) ;
- Android 11 (API 30) : sa WebView d'origine (83) est trop ancienne pour l'app. Le message qui dit
  quoi mettre à jour (`apps/web/public/compat.js`) doit s'afficher, en entier à l'écran, avec un
  contraste d'au moins 4,5 mesuré sur la capture, au texte normal et au plus grand
  (`systeme-ancien.png`, `systeme-ancien-grand-texte.png`).

Une fenêtre « … ne répond pas » (Kinetic, barre du haut, lanceur) cache l'écran : le pilote touche
« Attendre », comme le ferait quelqu'un. Pour Kinetic, il cherche ensuite la cause dans le journal.

Les deux tests **échouent** dès qu'un problème est signalé ou que le pilote plante : une
dernière étape vérifie que `problems.json` existe et est vide.

## App Android allégée : les fonctions du téléphone

L'APK publié passe par R8, qui retire le code des bibliothèques que l'app n'appelle jamais
(de 12 à 4 Mo, décembre 2026). Rien n'est renommé ni réécrit, et ce qui parle au téléphone
est gardé entier : `apps/web/android/app/proguard-rules.pro`. Un oubli ne se verrait qu'à
l'usage ; trois contrôles l'attrapent avant :

- `tests/unit/android-shrink.test.ts` : chaque extension Capacitor installée a sa règle, et
  chaque fonction du téléphone appelée par l'app est essayée par le pilote ;
- `tests/android/plugins.mjs`, dans les trois émulateurs : fichiers, rappels (et leur
  icône), vibrations, widget (posé sur l'accueil du téléphone, en texte normal puis au plus
  grand : `widget-demande.png`, `widget.png`, `widget-grand-texte.png`), taille du texte changée
  pendant que l'app est ouverte (elle suit, sans se recharger), scanner, Health Connect (une pesée écrite puis
  relue),
  partage, séance reçue par un lien puis renvoyée, lien collé à la main, lien du site ouvert
  par l'app (et le reste du site laissé au navigateur), app arrêtée puis rouverte sans rejouer
  son premier lien, export de Strong pris dans les téléchargements du téléphone, navigateur,
  photos, appels web, icône ;
- le journal complet du test : aucune classe ni ressource introuvable (en l'écrivant, les
  journaux de la 10.7.2 n'en contenaient aucune).

À la fin, le pilote installe l'app **publiée**, comme un testeur, et note ce qu'Android fait
d'un lien reçu (« app publiée : … » dans le journal). C'est un constat, pas un échec : la réponse
dépend des services de Google dans l'émulateur. Après une publication, relancer le workflow à la
main suffit pour le lire.

Sans carte graphique, l'émulateur met de 2 à 8 secondes à dessiner la première image d'un
lancement, pour Kinetic comme pour les applis d'Android (« Davey! » dans le journal). Avec
Android 16 surtout, cela dépasse les 5 secondes au bout desquelles Android juge l'app bloquée
(« ANR »). `freezes` (`plugins.mjs`) compare alors, dans le journal complet, le travail de l'app
(quelques millisecondes) et le dessin (`IssueDrawCommandsStart` à `SwapBuffers`) : 4 secondes de
dessin, ou une machine saturée, expliquent le blocage ; sinon c'est l'app, et l'essai échoue.

Nouvelle extension : ajouter son paquet dans `proguard-rules.pro` et ses fonctions dans
`plugins.mjs` ; le test unitaire échoue sinon. Pas de tri des ressources
(`shrinkResources`) : il retire l'icône des rappels, que seul le code web nomme.

## Faut-il attendre le test iPhone avant de publier ?

Le simulateur n'existe que sur Mac, et GitHub n'en a pas toujours un de libre. Règle :

- **On attend** si la version touche à la partie iPhone. Cette commande affiche alors au
  moins un fichier (`vX.Y.Z` = dernière version publiée) :

  ```sh
  git diff --name-only vX.Y.Z HEAD -- apps/web/ios apps/web/capacitor.config.ts \
    apps/web/csp.ts apps/web/package.json pnpm-lock.yaml tests/ios \
    .github/workflows/ios-test.yml $(git grep -lE '@capacitor|@capgo|registerPlugin' -- apps/web/src)
  ```

  `apps/web/package.json` change à chaque version : ne compte que si une dépendance bouge.
  Une page listée (`src/pages/…`) ne compte que si ses appels natifs changent.

- **Sinon, on publie** après les tests unitaires, les parcours navigateur (Chromium et
  WebKit) et les émulateurs Android. Le test iPhone tourne quand même : lire son résultat
  ensuite et corriger dans la version suivante s'il signale un problème.

« The job was not acquired by Runner » : aucun Mac libre, l'app n'a pas été testée. Relancer
la tâche, ce n'est ni un échec ni une réussite.

## Lire l'artefact

Télécharger l'artefact en bas de la page du run.

| Contenu              | iPhone (`ios-test`)                                                                         | Android (`android-test`)                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Captures par étape   | `NN-route.png`, `i-NN-route.png` (i = installation à partir de 1, la première sans préfixe) | idem                                                                                                                            |
| Vidéo                | `parcours.mp4` (tout le test)                                                               | `parcours-N.mp4` (3 min au plus chacune)                                                                                        |
| Journal de l'app     | `app.log`, `errors.log`                                                                     | `logcat.txt` (filtré : console WebView, Capacitor, AndroidRuntime), `errors.log`, `logcat-complet.txt`, `logcat-parcours-N.txt` |
| Rapports de plantage | `App*.ips`                                                                                  | dans `logcat-parcours-N.txt` (tampon crash)                                                                                     |
| Bilan                | `problems.json`                                                                             | `problems.json`                                                                                                                 |

Le journal de l'étape « Drive the app » donne, pour chaque étape, le diagnostic
complet en JSON (`étape 3 /vitalite : {...}`) : c'est là qu'on voit le texte affiché
et les erreurs JavaScript de l'écran.

## Lancer en local

- Android : émulateur ou téléphone branché avec débogage USB ; construire l'APK
  d'essai comme les étapes « Build web app » à « Build test APK » de
  `android-test.yml`, puis `KINETIC_REPEAT=1 bash tests/android/run-emulator.sh apps/web/android/app/build/outputs/apk/essai/app-essai.apk android-test`
  (attention : l'app est désinstallée puis réinstallée, ses données sont effacées).
- iPhone : voir les étapes de `ios-test.yml` (Mac avec Xcode).

## À vérifier à la main : photos de progrès

Les émulateurs Android vérifient que l'appareil photo et la galerie s'ouvrent, pas qu'une
photo revient. Sur un vrai téléphone, page Corps › Photos :

- **Prendre une photo** (`capture="environment"`) ouvre directement l'appareil photo
  (Android : intention `IMAGE_CAPTURE`, permission demandée au premier usage ; iPhone :
  caméra arrière) et la photo revient dans la feuille « Nouvelles photos » ;
- **Depuis la galerie** (`multiple`) ouvre le sélecteur de photos du système
  (Android 13+ : sélecteur de photos ; iPhone : photothèque PHPicker) et permet d'en
  choisir plusieurs ;
- la date proposée est celle de la prise de vue (EXIF), pas celle du jour, y compris
  pour une photo HEIC de l'iPhone (convertie en JPEG par iOS : vérifier que la date
  reste). Sans EXIF, la date de repli est celle du fichier (noter si Android et iOS
  donnent l'instant du choix) : tout le lot garde alors le type choisi, sans rotation ;
- une photo HEIC choisie hors iPhone affiche le message « Format HEIC illisible ici »
  au lieu de planter ; 20 photos de 12 Mpx (le maximum) s'affichent en vignettes
  réduites et s'ajoutent sans fermeture de l'app sur un appareil modeste ;
- un type donné à une ancienne photo de Mensurations apparaît sur un second appareil
  connecté au même compte.
