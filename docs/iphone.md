# Installer Kinetic sur iPhone, sans payer

Kinetic n'est pas sur l'App Store. On l'installe soi-même avec son **compte Apple
gratuit** et un outil d'installation gratuit, **AltStore** (le plus simple) ou
**SideStore**.

## Ce qu'il faut

- Un iPhone sous iOS 15 ou plus récent.
- Un ordinateur **Windows ou Mac** pour la première installation.
- Ton identifiant Apple (le compte gratuit suffit).

## Les limites du compte gratuit

- L'application doit être **renouvelée tous les 7 jours**. AltStore le fait tout seul
  si l'ordinateur (avec AltServer ouvert) est allumé sur le même Wi-Fi que l'iPhone.
  Si le délai passe, Kinetic ne s'ouvre plus jusqu'au renouvellement ; **tes données
  restent sur le téléphone**.
- Trois applications installées de cette façon au maximum.
- Pas de widget (il demande un compte développeur payant). Pas d'accès direct à Apple
  Santé non plus : Kinetic passe par l'app Raccourcis (voir
  [Apple Santé via Raccourcis](#apple-santé-via-raccourcis)).
  Les rappels (routine, séance, bilan, sauvegarde) fonctionnent.

> **AltStore PAL ne convient pas.** La version européenne d'AltStore (« PAL »),
> installable depuis l'iPhone, n'accepte que des apps vérifiées par Apple avec un
> compte développeur payant. Il faut **AltStore « Classic »**, installé par AltServer
> depuis un ordinateur, comme ci-dessous.

## Installation avec AltStore

1. Sur l'ordinateur, installe **AltServer** depuis le site officiel
   [altstore.io](https://altstore.io) et suis ses instructions (sur Windows, il demande
   aussi iTunes et iCloud téléchargés depuis le site d'Apple, pas depuis le Microsoft
   Store).
2. Branche l'iPhone en USB, déverrouille-le et fais « Se fier à cet ordinateur ».
3. AltServer n'a **pas de fenêtre** : c'est une petite icône en forme de losange,
   près de l'horloge sur Windows (flèche **^** pour les icônes cachées) ou dans la
   barre de menus en haut à droite sur Mac. Clique dessus → **Install AltStore** →
   choisis ton iPhone. C'est **seulement à ce moment** qu'il demande ton identifiant
   Apple et ton mot de passe.
   - L'iPhone n'apparaît pas ? Sur Windows, ouvre iTunes avec l'iPhone branché,
     touche l'icône du téléphone et coche « Synchroniser avec cet iPhone en Wi-Fi ».
4. Sur l'iPhone :
   - **Réglages → Général → VPN et gestion de l'appareil** : touche ton adresse Apple,
     puis **Se fier** ;
   - **Réglages → Confidentialité et sécurité → Mode développeur** : active-le
     (l'iPhone redémarre).
5. Sur l'iPhone, ouvre la page des versions du dépôt
   (`github.com/LamaJoker/kinetic-vercel-ready/releases`) dans Safari et télécharge
   le fichier **`kinetic-vX.Y.Z.ipa`** de la dernière version.
6. Ouvre **AltStore → My Apps → +** et choisis le fichier `.ipa` téléchargé
   (dans Fichiers → Téléchargements).
7. Lance Kinetic. Accepte les notifications si tu veux les rappels.

## Mettre à jour

Avant chaque mise à jour, fais une sauvegarde : **Profil → Données → JSON**, et garde
le fichier dans Fichiers ou iCloud Drive. Puis installe le nouveau `.ipa` de la même
façon : il remplace l'ancien et garde tes données.

Pour renouveler la signature avant les 7 jours : ouvre AltStore → **My Apps** →
**Refresh All**, avec l'ordinateur allumé (AltServer ouvert) sur le même Wi-Fi.

## Apple Santé via Raccourcis

Avec un compte Apple gratuit, AltStore retire l'accès direct à Santé (HealthKit). Kinetic
passe donc par l'app **Raccourcis** d'Apple, qui, elle, a accès à Santé : Kinetic lance
le raccourci **« Kinetic Santé »**, le raccourci lit Santé puis rouvre Kinetic avec les
données dans le lien. Ça marche avec l'app normale (`kinetic-vX.Y.Z.ipa`).

Ce qui est importé : pas, énergie active, minutes d'exercice, sommeil, FC au repos, VFC,
poids, masse grasse, et l'énergie et la FC moyenne mesurées par la montre pendant tes
séances Kinetic. Tout reste sur ton iPhone (et dans ta synchro si tu l'as activée).

### Utiliser l'import

1. Installe le raccourci (ci-dessous) avec le nom exact **Kinetic Santé**.
2. Dans Kinetic : **Profil → Apple Santé (via Raccourcis) → Importer maintenant**.
   Raccourcis s'ouvre un instant puis revient dans Kinetic.
3. Au premier import, iOS demande trois accords :
   - autoriser « Kinetic Santé » à **lire Santé** : coche tout ;
   - autoriser Raccourcis à **ouvrir Kinetic** : « Toujours autoriser » ;
   - selon ta version d'iOS, confirmer que Kinetic peut **lancer un raccourci**.
4. Option **Importer chaque jour à l'ouverture** : Kinetic lance le raccourci tout seul à
   la première ouverture de la journée (jamais pendant une séance).

### Créer le raccourci (une seule fois)

Compte 20 à 30 minutes. Les noms d'actions sont ceux de l'app Raccourcis en français ;
tape-les dans la recherche des actions. Les dates doivent avoir **exactement** le format
indiqué : sinon Kinetic les refuse (« valeurs ignorées »).

1. **Raccourcis → +**, renomme le raccourci **Kinetic Santé** (accent compris).
2. Ajoute **« Obtenir le dictionnaire »** avec, en entrée, **Entrée du raccourci**.
   Kinetic y envoie `n` (le code du lancement), `jours` (14) et `seances` (les créneaux
   de tes dernières séances, champs `debut` et `fin`, au format `2026-12-07 18:30`).
3. **Pas** : ajoute **« Rechercher des échantillons de santé »** : type **Nombre de
   pas**, **Date de début** dans les **14** derniers jours, **Regrouper par : Jour**.
4. Ajoute **« Répéter avec chaque élément »** sur ces échantillons. Dans la boucle :
   - **« Formater la date »** : la **Date de début** de l'élément, format
     **Personnalisé** `yyyy-MM-dd` ;
   - **« Texte »** : la date formatée, `_`, puis la **Valeur** de l'élément
     (exemple : `2026-12-07_9100`).
     Après la boucle : **« Combiner le texte »** des résultats avec le séparateur
     **Personnalisé** `;`. Renomme la variable (par exemple « Pas »).
5. Refais les étapes 3 et 4 pour **Énergie active** (kcal) et **Minutes d'exercice**.
6. **Sommeil** : **Analyse du sommeil**, **8** derniers jours, **sans regroupement**.
   Dans la boucle, Texte `début_fin_Valeur`, les deux dates au format
   `yyyy-MM-dd'T'HH:mm` (exemple : `2026-12-06T23:10_2026-12-07T06:40_Sommeil essentiel`).
7. **Cœur et corps** : **Fréquence cardiaque au repos**, **Variabilité de la fréquence
   cardiaque**, **Poids** (en kg) et **Masse grasse**, **14** derniers jours, sans
   regroupement. Texte `date_Valeur`, date au format `yyyy-MM-dd'T'HH:mm`
   (exemple : `2026-12-07T07:30_80,2`).
8. **Séances** : **« Répéter avec chaque élément »** sur la valeur `seances` du
   dictionnaire. Dans la boucle, prends `debut` et `fin` de l'élément, puis :
   - **Énergie active** entre `debut` et `fin` → **« Calculer les statistiques »** :
     **Somme** ;
   - **Fréquence cardiaque** entre `debut` et `fin` → **Moyenne** ;
   - Texte `debut_somme_moyenne`, avec `debut` **tel quel** (exemple :
     `2026-12-07 18:30_312_128`). Rien de mesuré : laisse le champ vide.
9. Un **« Texte »** final, **une ligne par donnée** (mets chaque variable après le `=`) :

   ```text
   v=1
   r=1
   pas=…
   kcal=…
   ex=…
   som=…
   fcr=…
   vfc=…
   poids=…
   mg=…
   seance=…
   ```

   `fcr` = FC au repos, `vfc` = variabilité, `mg` = masse grasse. N'ajoute pas `ent=` :
   cette ligne est réservée.

10. **« Encoder l'URL »** sur ce texte, puis **« Ouvrir les URL »** avec cette adresse
    (bouton **Copier** dans le guide de l'app) :

    ```text
    com.lamajoker.kinetic://open/sante?n=[n]&d=[texte encodé]
    ```

    Remplace `[n]` par la valeur `n` du dictionnaire et `[texte encodé]` par le résultat
    d'« Encoder l'URL ». Sans le bon `n`, Kinetic refuse le lien (une autre app ou une
    page web ne peut rien glisser dans tes données).

Astuce : une fois le raccourci prêt, **Partager → Copier le lien iCloud** donne un lien
pour le réinstaller en un geste (sur un autre iPhone ou après une réinstallation) : garde-le
dans tes notes.

### Messages de Kinetic

| Message                                           | Quoi faire                                                                                                                                                                         |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| « Santé importée : 14 jours, 3 pesées, 1 séance » | Tout va bien.                                                                                                                                                                      |
| « Le raccourci « Kinetic Santé » n'a pas marché » | Raccourci absent ou mal nommé : vérifie le nom exact.                                                                                                                              |
| « Le raccourci n'a rien renvoyé »                 | Le raccourci s'est arrêté avant « Ouvrir les URL », ou Raccourcis n'a pas le droit d'ouvrir Kinetic.                                                                               |
| « Le raccourci n'a pas renvoyé le code n »        | Étape 10 : `[n]` n'a pas été remplacé par la valeur `n` du dictionnaire.                                                                                                           |
| « Aucune donnée reçue de Santé »                  | Raccourcis n'a pas accès à Santé : **app Santé → ta photo → Apps → Raccourcis**, active tout (ou **Réglages → Apps → Santé → Accès aux données et appareils** sur iOS 18 et plus). |
| « … valeurs ignorées »                            | Une date n'a pas le bon format (étapes 4, 6, 7) ou une valeur est hors bornes.                                                                                                     |
| « Lien Santé expiré »                             | Lien trop ancien (plus de 15 minutes) ou rejoué : relance l'import depuis Kinetic.                                                                                                 |

Le Profil garde aussi **« Dernier essai : échoué »** sous le bouton tant qu'un import n'a
pas réussi.

## Essai Apple Santé (HealthKit)

> Avec un compte Apple **gratuit**, cet essai échoue (AltStore retire l'accès HealthKit) :
> utilise plutôt [Apple Santé via Raccourcis](#apple-santé-via-raccourcis). L'essai reste
> utile seulement avec un compte qui garde l'autorisation HealthKit.

Chaque version publie, en plus de `kinetic-vX.Y.Z.ipa`, un fichier
**`kinetic-health-test.ipa`** : la même application, qui peut en plus **enregistrer tes
pesées** (poids et masse grasse) dans Santé et **lire tes pas et ton sommeil** pour cocher
les tâches de la routine (comme Health Connect sur Android).

Apple réserve l'accès à Santé aux applications signées avec l'autorisation « HealthKit ».
Elle est incluse dans ce fichier, mais **AltStore la re-signe avec ton compte Apple** :
avec un compte gratuit, personne ne peut garantir qu'elle est conservée. Seul cet essai
le dira.

### Installer l'essai

1. Fais une sauvegarde : **Profil → Données → JSON**.
2. Télécharge `kinetic-health-test.ipa` sur la page des versions, puis
   **AltStore → My Apps → +** comme pour l'app normale. Il **remplace** Kinetic (même
   application) et **garde tes données** ; il ne prend pas de place en plus parmi les
   trois applications du compte gratuit.
   - Si AltStore refuse l'installation (message sur une autorisation ou un
     « entitlement » non pris en charge), note le message exact : Santé n'est pas
     possible avec ce compte. L'app normale reste installée.

### Quoi vérifier

1. Ouvre Kinetic → **Profil**. Une section **Santé** avec la ligne **« Apple Santé »**
   apparaît (elle n'existe pas dans l'app normale) : c'est bien la version d'essai.
2. Active **Apple Santé**. La feuille d'Apple « Kinetic souhaite accéder à tes données
   Santé » doit s'ouvrir : coche tout, puis **Autoriser**.
   - Message « Apple Santé refuse Kinetic : cette installation n'a pas l'accès
     HealthKit. Réinstalle l'app normale, tes données restent. » : AltStore a retiré
     l'autorisation. Santé n'est pas possible avec ce compte ; reviens à l'app normale
     (plus bas). L'interrupteur repasse sur « éteint ».
   - L'app se ferme d'un coup : note-le, c'est un défaut de la version d'essai.
3. Vérifie les accès dans l'**app Santé → ta photo en haut à droite → Apps → Kinetic**
   (c'est le chemin que rappelle Kinetic après l'activation ; il marche sur toutes les
   versions d'iOS). Autres chemins : **Réglages → Apps → Santé → Accès aux données et
   appareils → Kinetic** sur iOS 18 et plus, **Réglages → Santé → Accès aux données et
   appareils → Kinetic** avant iOS 18. Tu dois y voir :
   - en **écriture** : Poids, Masse grasse ;
   - en **lecture** : Pas, Sommeil.
4. **Pesée :** saisis un poids (avec la masse grasse) dans Kinetic. Dans l'app Santé →
   Parcourir → Mesures → Poids, la pesée apparaît avec Kinetic comme source ; la masse
   grasse doit être la même valeur en % (par exemple 15,2 %, pas 1 520 %).
5. **Pas et sommeil :** ferme Kinetic (retour à l'écran d'accueil) puis rouvre-le. Si tu
   as fait 8 000 pas aujourd'hui ou dormi 7 h cette nuit (d'après Santé), la tâche
   correspondante de la routine se coche toute seule. Le check-in du matin propose
   aussi les heures de sommeil mesurées.
   - Sans Apple Watch, l'iPhone enregistre seulement le temps « au lit » (programme de
     sommeil) : c'est lui qui est alors compté.
   - Si tu as refusé les pas dans la feuille d'Apple, la tâche des pas n'affiche pas de
     compteur (Santé ne dit pas qu'il a refusé : Kinetic ne voit simplement aucun pas).

Dis ensuite ce qui a marché ou non (installation, feuille d'autorisation, pesée, pas,
sommeil) : cela décidera si Apple Santé peut entrer dans l'app normale.

### Revenir à l'app normale

Installe le `kinetic-vX.Y.Z.ipa` habituel de la même façon : il remplace l'essai et garde
tes données. Dans Santé, tu peux retirer les accès de Kinetic au même endroit qu'à
l'étape 3 ; les pesées déjà écrites restent dans Santé (supprimables depuis l'app Santé).

## SideStore (sans ordinateur après l'installation)

SideStore renouvelle l'application depuis l'iPhone seul, sans ordinateur allumé. Son
installation est plus technique ; suis le guide de [sidestore.io](https://sidestore.io),
puis ajoute le `.ipa` de Kinetic comme à l'étape 5.

## Si ça ne marche pas

Chaque version est construite automatiquement et parcourue dans le simulateur
d'iPhone avant publication. Si quelque chose ne va pas sur ton téléphone, note ce qui
se passe (écran, message d'erreur) et signale-le. Détail des tests automatiques
(iPhone et Android) : [tests-mobiles.md](tests-mobiles.md).
