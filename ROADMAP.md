# Kinetic — Roadmap

> **Usage personnel, gratuit, en français.** L'offre Pro, le push web, le coach IA et
> l'interface anglaise ont été retirés en décembre 2026. Les rappels passent par l'application
> installée. Côté serveur, seules `delete-account` et `report-error` servent encore ;
> `ai-coach` et `send-push` restent dans `supabase/functions` sans être appelées.

Mise à jour : **31 décembre 2026**, version **10.23.0**.

[Où en est Kinetic](#où-en-est-kinetic) · [En images](#en-images) · [À venir](#à-venir) · [Livré](#livré) · [Archives](#archives--le-plan-de-mai-et-juin-2026)

## Où en est Kinetic

| Versions              | Ce qu'elles ont apporté                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 10.23                 | **Une série et une routine justes** : une séance ou une routine de mobilité fait compter la journée, la tâche « protéines » se coche toute seule, celle de l'eau affiche le vrai objectif  |
| 10.22                 | **En français partout** : séances, programmes, coach, records, succès, raccourcis et glossaire, sans toucher aux séances déjà enregistrées ni aux noms choisis                             |
| 10.21                 | **Un seul logo**, corail partout : connexion, onglet, site installé, AltStore et widget Android ; **fondations à jour** : moteur des apps, compte et outils                                |
| 10.20                 | **Photo de profil**, montrée aux amis seulement si on le demande ; **derniers emojis dessinés** : amis, Bilan, niveaux et tâches ont les mêmes images sur tous les téléphones              |
| 10.19                 | **Nutrition en images** : un dessin par famille d'aliments et par repas, dans la recherche, le journal, les recettes et l'historique ; des listes mieux rangées                            |
| 10.18                 | **Texte agrandi sur Android** : l'app et son widget suivent la taille réglée sur le téléphone, sans rien couper ; les noms longs se lisent en entier                                       |
| 10.17                 | **Succès et défis dessinés** : les mêmes images sur tous les téléphones, des badges verrouillés lisibles ; des messages brefs plus petits                                                  |
| 10.16                 | **Premiers jours** : un exemple sur les pages encore vides, l'historique de Strong ou Hevy importé sur place, des messages brefs qui ne cachent plus les boutons                           |
| 10.12, 10.14 et 10.15 | **Programmes** : séances par paires (étirement et contraction), noms en français, séance du jour du programme suivi avec ses charges ; **partage** d'une séance ou d'un profil par un lien |
| 10.8 à 10.11, 10.13   | **3D** : les 244 exercices, la mobilité, la carte des muscles, les images des listes, l'endroit où mesurer                                                                                 |
| 10.0 à 10.7           | **Coach du jour**, bilan de l'année animé, un côté à la fois, repas en une phrase, app Android de 12 à 4 Mo                                                                                |
| 9.87 à 9.99           | **Navigation en ordre**, pages raccourcies, données mieux protégées                                                                                                                        |
| 9.49 à 9.86           | **Fiabilité** : sauvegardes fusionnées, coach réglé sur de vraies séances, amis, import Strong et Hevy, démarrage plus rapide                                                              |
| 9.28 à 9.48           | **Santé et mobilité** : Health Connect, Apple Santé, Garmin, routines guidées, coach transversal, nutrition dans la barre du bas                                                           |

## En images

Captures de la démo ou d'un profil neuf : toutes les séances et tous les chiffres sont fictifs.

### La 10.23 : une série et une routine qui suivent ce que tu fais

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.23&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Série en cours</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.23&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Protéines</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.23&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Routine</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.23&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Nouvel an</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.23-serie.jpg" width="183" alt="Accueil après une séance : « Série en cours · 5 jours », « Dernière séance · Tirage B, aujourd’hui »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.23-proteines.jpg" width="183" alt="Nutrition : l’aliment qui atteint l’objectif, « +60 XP — Atteindre ton objectif de protéines »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.23-routine.jpg" width="183" alt="Récupération : « Atteindre ton objectif de protéines » cochée, « Boire 2,75 L d’eau »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.23-nouvel-an.jpg" width="183" alt="Accueil le 1er janvier : « Vendredi 1er janvier », « Ton année 2026 en mouvement »"></td>
  </tr>
  <tr>
    <td align="center">S’entraîner fait compter la journée</td>
    <td align="center">L’aliment qui atteint l’objectif coche la tâche</td>
    <td align="center">Et l’objectif d’eau est le tien, partout le même</td>
    <td align="center">« 1er janvier », et l’année écoulée encore en grand</td>
  </tr>
</table>

### La 10.22 : Kinetic en français partout

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.22&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Accueil</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.22&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Générer</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.22&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Programmes</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.22&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Glossaire</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.22-accueil.jpg" width="183" alt="Accueil : le programme « Poussée / Tirage / Jambes » et sa semaine, « Tirage B passe à vendredi »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.22-generer.jpg" width="183" alt="Générer une séance : Poussée, Tirage, Jambes, Haut, Bas, Tout le corps"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.22-programmes.jpg" width="183" alt="Programmes : Poussée / Tirage / Jambes, Haut / Bas, Tout le corps, Un muscle par jour"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.22-glossaire.jpg" width="183" alt="Glossaire : chaque terme avec sa définition en entier, « Semaine allégée », « Max d’entraînement »"></td>
  </tr>
  <tr>
    <td align="center">La semaine du programme, des noms qui se comprennent</td>
    <td align="center">Une séance créée en un appui, au choix</td>
    <td align="center">« Bro Split » s’appelait ainsi : un muscle par jour</td>
    <td align="center">Chaque définition en entier, sans rien ouvrir</td>
  </tr>
</table>

### La 10.21 : un seul logo, et des fondations à jour

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.21&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Bienvenue</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.21&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Connexion</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.21&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Installer</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.21&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Widget Android</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.21-bienvenue.jpg" width="183" alt="Bienvenue : le logo corail en entier, au-dessus du choix de l’objectif"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.21-connexion.jpg" width="183" alt="Connexion : le même logo corail, il était jaune"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.21-installer.jpg" width="183" alt="Bannière « Installer Kinetic » du site, avec le logo corail"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.21-widget.jpg" width="183" alt="Écran d’accueil d’un Android : le widget aux couleurs de l’app, et l’icône corail en bas"></td>
  </tr>
  <tr>
    <td align="center">Le logo entier, avec son anneau</td>
    <td align="center">Jaune jusqu’ici, comme l’onglet du navigateur</td>
    <td align="center">Le site posé sur l’écran d’accueil a la même icône</td>
    <td align="center">Le widget aux couleurs de l’app, comme son icône</td>
  </tr>
</table>

### La 10.20 : ta photo de profil, et les derniers emojis dessinés

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.20&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Cadrer</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.20&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Ma photo</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.20&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Amis</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.20&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Bilan</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.20-cadrer.jpg" width="183" alt="Cadre ta photo : une photo dans un rond, un curseur de zoom, « Montrer à mes amis » éteint, « Enregistrer »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.20-photo.jpg" width="183" alt="Photo de profil : la photo choisie, « Montrer à mes amis », « Choisir une autre photo », « Retirer la photo »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.20-amis.jpg" width="183" alt="Amis : dans le défi de la semaine et le fil, les photos d’Alice et de Bob, l’emoji dessiné de Chloé, des médailles"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.20-bilan.jpg" width="183" alt="Bilan de l’année : la page « Records battus », avec sa coupe dessinée"></td>
  </tr>
  <tr>
    <td align="center">Du doigt : la déplacer, écarter pour zoomer</td>
    <td align="center">Privée, sauf si tu choisis de la montrer</td>
    <td align="center">À la place de l’emoji, là où il apparaissait</td>
    <td align="center">Les mêmes dessins sur tous les téléphones</td>
  </tr>
</table>

### La 10.19 : la Nutrition en images

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.19&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Journal</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.19&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Recherche</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.19&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>En une phrase</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.19&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Historique</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.19-journal.jpg" width="183" alt="Journal du jour : un dessin devant chaque aliment, un soleil levant pour le matin, un plein soleil pour le déjeuner"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.19-recherche.jpg" width="183" alt="Recherche « po » : porridge, pommes de terre, pois chiches, pomme, poivron, chacun avec son dessin"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.19-phrase.jpg" width="183" alt="« 2 œufs, 80 g de pain complet et une orange » : trois aliments reconnus, trois dessins"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.19-historique.jpg" width="183" alt="Historique : toute une journée, un dessin par aliment et par repas"></td>
  </tr>
  <tr>
    <td align="center">Chaque aliment, chaque moment de la journée</td>
    <td align="center">Le bon aliment se repère avant de lire</td>
    <td align="center">Un repas écrit en une phrase, un dessin par aliment</td>
    <td align="center">Une journée passée, d’un coup d’œil</td>
  </tr>
</table>

### La 10.18 : le texte agrandi du téléphone, sur Android

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.18&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Séances</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.18&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Nutrition</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.18&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Mensurations</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.18&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Noms en entier</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.18-seances.jpg" width="183" alt="Séances sur Android, texte du téléphone à 200 % : « Commencer la séance » dans son bouton, les six onglets entiers"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.18-nutrition.jpg" width="183" alt="Nutrition sur Android, texte du téléphone à 200 % : « Restant 1376 kcal », rien de coupé"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.18-mensurations.jpg" width="183" alt="Mensurations sur Android, texte du téléphone à 200 % : « 102,6 cm » en entier, au-dessus de son évolution"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.18-noms.jpg" width="183" alt="Historique des séances, texte normal : des noms longs sur deux lignes, comme « Jambes, mollets et abdominaux du lundi »"></td>
  </tr>
  <tr>
    <td align="center">Texte du téléphone à 200 %, le maximum d'Android</td>
    <td align="center">La barre du bas garde ses noms entiers</td>
    <td align="center">Le grand chiffre et son unité, côte à côte</td>
    <td align="center">Un nom long passe à la ligne, il ne finit plus par « … »</td>
  </tr>
</table>

### La 10.17 : succès et défis dessinés

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.17&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Badges</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.17&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Défis</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.17&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Défi réussi</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.17&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Très petit écran</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.17-badges.jpg" width="183" alt="Succès : deux badges verrouillés, dessin en gris lisible, puis quatre badges gagnés, en couleur"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.17-defis.jpg" width="183" alt="Défis : un dessin par sorte de défi, dans l’anneau de sa progression"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.17-defi-reussi.jpg" width="183" alt="« Défi réussi ! » : l’haltère du défi « 12 séances ce mois-ci »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.17-petit-ecran.jpg" width="183" alt="Écran de 320 px, texte « Très grand » : un message de trois lignes au-dessus de « Ajouter un aliment », la croix dégagée"></td>
  </tr>
  <tr>
    <td align="center">Verrouillé, un badge garde son dessin, en gris</td>
    <td align="center">Un dessin par sorte de défi, dans son anneau</td>
    <td align="center">Le même, le jour où il est réussi</td>
    <td align="center">Texte « Très grand » : la croix reste dégagée</td>
  </tr>
</table>

### La 10.16 : les premiers jours

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.16&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Progression</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.16&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Records</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.16&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Amis</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.16&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Venir de Strong</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.16-progression.jpg" width="183" alt="Progression encore vide : un exemple encadré, la courbe du développé couché et la carte des muscles"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.16-records.jpg" width="183" alt="Records encore vides : trois records en exemple, avec l’image 3D de chaque exercice"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.16-amis.jpg" width="183" alt="Amis, sans ami pour l’instant : le défi de la semaine et le fil, en exemple"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.16-import.jpg" width="183" alt="Progression après l’import : la courbe du squat et les dernières séances, avec « 24 séances importées »"></td>
  </tr>
  <tr>
    <td align="center">Un exemple, dit comme tel, tant qu'il n'y a rien</td>
    <td align="center">Il laisse la place au premier record</td>
    <td align="center">Des noms et des chiffres inventés</td>
    <td align="center">Le fichier choisi, la page se remplit</td>
  </tr>
</table>

### La 10.15.3 : un lien qui ouvre l'app, une séance reprise avec ses charges

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.3&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Sur Android</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.3&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Reprendre</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.3&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Ses charges</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.3&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Lien coupé</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.3-lien-android.jpg" width="183" alt="Téléphone Android : la séance reçue par un lien, ouverte directement dans l’app"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.3-reprendre.jpg" width="183" alt="Séances : « Reprendre la dernière séance », sous la séance du jour du programme"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.3-charges.jpg" width="183" alt="Séance reprise : le squat à la charge du jour du programme, 97,5 kg"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.3-lien-coupe.jpg" width="183" alt="Accueil : « Ce lien de partage est abîmé ou coupé : demande qu’on te le renvoie »"></td>
  </tr>
  <tr>
    <td align="center">Un lien touché ouvre l'app, sans passer par le site</td>
    <td align="center">Celle du programme suivi</td>
    <td align="center">Aux charges d'aujourd'hui</td>
    <td align="center">Kinetic le dit, au lieu d'ouvrir l'accueil sans un mot</td>
  </tr>
</table>

### La 10.15.2 : arrêter un programme, coller un lien

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.2&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Arrêter</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.2&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Coller un lien</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.2&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Dans Safari</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.2&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Fin de séance</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.2-arreter.jpg" width="183" alt="Programmes : le programme suivi, et « Arrêter ce programme » juste dessous"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.2-coller.jpg" width="183" alt="Séances, Modèles : la feuille « Coller un lien reçu » et son champ"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.2-safari.jpg" width="183" alt="Séance reçue dans Safari : ses exercices, et « Copier le lien » pour la retrouver dans l’app"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.2-fin-de-seance.jpg" width="183" alt="Séances : le résumé de la séance terminée, et un seul message pour les succès débloqués"></td>
  </tr>
  <tr>
    <td align="center">Sans devoir en choisir un autre</td>
    <td align="center">Le lien seul, ou tout le message</td>
    <td align="center">De Safari à l'écran d'accueil</td>
    <td align="center">Un seul message pour les succès</td>
  </tr>
</table>

### La 10.15.1 : partager une séance

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.1&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Séance reçue</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.1&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Ajoutée</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.1&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Sans l'app</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15.1&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Profil reçu</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.1-seance-recue.jpg" width="183" alt="Séance reçue par un lien : ses cinq exercices, séries et répétitions, et le bouton « Ajouter à mes modèles »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.1-modeles.jpg" width="183" alt="Séances : la séance reçue est dans les modèles, marquée « partagé »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.1-sans-app.jpg" width="183" alt="Même lien chez quelqu’un qui n’a jamais ouvert Kinetic : la séance se lit, avec « Continuer ici »"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15.1-profil.jpg" width="183" alt="Profil reçu par un lien : niveau, séances, série et trois meilleures charges"></td>
  </tr>
  <tr>
    <td align="center">On la lit avant de l'ajouter</td>
    <td align="center">Dans ses modèles, prête à lancer</td>
    <td align="center">Lisible même sans avoir Kinetic</td>
    <td align="center">Niveau, série, meilleures charges</td>
  </tr>
</table>

### La 10.15 : suivre un programme

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Accueil</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>En séance</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Mode salle</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.15&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Programmes</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.15-accueil.jpg" width="183" alt="Accueil : la séance du jour du programme suivi, Développé militaire"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15-charges.jpg" width="183" alt="Séance en cours : les charges du programme, série par série"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15-maximum.jpg" width="183" alt="Mode salle : troisième série, 45 kg, 5 répétitions ou plus"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.15-programmes.jpg" width="183" alt="Programmes : la semaine, les charges de chaque séance, et « Faite » sur la première"></td>
  </tr>
  <tr>
    <td align="center">La séance du jour du programme suivi, prête à lancer</td>
    <td align="center">Ses charges, série par série</td>
    <td align="center">La série au maximum : «&nbsp;5&nbsp;ou&nbsp;plus&nbsp;»</td>
    <td align="center">La semaine entière, et «&nbsp;Faite&nbsp;✓&nbsp;» après la séance</td>
  </tr>
</table>

### Les nouveaux visuels

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.8&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Exercices en 3D</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.9&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Mobilité en 3D</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.10&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Carte des muscles</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.11&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Images des listes</th>
  </tr>
  <tr>
    <td align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/roadmap/10.8-exercice.jpg"><img src="docs/screenshots/roadmap/10.8-exercice.webp" width="183" alt="Fiche du squat : le mannequin fait le geste, muscles en couleur"></picture></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.9-mobilite.jpg" width="183" alt="Routine guidée : le mannequin montre l’étirement dans l’anneau du décompte"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.10-muscles.jpg" width="183" alt="Progression : muscles travaillés sur le corps en 3D, de face et de dos"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.11-images.jpg" width="183" alt="Choix d’un exercice : une image 3D du geste à chaque ligne"></td>
  </tr>
  <tr>
    <td align="center">Le geste de chaque exercice, muscles en couleur</td>
    <td align="center">Le mannequin suit la routine, côté compris</td>
    <td align="center">Volume ou récupération, de face et de dos</td>
    <td align="center">Chaque exercice reconnu d’un coup d’œil</td>
  </tr>
</table>

<table>
  <tr>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.12&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Étirement et contraction</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.13&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Où mesurer</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.14&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Programmes publiés</th>
    <th>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;10.4&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<br>Bilan de l’année</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/roadmap/10.12-etirement-contraction.jpg" width="183" alt="Mon programme : pour chaque muscle, un exercice en étirement et un en contraction"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.13-mesurer.jpg" width="183" alt="Mensurations : le mètre ruban à la taille du mannequin"></td>
    <td align="center"><img src="docs/screenshots/roadmap/10.14-programmes.jpg" width="183" alt="Programmes : cinq programmes, « Conseillé pour ton objectif »"></td>
    <td align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/roadmap/10.4-annee.jpg"><img src="docs/screenshots/roadmap/10.4-annee.webp" width="183" alt="Bilan de l’année : un athlète soulève la barre chargée de tous les disques"></picture></td>
  </tr>
  <tr>
    <td align="center">Pour chaque muscle, un exercice de chaque sorte</td>
    <td align="center">Le mètre au bon endroit, pour les 11 mesures</td>
    <td align="center">Cinq programmes, et ceux conseillés pour ton objectif</td>
    <td align="center">La barre porte toute l’année, puis il la soulève</td>
  </tr>
</table>

## À venir

Des pistes, sans date promise. Dans chaque partie, le plus utile d'abord.

### Contenu

- **Mobilité, relecture par un kinésithérapeute.** La fiche à remplir est prête
  ([`docs/mobilite-relecture`](docs/mobilite-relecture/README.md), 80 éléments), aucune relecture
  n'a été reçue. D'ici là, l'app écrit sous chaque élément « Pas encore relu par un professionnel
  de santé ».
- **Coach** : affiner ses seuils avec l'usage des bêta-testeurs. Déjà réglés sur de vraies séances
  (v9.65), sur des mois simulés (v9.99.5) et sur les ouvrages (v10.1). Principe inchangé : chaque
  élément dit sa nature, **mesure** (montre, balance), **déclaration** (saisie, ressenti) ou
  **interprétation** (déduite par Kinetic). Des repères et des pistes, **jamais de diagnostic**.

### Technique

- **Place** : les limites de poids restent proches (code 535,6 Kio sur 538 depuis la 10.23, contenu
  57,8 sur 58, feuille de style au plus juste) ; voir
  [`docs/architecture/code-quality.md`](docs/architecture/code-quality.md).
- **Outils** : quelques versions majeures attendent, avec leur raison. Vite 8 et Alpine 3.17,
  essayés, alourdissent l'app sans rien lui apporter. Les notifications locales 8.3 laisseraient « Repos
  terminé » affiché une fois la série reprise. Tailwind 4 abandonne les vieux téléphones.
  TypeScript 7, ESLint 10, Capacitor 9 et le Playwright suivant viendront quand ce qui les entoure
  sera prêt.
- **Fichiers chargés à la demande** : sur le site, quelques-uns n'ont pas de secours si le réseau
  coupe à cet instant (compteur d'usage, rappel de protéines).
- **CSP** : `style-src 'unsafe-inline'` reste nécessaire aux attributs `style` et `:style` ; risque
  faible tant que `script-src` est `'self'` seul.

### Écarté

- **Compte développeur Apple payant** : AltStore ou SideStore, le site et l'app Raccourcis le
  remplacent. Le workflow TestFlight et l'essai HealthKit restent prêts, inactifs.
- **Offre payante, push web, coach IA, interface anglaise** : retirés, sans projet de retour.

---

## Livré

La version la plus récente d'abord, depuis la 9.28 ; les plus anciennes restent dans l'historique git.

### Version 10

- ✅ **v10.23.0 — Une série et une routine qui suivent ce que tu fais** : « Série en cours » n'avançait qu'avec une tâche de la routine cochée ; s'entraîner n'y changeait rien. Une journée compte maintenant dès qu'il y a une séance terminée, une routine de mobilité ou une tâche cochée ([`streak.domain.ts`](packages/core/src/domain/streak.domain.ts)). Elle est recomptée d'après les historiques ([`streak.ts`](apps/web/src/lib/streak.ts)) : séance oubliée ajoutée après coup, import, autre appareil, mise à jour ; la série et le record déjà acquis ne baissent jamais. Le jeton de gel n'est plus dépensé pour une journée déjà comptée. Le rappel du soir ne réclame plus « encore 5 tâches » quand une seule suffit, ni rien du tout quand la séance du jour a déjà assuré la série. Routine : « Atteindre ton objectif de protéines » suit le journal du jour, cochée par l'aliment qui fait passer l'objectif, décochée s'il est retiré ; une coche faite à la main n'est jamais contredite. « Boire 2 L d'eau » disait la même chose à tout le monde : la tâche nomme ton objectif, le même que la jauge de l'accueil et que « Eau par jour » en Nutrition, qui donnaient chacune leur chiffre. À partir du niveau 5, le message annonce les XP vraiment gagnés (« +60 XP », pas « +50 XP »). Nouvel an : « 1er janvier » au lieu de « 1 janvier », et Progression garde le bilan de l'année écoulée jusqu'à la première séance de la nouvelle, au lieu d'ouvrir une page vide. Programme : « Tirage B passe à aujourd'hui », au lieu de nommer le jour où l'on est. Nombres : « 1 046 kcal » en Nutrition comme dans son historique, et chez le coach. Un essai refuse une date ou des calories écrites autrement ([`fr-format.test.ts`](tests/domain/fr-format.test.ts)). Cinq essais comparaient des données de fin 2026 à la date du jour : un cassait déjà le 31 décembre, les autres l'auraient fait en janvier et en mars ; ils fixent leur date.
- ✅ **v10.22.0 — Kinetic en français partout** : les séances de départ, les programmes créés par l'app et « Générer une séance » portent des noms français (« Push A » devient « Poussée A », « Full Body » « Tout le corps », « Bro Split » « Un muscle par jour »). Le coach, les records, les succès, les défis, les minuteurs, l'équilibre musculaire, la forme du jour, les rappels et les raccourcis de l'icône parlent français aussi. Restent les noms d'exercices qu'on entend en salle (curl, dips, hip thrust…), les sigles expliqués au glossaire (RPE, 1RM, AMRAP…) et les programmes connus par leur nom (5/3/1, Madcow…). Les séances déjà enregistrées gardent le leur et restent reliées à leur modèle : courbes, « Dernière fois », filtres de l'historique, coach et planning les reconnaissent sous l'un ou l'autre nom. Rien n'est réécrit au passage : un ancien nom de l'app est montré en français quand on le lit, et un nom choisi soi-même ne change pas, même en anglais (sauf un modèle nommé à la main, avant cette version, exactement comme l'app le faisait, « Push A » par exemple). Un lien envoyé par une ancienne version s'ouvre comme avant ([`session-names.domain.ts`](packages/core/src/domain/session-names.domain.ts)). Un essai relit plus de 10 000 textes de l'app et refuse un mot anglais qui a son mot français ([`french-texts.test.ts`](tests/unit/french-texts.test.ts)) : il en compte 107 dans la 10.21, aucun dans celle-ci. Glossaire : chaque définition se lit en entier dans la liste ; toutes finissaient par « … ». « Générer une séance » : sur un petit écran au texte agrandi, « Jambes » se coupait en deux ; plus aucun bouton ne coupe un mot. Affichage avancé : dans les scores de force de Records, « 101,5 kg » se coupait avant « kg » jusqu'à 360 points de large ; un nombre y reste avec son unité, et une série record garde son RPE et son e1RM à côté de la charge. L'essai de lecture automatique ouvre maintenant ces blocs, qu'il ne voyait pas ([`large-text.spec.ts`](tests/e2e/large-text.spec.ts)). En séance : une charge à deux décimales (« 101,25 », la demi-hausse que le coach conseille quand un exercice stagne) finissait par « … » jusqu'à 390 points de large, « 102,5 » aussi sur un ancien iPhone (iOS 15 et 16) et dans une série au temps ; le nombre s'ajuste à sa case, avec une marge, comme dans « Chargement de barre » et Outils. « Dernière fois » s'arrêtait à deux lignes et cachait des séries, plus encore avec un nom français, plus long : elle les montre toutes ([`session-large-text.spec.ts`](tests/e2e/session-large-text.spec.ts)). Démo : un défi réussi disait « 20 latraise », le code interne de l'exercice ; il dit « 20 élévations latérales ».
- ✅ **v10.21.0 — Un seul logo, et des fondations à jour** : l'icône du site, l'onglet du navigateur, la connexion, le retour d'e-mail, la bannière d'installation, AltStore et les images du Play Store gardaient le jaune de l'ancien habillage, et l'écran de bienvenue montrait un disque simplifié. Tout sort maintenant d'un seul dessin ([`logo.mjs`](scripts/logo.mjs)), de la couleur de l'app ; les icônes Android et iPhone, déjà corail, sont identiques au point près. Le widget Android prend les couleurs de l'app en sombre, logo compris. Un essai lit les vrais fichiers et refuse une image d'une autre couleur. Téléphones : Capacitor 8.7 ne sert plus que les dossiers de l'app, ne répond qu'à elle et garde chaque fichier dans le dossier demandé. Compte : une connexion encore valable est gardée quand le serveur refuse un instant de la prolonger ; elle était coupée. Essayé en passant de la 10.20 à la 10.21 en étant connecté, hors ligne et avec une pesée en attente d'envoi : rien n'est perdu. Outils : Vite 7, Vitest 5 (tests unitaires deux fois plus rapides), TypeScript 6, Node 24 et les actions GitHub ; les alertes de sécurité connues des outils passent de 67 à 3, aucune ne touche l'app. Première séance : la carte « Séance du jour » gardait la place de l'avis du coach, qui n'a encore rien à dire, puis la retirait ; « Commencer la séance » remontait de 47 points, et un appui à ce moment tombait à côté. Lecteurs d'écran : sur l'accueil, le défi en cours, l'objectif de force, la carte des muscles et le bilan n'annonçaient qu'un titre, comme une recette ou un repas à copier dans Nutrition ; ils se lisent en entier, et les réactions des amis disent leur nombre. Poids : moins de 1 Ko de code en plus.
- ✅ **v10.20.0 — Ta photo de profil, et les derniers emojis dessinés** : dans Profil, l'avatar se touche : choisir une photo ou la prendre, la cadrer dans le rond (au doigt, à la souris ou au clavier), la changer, la retirer. Elle s'affiche dans Profil et sur l'accueil. C'est une petite image redessinée sur l'appareil (256 points, sans le lieu ni la date de la prise de vue), gardée avec les autres données : sauvegardes, synchronisation du compte, « Effacer mes données ». Amis : elle n'est montrée que si on le demande (« Montrer à mes amis », éteint au départ), à la place de l'emoji ; cachée ou retirée, elle est effacée du serveur, et un changement fait sans réseau part à son retour ([`friends.md`](docs/architecture/friends.md), § 5 bis ; sans la migration 014 sur le serveur, ce choix n'apparaît pas). « Supprimer toutes mes données » efface aussi ce que voient les amis (stats, séances, photo), qui restait en ligne. Petit écran et grand texte : chez les amis et dans un profil connecté, plus un nom, un chiffre ou une adresse e-mail coupé, et les boutons d'une demande passent sous le nom ; « Grand » est maintenant mesuré sur toute l'app dès 320 points. Dessins : 52 emojis de plus sont dessinés par l'app (avatars et réactions des amis, médailles, récompenses de niveau, Bilan, tâches de Récupération), les mêmes sur tous les téléphones ([`generate-emoji-art.mjs`](scripts/generate-emoji-art.mjs)) ; les données gardent l'emoji, et celui qu'on tape soi-même reste celui du téléphone. « Tout Kinetic » : la recherche connaît plus de mots de tous les jours (« avatar », « rappels », « recettes », « importer », « Apple Santé »…). Place : les schémas d'exercices tiennent dans un seul fichier, trois fois plus léger ; le site pèse 210 Ko de moins.
- ✅ **v10.19.0 — La Nutrition en images** : chaque aliment et chaque repas a son dessin, dans la recherche, les récents, les favoris, les recettes et leurs ingrédients, un repas en une phrase, le journal, la répartition conseillée, « Autre jour… » et l'historique. 183 dessins de l'app, les mêmes sur tous les téléphones, générés ([`generate-food-art.mjs`](scripts/generate-food-art.mjs)). Le nom décide, donc un aliment créé, scanné ou importé a le sien aussi ([`food-picture.domain.ts`](packages/core/src/domain/food-picture.domain.ts)) : les 589 aliments de la base et les marques courantes sont reconnus (liste relue, [`food-pictures.txt`](tests/domain/food-pictures.txt)), et un nom inconnu garde une assiette plutôt que l'image d'un autre aliment. Rien n'est ajouté aux données enregistrées. Listes mieux rangées : la quantité passe sous le nom dans la recherche, le journal et les recettes, « Autre jour… » montre tout ce que contient le repas à copier, et « P 41 g » ne se coupe plus au bout d'une ligne. Amis : dans le « Défi de la semaine », chacun retrouve son emoji ; depuis la 10.16, il ne restait que le rond de couleur. Un essai ouvre désormais les pages et vérifie que chaque nom qu'elles lisent existe dans leurs données ([`page-names.spec.ts`](tests/e2e/page-names.spec.ts)). Les dessins et les mots qui les choisissent ajoutent 20 Ko à télécharger, avec la Nutrition seulement ; la base d'aliments livrée en perd 2 (deux champs que l'app ne lisait pas).
- ✅ **v10.18.0 — Le texte agrandi du téléphone, sur Android** : l'app suit la taille choisie dans les réglages d'Android, avec les mêmes règles que sur iPhone, et sans se recharger quand elle change. La vue web agrandissait d'elle-même tout le texte, même celui qui n'avait pas la place de grandir : « Séan… » et « Nutrit… » dans la barre du bas, « cm » derrière l'image de Mensurations, « Commencer la séance » hors de son bouton. Ce zoom est coupé, et la page grandit d'un bloc, autant que l'écran le permet : jusqu'à 125 % à 320 px de large, 140 % à 360 px, 160 % à 411 px ([`text-size.domain.ts`](packages/core/src/domain/text-size.domain.ts)). Le widget suit aussi ; son aperçu, au moment de l'ajouter, montrait un code à la place d'un texte. Dans les listes, un nom long (séance, modèle, exercice, aliment, tâche, ami) passe à la ligne au lieu de finir par « … ». Nutrition : un produit au nom composé (« barre protéinée chocolat noisette ») se cherche dans les marques ou se crée, même quand il est lu comme plusieurs aliments ; dans un repas en une phrase, chaque aliment se lit en entier. Un bouton touché au bas de l'écran ouvrait parfois sa section sous la barre : sur un petit téléphone, « Modèles » et « Générer une séance » paraissaient sans effet. La page monte maintenant juste assez pour la montrer. Et quand une autre se referme plus haut (une séance de l'historique, l'exercice d'avant pendant une séance), la ligne touchée reste sous le doigt : elle filait hors de l'écran, et sur iPhone « + Série » finissait parfois caché ([`scroll-guard.ts`](apps/web/src/lib/scroll-guard.ts)). En séance, une série est écrite sur l'appareil dès l'appui ; elle l'était 0,4 seconde plus tard, et une page rechargée ou fermée entre-temps la perdait ([`active-session.ts`](apps/web/src/lib/training/active-session.ts)). Téléphone réglé sur « Réduire les animations » : chaque élément lançait quand même des transitions de 0,01 ms, plus de mille quand le texte change de taille ; Safari les laissait attendre, parfois plus d'une seconde. Il n'y en a plus aucune : pages, thème et taille du texte changent aussitôt. Vue web d'Android d'avant Chrome 105 : le titre d'une page passe sous la date, comme ailleurs. Démo à peine ouverte : le Profil proposait d'effacer « ce que j'ai ajouté » alors que rien ne l'avait été, ce n'est plus le cas. Android trop ancien pour l'app : le message qui dit quoi mettre à jour était illisible, c'est corrigé. Vérifié sur les 34 pages et leurs feuilles, de 320 à 411 px, et sur trois Android simulés (11, 14 et 16), où l'essai échoue dès qu'un texte est coupé, caché ou hors de l'écran ([`tests-mobiles.md`](docs/tests-mobiles.md)).
- ✅ **v10.17.0 — Succès et défis dessinés** : les 39 badges et les 7 sortes de défis ont leurs dessins, à la place des emojis, que chaque marque de téléphone fait à sa façon : page Succès, défi en cours sur l'accueil, « Défi réussi ! ». Un badge verrouillé garde le sien, en gris lisible ; c'était une ombre noire, à peine visible en mode sombre. Les dessins sont générés ([`generate-medal-art.mjs`](scripts/generate-medal-art.mjs)) et tiennent en 6 Ko. Rien ne change dans les données : l'emoji enregistré avec un défi réussi y reste, pour les versions d'avant. Messages brefs : moins hauts partout et, au-dessus d'une feuille, un seul à la fois, trois lignes au plus sur toute sa largeur. Sur un écran de 320 px en texte « Très grand », un long message y couvrait la croix, un champ ou un choix ; deux au même moment cachaient la croix jusque sur un iPhone à encoche. Ceux de plus de 72 caractères sont raccourcis, et ceux qui disaient encore « vous » disent « tu ». Place : 38 Ko retrouvés avant d'ajouter ces dessins, dont 7,5 Ko de code, sans retirer d'écran ([`code-quality.md`](docs/architecture/code-quality.md)).
- ✅ **v10.16.0 — Les premiers jours** : tant que rien n'est enregistré, Progression (courbe de force, carte des muscles), Records et Amis (défi de la semaine, fil) montrent un exemple : encadré, titré « Exemple », avec des noms et des chiffres inventés, et la page le dit. Rien ne s'y touche ; il s'en va avec la première séance, le premier record ou le premier ami. « Importer mon historique », sur Progression et Records encore vides : le fichier de Strong ou de Hevy est lu sur l'appareil, et la page se remplit aussitôt ; un autre fichier est refusé en disant lequel choisir, et une sauvegarde Kinetic est renvoyée au Profil, qui la montre avant de remplacer quoi que ce soit ([`import-shortcut.ts`](apps/web/src/components/import-shortcut.ts)). Messages brefs : quand une feuille est ouverte, ils passent en haut de l'écran. En bas, un message de trois lignes couvrait un bouton ou un champ dans 16 feuilles sur 20, et « Profil créé » le faisait au premier lancement par un lien reçu. Téléphones à encoche : une feuille haute montait jusque sous l'encoche, et « Annuler », affiché six secondes après l'ajout d'un aliment, tombait sur la croix : fermer la feuille retirait l'aliment. Une bande reste libre au-dessus des feuilles, et l'encoche est simulée dans les essais des trois navigateurs.
- ✅ **v10.15.3 — Un lien reçu ouvre l'app sur Android, une séance reprise avec ses charges** : sur Android, une séance, un profil ou l'invitation d'un ami touchés dans un message s'ouvrent directement dans l'app installée, plus dans le navigateur (l'adresse `/partage` est réservée aux liens envoyés, et le site déclare la signature de l'app : [`ANDROID.md`](ANDROID.md), « Links opened by the app ») ; les anciens liens restent lus partout, et sur iPhone, Apple réserve cette ouverture directe aux comptes développeur payants. « Reprendre la dernière séance » et « Refaire » : une séance du programme suivi revient avec ses séries et ses charges du jour, allégées en semaine de récupération, et compte pour lui. Corrigés : Safari, un lien ouvert dans un onglet où Kinetic tournait déjà n'était pas toujours montré ; lien coupé par une messagerie, l'accueil s'ouvrait sans un mot ; Android, app arrêtée par le téléphone puis rouverte, son premier raccourci ou lien était rejoué (un verre d'eau pouvait compter deux fois) ; adresse inconnue du site, « Page introuvable » de Kinetic au lieu d'une page en anglais ; Health Connect, le lien vers la page de confidentialité ne menait plus nulle part. Code de l'app allégé de 6 Kio, sans rien changer à l'écran.
- ✅ **v10.15.2 — Arrêter un programme, coller un lien reçu** : « Arrêter ce programme » (Programmes, Mon programme) rend l'accueil et Séances aux modèles, sans en choisir un autre ; séances et 1RM gardés, et il peut être repris. « Coller un lien reçu » (Séances, Modèles) ouvre la séance ou le profil envoyés, même collés avec tout le message : sur iPhone, le site placé sur l'écran d'accueil garde ses données à part et un lien s'y ouvre dans Safari, qui propose désormais « Copier le lien ». Petits défauts corrigés : tous les succès d'une séance dans un seul message, et la page remonte au résumé ; écran de 320 px avec le texte « Très grand », les séries faites et « Quitter le mode salle » ne s'étalent plus ; téléphone lent, la place de la carte du jour est prise d'avance, et une réponse donnée à « Forme du jour » pendant la lecture compte ; le bandeau « Mode hors ligne » laisse passer les appuis ; anciennes mesures entières sur ordinateur ; sauvegarde faite pendant la démo sans ses données fictives.
- ✅ **v10.15.1 — Une séance ou un profil partagés par un lien** : « Partager ce modèle » envoie un lien qui s'ouvre chez l'autre, depuis l'app installée aussi (il portait l'adresse interne de l'app, `localhost`). La séance reçue se regarde avant de rejoindre les modèles, avec ses images 3D, ses supersets, ses poids visés et les exercices créés à la main ; elle attend si l'on n'est pas encore entré dans l'app. Le profil partagé s'affiche à l'arrivée : niveau, séances, série, meilleures charges. Tout est dans le lien, après le « # », que le navigateur n'envoie pas au site ; il est deux fois plus court qu'avant (200 caractères pour sept exercices), un lien coupé en route est reconnu, les anciens restent lus ([`share-link.domain.ts`](packages/core/src/domain/share-link.domain.ts)). iPhone : un lien ou un raccourci déjà traité ne revient plus quand l'app se recharge (un verre d'eau pouvait compter deux fois).
- ✅ **v10.15.0 — Programme publié suivi** : l'accueil, Séances, le rappel, les raccourcis et l'échauffement ciblé lancent sa séance du jour, avec ses exercices et ses charges, série par série (montée, séries légères, série au maximum « 5+ », dite aussi en mode salle). Les charges avancent selon les règles de chaque programme, relues dans leurs guides (sources en tête de [`programs-catalog.domain.ts`](packages/core/src/domain/programs-catalog.domain.ts), règles dans [`program-progress.domain.ts`](packages/core/src/domain/program-progress.domain.ts)) : réussite, répétitions manquées, semaine de récupération, reprise après une pause. Rien d'autre n'est enregistré que la marque posée sur chaque séance ; la semaine avance le lundi, si une séance a été faite. 1RM vide : estimé d'après les séances. Madcow et nSuns rétablis comme les originaux (vendredi de Madcow, second exercice de nSuns), Starting Strength aligné sur ses guides (+2,5 kg par séance réussie, −10 % après deux échecs). Programmes : « Commencer », « Faite ✓ », jours du planning, « Passer à cette semaine ». Des mois simulés avec chaque programme vérifient les charges annoncées, sans fausse baisse de force ni fausse stagnation. Corrigés : deux 1RM tapés coup sur coup (le premier pouvait se perdre), volume de la séance coupé sur petit écran.
- ✅ **v10.14.0 — Programmes publiés** : séances nommées en français d'après leur mouvement (« Développé couché », « Jour léger »), sans jour de la semaine dans le nom, puisque le planning les déplace ; les anciens noms restent reconnus dans l'historique et les modèles. « Conseillé pour ton objectif » aide à choisir : par objectif, un programme débutant et un intermédiaire, ceux qui font la plus grande part de leurs répétitions dans la fourchette de l'objectif (recalculé par un test). Jour prévu à côté de chaque séance, noms de la semaine entiers sur petit écran et en grand texte, descriptions sans « AMRAP » ni « T1 / T2 », GZCLP classé « Débutant » comme dans ses guides. Android : « Continuer avec Google » ouvre toujours sa page ; sur un téléphone occupé à cet instant, un écran vide pouvait rester par-dessus l'app (plugin corrigé, [`ANDROID.md`](ANDROID.md)).
- ✅ **v10.13.0 — Mensurations** : le mannequin montre où passer le mètre pour chacune des 11 mesures (image fixe, ouverte en grand sur place, tournée du doigt, ruban déroulé). « Voir la démo » proposée dans l'app publiée, à une app vide et sans compte : jamais mêlée à de vraies données, à la sauvegarde automatique ni à un compte, et sortie sans reste ([`docs/architecture/sync.md`](docs/architecture/sync.md), « Démo »). Safari 27 : les formulaires demandés arrivent à l'écran. « Très grand » texte sur petit écran : chaque champ se lit en entier. Corrigés : « Plus tard » sur l'accueil de bienvenue, total d'XP en retard après un bonus, semaine après une séance supprimée.
- ✅ **v10.12.1 — Pages montrées complètes** : le titre d'abord, le reste une fois les données lues (deux secondes au plus), sans « Aucune séance », « Configurer mon profil » ni « 0 % » d'un instant ; un vrai profil vide garde ses écrans d'accueil. Lectures groupées : Séances, Progression et Mobilité plus rapides. iPhone, retour par glissement : la copie de la page d'avant, désormais identique à la page (titres, boutons choisis), reste à l'écran jusqu'à ce que la vraie soit complète et à sa place ; un onglet touché pendant le retour reste ouvert. Safari 15 et 16 : « Retour » retrouve la bonne hauteur, même quand la page quittée était plus courte. « Plus tard », sur la carte de mise à jour, est enregistré avant qu'elle parte.
- ✅ **v10.12.0 — Séances par paires** : 202 des 244 exercices classés selon la partie du mouvement la plus dure (muscle étiré ou contracté, [`docs/etirement-contraction.md`](docs/etirement-contraction.md) ; restent à part cardio, maintiens et corps entier), étiquette dans les modèles, la recherche, la fiche et « Mon programme » ; générateur, programmes et modèles fournis mettent, pour chaque muscle, un exercice de chaque sorte. « À compléter » dit ce qui manque à un modèle ; un exercice remplacé l'est d'abord par un du même type. « Mon programme » : la séance correspond au jour prévu (dos = tirages), l'accueil, Séances, les raccourcis et le rappel la suivent ; lire un programme publié ne remplace plus celui qu'on suit. Écrans Programmes refaits : phrase courte, jours d'entraînement, corps en 3D. Bilan en histoire : chaque page tient à l'écran sur petit téléphone et en grand texte. Encart « Installer Kinetic » : ne prend plus un appui déjà parti. Démarrage un peu plus léger.
- ✅ **v10.11.0 — Images 3D des exercices** : le mannequin à l'instant le plus parlant du geste dans le choix d'exercice, la séance, l'historique, les records, les modèles et la mobilité ; toucher l'image ouvre la fiche. Séance du jour : un corps montre les muscles qui vont travailler ; exercice perso : ses muscles en couleur. Dessinées une à une quand elles approchent de l'écran, sans fichier d'image ; sans 3D, les listes restent comme avant. Noms d'exercice entiers en séance, sans mot court coupé (« rou-main ») sur iPhone et Android, modèles sans débordement sur petit écran. App un peu plus légère : les fichiers du démarrage ne sont plus redemandés par chaque page.
- ✅ **v10.10.0 — Carte des muscles sur le mannequin 3D** (accueil, Progression, bilan) : de face et de dos, volume ou récupération, un muscle touché ouvre son détail. Une image fixe, chargée et dessinée seulement quand elle approche de l'écran ; la silhouette à plat sans 3D. Corps, légende et barres : une seule échelle de couleurs. Programme : flèche « déplacée » nette sur iPhone.
- ✅ **v10.9.0 — Mobilité en 3D** : les 53 mouvements et les 8 tests d'amplitude montrés par le même mannequin, dans leur fiche et pendant la routine guidée, où il suit le côté en cours. Petits écrans et grand texte : boutons de la routine et du minuteur toujours à l'écran, charge, reps, RPE et noms d'exercices lus en entier, titre jamais sur « Retour ». Textes secondaires plus contrastés (4,5:1 au moins, vérifié par un test). Pose tenue : trois fois moins d'images dessinées, pour la batterie. iPhone avant iOS 18 : flou des barres rétabli ; iOS 15 : anneaux, onglets et recherche d'aliments de marque (vérifiés dans un vrai Safari 15.4). Application iPhone : l'encart « Installer Kinetic », destiné au site, ne s'y affiche plus. 52 gestes d'exercices corrigés (membres dans le corps, genoux croisés, coudes trop hauts) : deux tests l'interdisent désormais. Textes : ni « : » ni « kg » seul en début de ligne.
- ✅ **v10.8.0 — Exercices en 3D** : un mannequin animé fait le geste des 244 exercices, matériel compris, muscles travaillés en couleur ; pause, rotation au doigt, dans la recherche et en séance, hors réseau compris. Corps et mouvements faits pour Kinetic, sans bibliothèque ([`docs/mannequin-3d.md`](docs/mannequin-3d.md)). Appareil sans 3D : le schéma prend sa place. Aussi : petit écran et grand texte, plus aucun chiffre sur un bouton ou hors de son anneau (mode salle, minuteurs, séance).
- ✅ **v10.7.3 — App allégée sans changement visible** : site −200 Ko (206 Ko de marge), Android de 12 à 4 Mo ; copie hors ligne réparée après une coupure (Safari).
- ✅ **v10.7.2 — Import Strong et Hevy fidèle** (durées, exports français, dates en lettres) ; petits écrans et grand texte ; textes relus.
- ✅ **v10.7.1 — Site** : app entière disponible hors ligne dès la première visite, mise à jour tout ou rien ; régularité comptée depuis la première séance.
- ✅ **v10.7.0 — Un repas en une phrase**, le geste expliqué pour les 244 exercices, remplacement par un exercice du même geste (les séries faites restent sur l'exercice d'origine), séance générée équilibrée, import Strong et Hevy élargi, petits écrans et grand texte. Audit complet : restauration tout ou rien, connexion par lien protégée, séance commencée jamais effacée, records et jours d'affilée justes, poids tapés avec un point, débuts sur l'app, long historique plus fluide.
- ✅ **v10.6.0 — Tout renseigner facilement** : catalogue de 244 exercices (tous avec schéma) et 578 aliments, recherche qui tolère les fautes, création sur place, aliments de marque à la demande.
- ✅ **v10.5.0 — Exercices un côté à la fois** : choix en séance et dans les modèles, reps par côté, historique et records séparés, volume des deux côtés.
- ✅ **v10.4.0 — Bilan de l'année sur la barre** : à chaque page un disque tombe avec sa statistique et se charge, un athlète la soulève à la fin.
- ✅ **v10.3.0 — Séance plus rapide à noter** : la série faite est reproposée, « + Série » toujours à l'écran, exercice suivant en un appui ; parcours réels testés (app tuée, hors réseau, téléphone verrouillé).
- ✅ **v10.2.0 — Point de la semaine** (Nutrition) : calories, protéines et poids résumés avec une seule correction ; objectif recalculé quand le poids a changé ; le coach regarde l'assiette avant de changer un exercice.
- ✅ **v10.1.0 — Coach aligné sur les ouvrages de musculation** : effort et repos selon l'exercice, séries ajoutées par paliers, semaine allégée en séries, bases vérifiées avant de parler de stagnation.
- ✅ **v10.0.0 — Version 10** : coach du jour (accueil, Séances, séance), conseils réglés sur six mois simulés, résumé de fin de séance, récapitulatif animé de l’année, pages longues raccourcies ; mise à jour depuis 9.99.0 et 9.99.5 vérifiée sans perte (séance en cours comprise).

### Versions 9.87 à 9.99

- ✅ **v9.99.7 — Séances** : séance du jour en tête (même décision que l’accueil), résumé de fin de séance (ce qui a progressé, la suite prévue par le coach) ; Bilan condensé (5,5 → 3,6 écrans) ; source AltStore gratuite publiée avec chaque version.
- ✅ **v9.99.6 — Coach du jour** (séance normale, allégée ou repos) dans la carte de l’accueil, réglé sur six mois simulés ; signes de fatigue avant la semaine allégée ; récapitulatif animé de l’année et du mois (Bilan).
- ✅ **v9.99.5 — Un coach qui ne se contredit plus** : une seule décision par exercice
  (`exercise-decision.domain`), la même dans Séances et Progression : ordre fixe (reprise, deux échecs,
  montée, fatigue, stagnation), séances allégées ignorées, effort non noté jamais pris pour une
  baisse, reps en recul détectées, stagnation remise à zéro après trois semaines d'arrêt.
  Vérifié sur huit profils simulés, 40 tirages chacun.
- ✅ **v9.99.4 — Schémas des exercices** : les 132 exercices du catalogue ont un schéma (65 auparavant,
  dont plusieurs empruntés à un exercice voisin), avec la position de départ et celle d'arrivée.
- ✅ **v9.99.3 — De la place dans l'app** : pages secondaires livrées par groupes
  (`page-groups.ts`, −15 KiB gzip), copies de `index.html` propres au site retirées de l'app
  installée (−0,5 Mo avant compression). Aucun changement à l'écran.
- ✅ **v9.99.2 — Données mieux protégées** : app installée, liste de serveurs autorisés ; copie Google limitée aux sauvegardes, chiffrées ; reprise proposée après une réinstallation ; « Effacer » emporte les sauvegardes automatiques ; chaque page ne se charge plus deux fois.
- ✅ **v9.99.1 — Nouvelle version annoncée** : app installée par fichier (APK, IPA), l'accueil prévient quand une nouvelle version est publiée ; numéro de version en bas du Profil.
- ✅ **v9.99.0 — Accueil et Progression dans l’ordre** : Accueil (forme en une question à la fois, journée avant semaine) et Progression (courbes avant les bilans, 2 objectifs d'abord).
- ✅ **v9.98.0 — Séances dans l’ordre** (historique avant les courbes), Mobilité et historique nutrition raccourcis, vocabulaire unifié (« modèle », « série »).
- ✅ **v9.97.0 — Bilan, Records et Récupération raccourcis** : la conclusion d'abord.
- ✅ **v9.96.0 — Succès, Mensurations et Tout Kinetic raccourcis** : l'essentiel d'abord.
- ✅ **v9.95.0 — Réglages touchés dès l'ouverture gardés** (objectif de poids, disques, eau).
- ✅ **v9.94.0 — Eau, 1RM et objectifs de la semaine protégés** après une lecture ratée.
- ✅ **v9.93.0 — Données protégées après une lecture ratée ou lente** (pesées, mensurations, favoris, réglages, tâches, modèles, minuteurs).
- ✅ **v9.92.0 — Fluidité** : formateurs de dates et nombres réutilisés, mesures des rangées de filtres groupées.
- ✅ **v9.91.0 — Poids saisi sur place** (« + Pesée ou objectif »), réglages et repères de Nutrition repliés sous le journal ; suite de l'historique toujours chargée après un changement de tri ; navigation Safari jamais annulée par un rechargement.
- ✅ **v9.90.0 — Mensurations allégées** (saisie repliée, ouverte sur place par « + Mesures ») ; Séances et Succès affichent d'abord un écran, le reste suit.
- ✅ **v9.89.0 — Accueil sans doublons** (quatre raccourcis) et onglet Séances complet : programmes, progression, records, outils, chargement et minuteurs au même endroit, courbes au-dessus de l'historique.
- ✅ **v9.88.0 — Profil rangé en trois vues** : Moi, Réglages et Données, au lieu d'une page de près de cinq écrans.
- ✅ **v9.87.0 — Navigation remise en ordre**, sans changer le style : « Retour » rouvre la page à la hauteur où on l'avait laissée, chaque page appartient à un onglet qui reste allumé, et Séances mène à Programmes, Progression, Records et Outils.

### Versions 9.28 à 9.86

- ✅ **v9.86.0 — Retour, capteur et publication** : le retour (Android, navigateur) ferme la feuille, le menu ou la visite ouverts au lieu de quitter la page ; mesure d'angle rétablie sur le site (Permissions-Policy) ; une version n'est publiée que si la CI du commit est verte.
- ✅ **v9.85.0 — Fiabilité sur iPhone** : bouton du code-barres nommé « Chercher ce code-barres » (plus de doublon « Chercher ») ; suite e2e iPhone (WebKit) reproduite en local, huit tests instables corrigés à la cause (attente du vrai rechargement après « Voir la démo » ou une restauration, synchro automatique plus rapide que prévu, requêtes annulées par la navigation, horloge posée dès le départ).
- ✅ **v9.84.0 — Champs de formulaire nommés** : 54 champs reçoivent un nom (saisie automatique, accessibilité, Lighthouse) ; test statique sur tous les gabarits et contrôle e2e du panneau Problèmes de Chrome sur 11 pages avec données de démo ; le décompte (mobilité, minuteur) se fige à l'instant exact de la pause.
- ✅ **v9.83.0 — Pages plus fluides** : Séances ne construit plus le détail caché de chaque séance (6 500 → 1 400 éléments, blocage ÷ 6), Progression n'affiche que l'onglet ouvert (2 250 → 470) ; « + Mesures » et la remise en haut des pages ne s'annulent plus ; budget de DOM vérifié par les tests.
- ✅ **v9.82.0 — Relecture professionnelle de la mobilité** : fiche de relecture générée depuis le contenu réel (80 éléments), relectures tracées (qui, profession, date, empreinte du texte relu), périmées dès que le texte change ; l'app affiche « Pas encore relu par un professionnel de santé » tant que ce n'est pas fait.
- ✅ **v9.81.0 — Parcours réels testés de bout en bout** : synchronisation entre deux appareils (fusion sans perte), scan alimentaire (Open Food Facts : trouvé, inconnu, hors ligne), autorisations de notifications accordées, refusées ou déjà bloquées.
- ✅ **v9.80.0 — Alertes techniques comprises et corrigées** : alerte « FencedFrame » venue d'Alpine (lecture de window.fence au démarrage) écartée au build ; lueur ambiante sortie de position fixed (page plus peinte deux fois : mémoire GPU des tuiles divisée par ~2).
- ✅ **v9.79.0 — Rien de caché en bas d'écran** : contrôle automatique de chaque page (320 et 390 px, zone de sécurité iPhone simulée, bandeau de séance, minuteur de repos) ; notifications et « Série supprimée » passent au-dessus du minuteur de repos ; Android bord-à-bord annoncé d'avance (SystemBars).
- ✅ **v9.78.0 — Démarrage plus rapide** : premier lancement direct sur l'accueil de bienvenue, feuille de style avant les scripts, pas de cascade au premier écran, message de démarrage lent avec « Recharger », écran de lancement natif gardé jusqu'à la première page (LCP mesuré 2,5 s → 1,6 s en 4G lente).
- ✅ **v9.77.0 — Code et contenu mesurés à part** : mouvements de Mobilité, glossaire et consignes d'exécution dans des lots `data-…` avec leur propre budget (26,3 / 32 KiB) ; le budget du code repasse de 506,0 à 480,1 / 512 KiB. 5 méthodes jamais utilisées retirées.
- ✅ **v9.76.0 — Corriger une série en un geste** : dans l'historique, toucher une série ouvre sa feuille ; « Enregistrer » corrige la séance aussitôt (64 × 10 → 64 × 6), sans passer par « Modifier ». Correctif : la liste se met à jour sans recharger.
- ✅ **v9.75.0 — Aperçu de la prochaine séance** : dans Modèles, l'œil montre pour chaque exercice la cible du coach (charge × reps) et la dernière fois, plus l'échéance de la semaine allégée ; « Commencer cette séance » la lance.
- ✅ **v9.74.0 — Import Strong et Hevy rattaché au catalogue** : « Bench Press (Barbell) », « Lat Pulldown (Cable) »… rejoignent les exercices de Kinetic (muscles, records, coach) au lieu de créer des doublons sans muscles ; rapport d'import plus lisible.
- ✅ **v9.73.0 — Plus léger et e2e fiabilisés** : nouveautés limitées aux 5 dernières versions (−3,8 KiB de JS) ; le démarrage d'une séance ne vole plus le focus si l'utilisateur a déjà agi ; navigation hors ligne retentée dans le test.
- ✅ **v9.72.0 — iPhone via le site** : connexion par le code du mail (le lien s'ouvre dans Safari, pas dans l'app de l'écran d'accueil), bannière d'installation pour iPad et Chrome/Firefox sur iPhone, encadré Rappels dans Profil.
- ✅ **v9.71.0 — Réactions rapides 💪 🔥 👏** : une réaction par séance d'ami, changeable ou retirée ; migration 013 non destructive (react_with), l'app garde le 💪 seul tant qu'elle n'est pas appliquée.
- ✅ **v9.70.0 — Défi de la semaine entre amis** : classement au nombre de séances depuis lundi (tonnage pour départager), toi compris, calculé sur l'appareil à partir des séances partagées.
- ✅ **v9.69.0 — Carte « Tes données » sur l'accueil** : synchro à reprendre (reconnexion, éléments bloqués, hors ligne) ou rappel de sauvegarde après 30 jours sans compte, avec « Plus tard ».
- ✅ **v9.68.0 — Volume dans l'historique d'exercice et tests à date fixe** : volume par séance et comparaison semaine contre semaine dans la fiche Historique ; démo e2e figée au mercredi 16 décembre 2026.
- ✅ **v9.67.0 — Charge max disponible** : par exercice, depuis « Pourquoi ? » (« Je n'ai pas plus lourd », ±, Retirer), synchronisée champ par champ. Le coach ne la dépasse jamais ; une fois atteinte, il fait progresser en reps, puis tempo, pause ou série de plus.
- ✅ **v9.66.0 — Montée à une charge bien plus lourde** : séries à +15 % ou plus, trop courtes pour la fourchette (dips 112,5 kg × 3) : progression sur cette charge de 6 à 10 reps (bas de l'hypertrophie), puis un pas, au lieu de « × 15 ».
- ✅ **v9.65.0 — Coach réglé sur de vraies séances** : relu sur deux sauvegardes réelles. RPE 10 habituelle jugée aux reps et aux charges (plus de décharge en série), plage de reps qui suit un passage voulu à plus lourd, séries lestées de fin d'exercice hors référence, poulies et machines calées sur les plaques déjà notées, demi-reps arrondies.
- ✅ **v9.64.0** — App plus légère : minification terser (−10,2 KiB de JS, −3,3 KiB au démarrage) et gabarits de pages compactés (−3,1 KiB). Guide du site web gratuit (Vercel) pour l'iPhone sans AltStore.
- ✅ **v9.63.0** — Séances › Historique › Évolution d'un modèle : la liste par exercice suit la mesure choisie (Volume en kg, Reps, RPE), plus seulement la meilleure série.
- ✅ **v9.62.1** — Coach : « reprise après une pause » seulement si l'écart dépasse d'une semaine ton rythme habituel sur l'exercice (une rotation où l'exercice revient tous les 10 jours n'est plus vue comme une pause).
- ✅ **v9.62.0** — Coach plus clair : la semaine plus légère part de ta charge actuelle (plus jamais au-dessus) ; l'historique affiche ↑ quand la meilleure série est égale mais la séance plus fournie. Déploiement des fonctions Supabase depuis GitHub.
- ✅ **v9.61.0 — Complexité 35 → 30 et comptes jetables** : six fonctions découpées
  (synchro, charge proposée, bilan mensuel, semaine, rapport PDF), seuil ESLint à 30 ;
  guide `docs/ops/MISE-EN-PRODUCTION.md` étape 7 (réglages Supabase sans code, étapes du
  CAPTCHA Turnstile).
- ✅ **v9.60.0 — Semaine allégée (périodisation)** : proposée dans Séances après 6 semaines
  d'entraînement d'affilée (2 séances ou plus) ; 7 jours où chaque séance est « Alléger »
  (−10 %, une série de moins, marquée allégée), « Plus tard », « Arrêter »
  (`deload.domain.ts`).
- ✅ **v9.59.0 — Bilan 16 semaines actionnable** : boutons « +1 série » (muscle sous-entraîné
  sans progrès) et « Essayer une variante » (exercice qui stagne) appliqués au modèle le plus
  utilisé, annulables ; pas de nouvelle proposition sur un modèle ou un muscle ajusté depuis
  moins de 14 jours (`reviewActions`, `applyReviewAction`).
- ✅ **v9.58.0 — Gabarit Séances découpé** : `seances.html` passe de 3 660 à moins de
  1 000 lignes ; cinq blocs `pages/seances/*.html` recollés au build et en dev
  (`apps/web/page-includes.ts`), HTML servi inchangé ; garde-fou `page-includes.test.ts`.
- ✅ **v9.57.0 — Duplications retirées** (QA-14) : `lib/notify.ts` seul émetteur des
  notifications, `lib/plain.ts` pour les copies sans proxy Alpine, `lib/platform.ts` pour
  détecter l'app installée sans Capacitor ; garde-fou `qa14-duplication.test.ts`.
- ✅ **v9.56.0 — Stockage plein guidé et fiabilité** (F9q, QA-08, QA-12, PERF-11) : encart
  « Stockage plein » dans Séances (place occupée, photos à exporter, nettoyage sans
  risque) ; échec des « récents » de nutrition signalé ; ids des pages via `ids.ts` ;
  cache des séances invalidé par la restauration ; guide `docs/ops/MISE-EN-PRODUCTION.md`.
- ✅ **v9.55.0 — Page Séances découpée** (QA-11) : `seances.page.ts` passe de 4 593 à
  moins de 1 800 lignes ; 13 tranches thématiques `pages/seances/*.ts` (interface
  `this: SeancesPage`), méthodes et gabarit inchangés ; garde-fou `seances-slices.test.ts`.
- ✅ **v9.54.0 — Tests vérifiés par TypeScript** (QA-06) : `tsconfig.tests.json` et
  `pnpm typecheck:tests`, ajouté à `pnpm typecheck` (CI, pre-push) ; les 475 erreurs de type
  des tests corrigées (mocks typés, données de test complètes), sans assouplir de règle.
- ✅ **v9.53.0 — Bilan d'entraînement 16 semaines** (Progression › Volume,
  `training-review.domain.ts`) : niveau tiré de l'historique (débutant < 6 mois,
  intermédiaire < 24, avancé) qui règle le seuil de stagnation durable (6, 8 ou 12 semaines
  sans nouveau meilleur) ; charges proposées rejouées séance par séance (`planNextLoad`
  avec l'historique d'avant) et comparées à la série de tête réelle (atteintes, dépassées,
  manquées ; calibrage par exercice) ; volume par muscle confronté au progrès de ses
  exercices (ajouter, varier, réduire, garder).
- ✅ **v9.52.0 — Le coach rend des comptes** : bilan des conseils sur 90 jours
  (`coach-outcomes.domain.ts`) à partir des données déjà gardées — niveau du jour, adaptation
  choisie dans la séance, check-in du lendemain : conseils suivis ou non, séance suivante qui
  tient la référence (e1RM à 2 % près), forme du lendemain, part de signaux sans conseil.
  Affiché dans Récupération › Lecture croisée, joignable (case décochée par défaut, des
  nombres seulement) au retour « Une idée, un souci ? » pour régler les seuils avec les
  bêta-testeurs. Moins d'alertes : la ligne du coach n'apparaît sur l'accueil que si elle
  change quelque chose (`coachOnHome`). Historique du coach gardé 120 jours.
- ✅ **v9.51.0 — Accueil plus léger** : un seul compteur de séances (« Cette semaine »),
  dont l'objectif suit le programme suivi (4 prévues → « /4 », bonus de la semaine compris ;
  `effectiveSessionTarget`) ; Objectifs semaine, tonnage et série réunis dans cette carte ;
  pas de deuxième rangée de jours quand le programme affiche déjà la sienne ; raccourcis
  dans une seule carte de 8 pastilles (dont « Tout voir ») ; fil des amis sous les
  raccourcis. Aucune fonctionnalité retirée.
- ✅ **v9.50.0 — Compte et sauvegardes plus sûrs** : supprimer son compte demande une
  connexion de moins de 10 minutes (claim `amr`, bouton « Me reconnecter » qui rouvre la
  suppression) ; la restauration d'une sauvegarde fusionne clé par clé avec les règles de la
  synchronisation (pesées, mensurations, photos et repas notés depuis la sauvegarde gardés,
  suppressions respectées).
- ✅ **v9.49.0 — Repères d'entraînement et retours** : séries dures par muscle et par
  semaine face à la plage de l'objectif (Progression › Volume, `weekly-volume.domain.ts`) ;
  objectif principal modifiable dans Profil, qui marque splits et programmes conseillés
  (`goal-guide.domain.ts`) ; reprise après une pause (−10 % après 10 jours sans
  l'exercice, −15 % après 28, retour à la charge d'avant dès la séance réussie) ;
  4 schémas de plus et 71 exercices illustrés ; « Une idée, un souci ? » (message partagé
  par le téléphone, ticket GitHub) et comptage anonyme des écrans, facultatif et local ;
  workflow TestFlight prêt (inactif sans secrets Apple, `docs/testflight.md`) ; e2e : démo
  partagée (`tests/e2e/support/demo.ts`) et restauration complète de bout en bout.
- ✅ **v9.48.0 — Accueil et Profil allégés** : « Personnaliser l'accueil » (bas de l'accueil
  ou Profil › Préférences) masque les cartes facultatives — amis, récupération, eau,
  muscles, défi, objectif de force, objectifs semaine (`home-cards.domain.ts`, préférence
  de l'appareil, masquage en CSS). Doublons retirés : carte Niveau (dans l'anneau
  « Cette semaine » et en tête du Profil), série sur une ligne au lieu de deux tuiles, XP
  non répétée dans le Profil. Profil : Explorer en tête, récompenses repliées (la prochaine
  seulement), couleur d'accent dans Préférences.
- ✅ **v9.47.0 — Navigation** : page « Tout Kinetic » (`/explorer`, bouton en haut de
  l'accueil et Profil › Explorer) : chaque fonctionnalité par thème, où la trouver d'habitude
  et une recherche par synonymes (`APP_MAP`, `searchAppMap`). « Retour » revient à l'écran
  d'où l'on vient (sinon son lien habituel). Accueil : tuile Mobilité à la place de Poids
  (déjà un onglet). Visite guidée réécrite : 10 étapes sur les fonctionnalités phares
  (séance du jour, forme du jour, chaque onglet, progression, gestes, « Tout Kinetic »).
- ✅ **v9.46.0 — Repas pris dehors** : « Journée impossible à noter » dans le journal d'un jour
  passé ou d'aujourd'hui : ses aliments restent, mais elle sort des moyennes, du graphique,
  de la maintenance estimée, de l'alerte de stagnation et du coach (« Non comptée » dans
  l'historique ; synchronisé, `kinetic:nutrition:unloggable`, la décision la plus récente
  gagne). Base d'aliments : 190 plats ajoutés (boulangerie, restaurant, fast-food, desserts,
  apéritif, boissons, sauces) avec portions usuelles ; recherche sans accents, en plusieurs
  mots et par surnoms (« chocolatine », « mcdo ») ; calories d'une portion sous chaque
  résultat.
- ✅ **v9.45.0 — Routine modifiable, historique de mobilité** : Récupération › Routine,
  « Modifier » puis une tâche ouvre sa fiche (titre, icône, XP, priorité ; retirer, ou revenir
  à la tâche d'origine). Les tâches automatiques gardent leur titre. Modifications
  synchronisées (`kinetic:vitalite:task-edits`, la plus récente gagne). Carte « Régularité »
  par tâche. Mobilité : écran « Historique et progrès » (`?historique=1` : totaux, plus longue
  série, minutes par semaine sur 12 semaines, progrès de chaque test, toutes les routines) et
  courbe d'évolution sur chaque test d'amplitude.
- ✅ **v9.44.0 — Favoris par repas** : un favori garde les repas où il a été épinglé ou
  ajouté ; l'onglet Favoris d'un repas ne montre que les siens (« Voir les favoris des autres
  repas » pour le reste). L'étoile agit sur le repas en cours. Favoris d'avant : repas
  retrouvés dans les 28 derniers jours du journal, sinon montrés partout.
- ✅ **v9.43.0 — Nouveautés et consignes de mesure** : au premier lancement après une mise
  à jour, l'accueil montre « Nouveautés de la version … » (versions plus récentes que la
  dernière vue, 3 au plus ; rien après une première installation). Chaque version a son
  entrée dans `RELEASE_NOTES`, vérifiée par un test. Mensurations : sous chaque mesure, où
  placer le ruban (repère précis, lu avec le champ), et le guide « Comment mesurer » rappelle
  les conditions (matin, à jeun, debout, ruban horizontal, miroir).
- ✅ **v9.42.0 — Viandes et poissons cuits** : les valeurs de la base étaient celles du cru,
  sans le dire ; elles s'appellent désormais « … cru(e) » et 8 versions cuites s'ajoutent
  (poulet blanc et cuisse, bœuf haché 5 % et steak, dinde, porc, saumon, cabillaud ;
  CIQUAL, steak calculé depuis le cru). Peser cuit et noter cru sous-estimait les calories
  jusqu'à un quart environ. Les anciens noms gardent leurs portions (journal, récents, favoris).
- ✅ **v9.41.0 — Poids qui stagne : objectif recalculé** (perte et prise) : sur les 28
  derniers jours (au moins 3 semaines notées, 4 pesées sur 14 jours), si le poids ne baisse
  pas (perte) ou ne monte pas (prise) d'au moins 0,1 kg/sem, Nutrition affiche « Ton poids
  ne baisse / monte pas ». Apports du mauvais côté de l'objectif : conseil de le tenir
  d'abord. Sinon, nouvel objectif calculé sur la maintenance mesurée (apports − pente des
  pesées × 7 700 kcal/kg), même écart que le plan et mêmes planchers, pas de 500 kcal au
  plus ; « Passer à … kcal » l'applique (gardé et synchronisé), « Plus tard » l'écarte
  7 jours, « Revenir au calcul standard » rend la formule. Pas de nouvelle proposition
  pendant 3 semaines après un ajustement.
- ✅ **v9.40.0 — Tests de mobilité mesurés au téléphone** : deux tests en degrés, « Angle du
  tibia en fente » et « Bras levé, angle mesuré ». L'accéléromètre lit l'angle du segment
  (téléphone posé sur le tibia ou tenu contre l'avant-bras), le retient une fois stable et
  le situe face à la moyenne publiée (tibia ≈ 30° ± 5°, Banwell 2019 ; bras ≈ 160°, Gill
  2020). Sources vérifiées : Bennell 1998, Banwell 2019, Shimizu 2022, Gill 2020, Fleisig 2022. Saisie à la main possible (appli de niveau). Pas de mesure de distance au mur (aucun
  capteur fiable côté web) ni de vidéos d'autres applis (droits) : protocole et repères
  sourcés à la place.
- ✅ **v9.39.0 — Évolution d'un modèle** (demande d'un bêta-testeur) : Séances › Historique
  filtré sur un modèle (ou menu du modèle › « Évolution ») : courbe par séance de la force
  (e1RM à exercices égaux, en % depuis la première séance de la période), du volume, des
  reps et du RPE moyen ; bilan des 3 dernières séances contre les 3 premières ; périodes
  3 mois / 6 mois / 1 an / tout ; détail par exercice (meilleure série, avant → après).
- ✅ **v9.38.0 — Coach : techniques d'intensification** : séries dégressives et rest-pause
  (bouton « Technique » de la saisie, feuille de correction, marques « Dégr. » / « RP »,
  import Strong « D » et Hevy « dropset », export CSV) : comptées dans le volume, jamais
  référence de montée en charge (des mini-séries ne bloquent plus la hausse) ; plateau :
  pistes « une série de plus » (1 à 5 séries, sans fatigue) et technique sur la dernière
  série selon le matériel (dégressive machine/poulie, rest-pause haltères/kettlebell/poids
  du corps ; jamais à la barre ni sur squat/soulevé/presse) ; poids du corps : lest ou
  variante proposés au-delà de la fourchette.
- ✅ **v9.37.3 — Palier 3 : thème Cyber** : l'ex-« Coach Avancé », qui ne débloquait plus
  rien (le coach est ouvert à tous), ouvre le choix de couleur avec Cyber ; Violet, Phoenix
  et Fantôme restent au niveau 7.
- ✅ **v9.37.2 — Fiabilité, robustesse, ergonomie** : jours et semaines comptés en heure
  locale (une séance à 0 h 30 n'est plus rangée la veille, ni un lundi 0 h 30 dans la
  semaine d'avant : heatmap, série record, bilan de la semaine, séance de référence) ;
  sauvegarde JSON nettoyée à l'import (date illisible ignorée, nombres en texte relus,
  jamais de « NaN kg ») ; XP, routine, nutrition et récompenses relus après un changement
  de compte sans rechargement et après une synchro d'un autre appareil ; Récup › Routine :
  les tâches du jour avant les lectures (Forme, Lecture croisée, santé).
- ✅ **v9.37.1 — Revue technique externe** : profil validé avant tout calcul nutritionnel
  (plus de NaN), plancher calorique d'un déficit (métabolisme de base, 1200 / 1500 kcal),
  protéines calculées sur le poids d'un IMC de 25 en surpoids, macros qui font toujours le
  total annoncé, même cible à l'inscription et dans Nutrition ; titres des tâches perso
  gardés en texte brut (« & » ne s'affiche plus « &amp; ») ; OpenFoodFacts autorisé par la
  CSP web ; code mort (CSP et limite de débit côté client) retiré.
- ✅ **v9.37 — Nutrition à portée de pouce et fil des amis** : onglet « Nutrition » dans la
  barre du bas (6 onglets, lisibles dès 320 px) ; anneaux du jour étiquetés pour les lecteurs
  d'écran, « + Ajouter un repas » sous les anneaux, jour vide engageant ; fil des amis qui
  mêle séances et records récents (sans nouvel appel serveur) et carte « Fil des amis » sur
  l'accueil (compte connecté, masquée sinon).
- ✅ **v9.36 — Coach transversal** : « Adapter la séance ? » sur Séances (lot 2) ; ligne du
  coach sur l'accueil et carte « Lecture croisée » sur Récupération, chaque famille avec sa
  nature (mesure, déclaration, interprétation), sa source et sa fiabilité, « Pourquoi ? »
  partagé ; référence sur 4 semaines des cartes santé ; scores calculés marqués
  « Estimation Kinetic » ; historique du coach synchronisé (lot 3, v9.36.0).
- ✅ **v9.35.1 et v9.35.2 — Retours bêta** : modifier un exercice perso depuis un modèle ou
  une séance sans perdre sa progression ; une série seulement égale au record n'est plus un
  PR ; « Préc. », « Dernière fois » et le pré-remplissage reprennent la dernière séance du
  MÊME modèle (le skull crusher du Push ne reprend plus celui d'Épaules-bras).
- ✅ **v9.35 — Garmin** : Health Connect élargi sur Android (pesées, activités, cœur,
  calories, sommeil par phases) et clé API Personal Garmin (Body Battery, stress, VFC ;
  iPhone et Android). Priorité Garmin > Health Connect > Santé, saisies à la main jamais
  remplacées. Voir `docs/android.md`.
- ✅ **v9.34 — Apple Santé via l'app Raccourcis** (compte Apple gratuit) : « Kinetic
  Santé » importe pas, sommeil, FC au repos, VFC, pesées et mesures de séance ;
  « Kinetic Pesée » (option) envoie les pesées à Santé. Voir `docs/iphone.md`,
  `docs/raccourcis/`.
- ✅ **v9.33 — Essai Apple Santé** : IPA HealthKit séparée, inutilisable avec AltStore
  gratuit (l'accès HealthKit est retiré) ; n'est plus publiée. `/achievements` allégée.
- ✅ **v9.32 — Mobilité** : noms usuels et schémas animés (35 mouvements).
- ✅ **v9.31 — Muscle principal et secondaires** des exercices perso (½ série par
  secondaire dans l'onglet Muscles).
- ✅ **v9.30 — Historique et courbes par séance d'origine** (segments « Toutes | Legs A |
  Legs B », séance du record sur `/records`).
- ✅ **v9.29 — Montée en charge unifiée** : un seul moteur (`planNextLoad`) pour le
  pré-remplissage, le coach, « Cible » et « Proposé · Pourquoi ? » ; le poids visé du
  modèle n'est plus qu'un point de départ. Puis (v9.33) historique du modèle en cours :
  jamais une séance légère comparée à une lourde.
- ✅ **v9.28 — Mobilité** (Récup › Mobilité, `/mobilite`) : 53 mouvements, 17 routines,
  6 tests d'amplitude, lecteur guidé, échauffement suggéré d'après la séance.

---

## Archives : le plan de mai et juin 2026

Gardé pour mémoire, il ne sert plus de guide. Livré depuis : qualité du coach, Health Connect,
Apple Santé, Garmin, scanner de code-barres, défi entre amis. Abandonné : offre payante, push web, coach IA.

<details>
<summary>Voir l'ancien plan</summary>

### État vérifié au 2026-05-28 (historique)

Côté **suivi d'entraînement, l'app est quasi feature-complete**. Constaté fichier
par fichier dans `kinetic-prod` :

- **19 routes** : dashboard, seances, progression, records, plates, achievements,
  photos, mensurations, programs, glossaire, bodyweight, nutrition, vitalité,
  profile, onboarding, login, program…
- **22 domaines purs** (`packages/core/src/domain`) : progression, analytics,
  deload, strength-score, tempo, exercise-substitution, workout-generator,
  muscle-balance, achievements, heatmap, plate-calculator, workout-share,
  profile-share, goals, glossary, programs-catalog, xp, streak, task, nutrition,
  program.
- **9 stores**, **migrations 001→008** (training tables, push_subscriptions,
  ai_coach_usage, vitals RLS), **~1000+ tests** (78 fichiers, ~1182 `it()`).
- **Shell natif Android présent** : Capacitor configuré, scripts `android:*`,
  plugins installés (local-notifications, camera, haptics, share, filesystem).
  Les rappels streak sont déjà fiables sur Android (`streak-reminder.ts` utilise
  `@capacitor/local-notifications`, fallback web Notification en PWA).

Déjà livré (le blueprint Codex le listait pourtant en Phase 1/2/3) : migration
004 (+ bodyweight + weekly_goals), écran Progression + graphes, génération auto
de templates, goals (domaine + store), streak-reminder, `suggestProgression()`
branché dans seances, export branché dans profile, import Strong/Hevy, push web,
AI coach (env-gated), i18n FR/EN, timer de repos plein écran, quick-restart.

### P0 — Décisions stratégiques bloquantes

**1. Monétisation — EN COURS (2026-06-18).** Modèle free/Pro défini + **couche
d'entitlement livrée** (`entitlements.domain.ts` : `effectiveTier`/`isPro`/`canUse`/
`startTrial`, essai 7 j, `PRO_FEATURES`, limite programmes gratuits). Reste :
gates UI sur la couche insight + checkout Stripe + webhook (Edge Function Supabase

- table `subscriptions`). **Effort restant : M–L.**
  Free = log + historique (jamais gaté) + stats de base + programmes illimités. Pro
  (~4,99 €/mois) = intelligence : auto-progression, deload, analytics avancées, AI
  coach, scan nutrition, export.

**2. iOS natif + Health — ✅ TRANCHÉ.** iOS natif configuré (`apps/web/ios`),
`.ipa` publiée avec chaque version et installée par AltStore ou SideStore
(`docs/iphone.md`). Santé : Health Connect sur Android (`@capgo/capacitor-health`),
Apple Santé par l'app Raccourcis sur iPhone (v9.34, HealthKit direct impossible
avec un compte Apple gratuit), Garmin par Health Connect et l'API Personal (v9.35).

### P1 — Activer ce qui est codé mais pas live (faible coût, fort impact)

- **Push web** : pipeline VAPID réel (`lib/push.ts` + table `push_subscriptions`
  - Edge `send-push`). Reste : déployer l'Edge Function, définir
    `VITE_VAPID_PUBLIC_KEY`, tester Android + iOS-PWA. **S–M.**
- **AI coach** : `lib/ai-coach.ts` réel mais env-gated. Reste : clé API, vérifier
  le quota (migration 008), garde-fou coût. **S.**
- **Vérifier le déploiement des migrations 004→008 sur Supabase prod.** **S.**

### P2 — Qualité du moteur d'autorégulation _(✅ LIVRÉ 2026-06-18)_

L'engine fonctionne (fenêtre deload 14j, charge de départ profil-aware, deload
réduisant volume ET intensité). Les gaps identifiés sont désormais comblés :

- ✅ **Tables RPE→%1RM (RTS/Tuchscherer)** — `rpe-chart.domain.ts` livré.
- ✅ **Sélection du top-set** — `suggestProgression` utilise désormais le meilleur
  set de la dernière séance (`pickTopSet`), plus le dernier set littéral.
- ✅ **e1RM RPE-aware** — `estimatedE1rmFromRpe()` ; la charge cible d'augmentation
  est calculée via la charte RTS, plus un `+increment` aveugle.
- ✅ **Deload via volume (MEV/MRV)** (retiré en v9.36 : jamais branché, remplacé par le coach transversal) — `deload-advisor.domain.ts` :
  `buildDeloadRecommendation()` combine volume hebdo/muscle vs MRV (repères RP/
  Israetel) ET `needsDeload()` (fatigue RPE) en une reco de planification.

### P3 — Engagement (dépend de P1 push)

- **Bilan hebdo automatique** (tonnage + PR + streak) le dimanche. **S** une fois
  push live.
- **Rappel streak H-4** avant reset — fiable sur Android (déjà câblé) ; best-effort
  en PWA pure / iOS-PWA (limite inhérente).
- **Referral** (1 mois Pro/ami) — dépend de P0-1 (entitlement). **M.**

### P4 — Social & long terme

- **Profil public hébergé** (au-delà du token `workout-share`/`profile-share`
  déjà codé). **M.**
- ~~**Health sync réel**~~ ✅ **livré** : Health Connect, Apple Santé via
  Raccourcis (v9.34), Garmin (v9.35). Croisées par le coach transversal (v9.36).
- ~~**Scanner code-barres nutrition** (OpenFoodFacts)~~ ✅ **livré 2026-06-18** :
  `openfoodfacts.domain.ts` (parseur pur — normalise les données crowdsourcées :
  kcal/kJ/Atwater, marques, portions) + `lib/openfoodfacts.ts` (fetch) + méthode
  `scanBarcode` du store nutrition + champ code-barres dans la page. Recherche par
  saisie du code ; scan caméra (plugin ML Kit) = ajout futur trivial.

### Séquencement recommandé

- Objectif **lancer/monétiser** : P0-1 (entitlement + Stripe) → P1 (activer push +
  AI coach).
- Objectif **qualité produit d'abord** : P2 (moteur, en cours) → P1.

</details>
