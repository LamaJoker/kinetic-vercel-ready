# Tests mobiles : iPhone et Android

Deux workflows parcourent l'application native à chaque push sur une branche
`claude/**` qui touche `apps/web/**` (ou lancés à la main, onglet « Actions ») :

| Workflow                 | Fichier                              | Machine              | Pilote                   | Artefact       |
| ------------------------ | ------------------------------------ | -------------------- | ------------------------ | -------------- |
| Test iPhone (simulateur) | `.github/workflows/ios-test.yml`     | macOS, simulateur    | `tests/ios/drive.py`     | `ios-test`     |
| Test Android (émulateur) | `.github/workflows/android-test.yml` | Ubuntu, émulateur 34 | `tests/android/drive.py` | `android-test` |

## Principe commun

Aucun toucher simulé. Le pilote dépose un plan `kinetic-autotest.json` dans le
stockage privé de l'application ; au démarrage natif, `apps/web/src/lib/autotest.ts`
(appelé par `lib/mobile.ts`) le lit, charge la démonstration sur une installation
neuve, puis affiche chaque route. Avant chaque capture, l'app écrit
`kinetic-autotest-step.json` (route, texte affiché, erreurs de la console, sonde du
stockage, message de secours, rechargements) et attend `kinetic-autotest-ack.json`.
Le plan survit aux rechargements de la page. Sans plan, rien ne se passe.

Dossier du plan (`autotestDirectory`) :

- **iPhone** : `Documents` de l'app (conteneur obtenu par `simctl get_app_container`) ;
- **Android** : `Data` de Capacitor, c'est-à-dire `context.getFilesDir()`
  (`/data/data/com.lamajoker.kinetic/files`). `Documents` y serait le dossier public du
  téléphone (autorisations, stockage restreint d'Android 10+). Le pilote y accède par
  `adb shell run-as`, possible seulement parce que le test construit un **APK de
  débogage** (`assembleDebug`) ; l'APK publié (apps.yml) n'est pas concerné.

Chaque pilote enchaîne plusieurs installations neuves (`KINETIC_REPEAT` : 6 sur
iPhone, 3 sur Android) et termine par la ligne `PROBLÈMES: [...]`, reprise dans
`problems.json`.

## Problèmes détectés

- stockage bloqué (la sonde ne répond pas « N clés, M séances ») ;
- message de secours « stockage ne répond pas » affiché ;
- parcours incomplet (plus de 7 min) ou abandonné (rechargements répétés) ;
- application arrêtée pendant ou à la fin du parcours ;
- iPhone seulement : scanner de codes-barres (plugin natif `KineticBarcode`) non enregistré
  — la sonde `scanner` de l'étape doit valoir « enregistré (caméra absente) » dans le
  simulateur ;
- Android seulement : `FATAL EXCEPTION` ou `ANR` de l'app dans logcat, et arrêt
  détecté dès l'étape en cours (`pidof`).

Les deux tests **échouent** dès qu'un problème est signalé ou que le pilote plante : une
dernière étape vérifie que `problems.json` existe et est vide.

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

- Android : émulateur ou téléphone branché avec débogage USB ; construire l'APK de
  débogage comme les étapes « Build web app » à « Build debug APK » de
  `android-test.yml`, puis `KINETIC_REPEAT=1 bash tests/android/run-emulator.sh apps/web/android/app/build/outputs/apk/debug/app-debug.apk android-test`
  (attention : l'app est désinstallée puis réinstallée, ses données sont effacées).
- iPhone : voir les étapes de `ios-test.yml` (Mac avec Xcode).

## À vérifier à la main : photos de progrès

Le sélecteur de fichiers du WebView (appareil photo, galerie) ne peut pas être piloté
par ces workflows. Sur un vrai téléphone, page Corps › Photos :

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
