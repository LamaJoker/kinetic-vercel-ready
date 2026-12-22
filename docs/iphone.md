# Installer Kinetic sur iPhone, sans payer

Kinetic n'est pas sur l'App Store. On l'installe soi-même avec son **compte Apple
gratuit** et un outil d'installation gratuit, **AltStore** (le plus simple) ou
**SideStore**.

> Avec un compte Apple Developer payant, Kinetic peut aussi passer par **TestFlight**
> (plus de re-signature tous les 7 jours) : voir [testflight.md](testflight.md).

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

### Recevoir les nouvelles versions dans AltStore

À faire une seule fois : **AltStore → Sources → +**, colle cette adresse, puis **Add** :

```
https://github.com/LamaJoker/kinetic-vercel-ready/releases/latest/download/altstore.json
```

Les versions suivantes apparaissent ensuite dans **My Apps**, avec un bouton **Update** :
plus besoin de télécharger le fichier `.ipa` à la main. Garde l'habitude de la sauvegarde
avant de mettre à jour. C'est gratuit, et rien d'autre n'est transmis.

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

Définition de référence (format exact, bornes, points à vérifier) :
[raccourcis/kinetic-sante.md](raccourcis/kinetic-sante.md).

### Partager le raccourci (lien iCloud)

Une fois le raccourci prêt, **Partager → Copier le lien iCloud** donne un lien pour le
réinstaller en un geste (sur un autre iPhone ou après une réinstallation) : garde-le dans
tes notes. Quand ce lien est mis dans Kinetic (`HEALTH_SHORTCUT_ICLOUD_URL`, et
`HEALTH_WEIGHT_SHORTCUT_ICLOUD_URL` pour « Kinetic Pesée »), **Installer le raccourci**
l'ouvre directement au lieu du guide.

Kinetic ne fournit pas de fichier `.shortcut` tout prêt : iOS n'importe qu'un raccourci
signé, et la signature (`shortcuts sign`) passe par une validation d'Apple avec un compte
iCloud connecté, impossible dans la construction automatique.

### Envoyer tes pesées à Santé

Facultatif. Avec l'option **Profil → Apple Santé (via Raccourcis) → Envoyer mes pesées à
Santé**, chaque pesée que tu saisis dans Kinetic part aussi dans Santé, par un 2e
raccourci nommé exactement **Kinetic Pesée** (accent compris) :

1. **Raccourcis → +**, nomme-le **Kinetic Pesée**.
2. **« Obtenir le dictionnaire »** de l'**Entrée du raccourci**. Kinetic y envoie `kg`,
   `mg` (masse grasse en %, seulement si tu l'as saisie), `date` et `n`.
3. **« Enregistrer un échantillon de santé »** : type **Poids**, valeur `kg` (unité kg),
   date `date`.
4. **« Si »** `mg` **a une valeur** : un 2e **« Enregistrer un échantillon de santé »**,
   type **Masse grasse**, valeur `mg` (unité %), date `date`.
5. **« Ouvrir les URL »** avec cette adresse (`[n]` = la valeur `n` du dictionnaire) :

   ```text
   com.lamajoker.kinetic://open/sante-pesee?n=[n]&ok=1
   ```

Au premier envoi, autorise « Kinetic Pesée » à **écrire** dans Santé (Poids, Masse
grasse). Raccourcis s'ouvre un instant à chaque pesée, puis revient : « Pesée envoyée à
Santé ». Vérifie une fois dans **Santé → Parcourir → Mesures → Masse grasse** que la valeur
est bien en % (15,2 %, pas 1 520 %). Détails : [raccourcis/kinetic-pesee.md](raccourcis/kinetic-pesee.md).

- Une pesée passée est datée de **midi** ce jour-là (elle ne devient pas ton poids actuel).
- Modifier seulement la note, ou garder une pesée venue de Santé, ne renvoie rien.
- Le raccourci ne peut qu'ajouter : une pesée **corrigée** s'ajoute à côté de l'ancienne
  dans Santé, et une pesée **supprimée ou déplacée** dans Kinetic y reste.
  Fais-le aussi dans l'app Santé (**Parcourir → Mesures → Poids → Afficher toutes les
  données**). Kinetic, lui, garde ta saisie : l'ancienne ne revient pas au prochain import.
- Seules les pesées saisies sur cet iPhone partent : une pesée saisie sur le web ou un
  autre appareil, puis synchronisée, n'est pas envoyée.
- Pas d'import automatique dans les 5 minutes après un envoi (un seul passage par
  Raccourcis).
- Avec l'IPA d'essai HealthKit et Apple Santé activé, l'option est grisée : les pesées
  partent déjà par Apple Santé.

### Messages de Kinetic

| Message                                            | Quoi faire                                                                                                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| « Santé importée : 14 jours, 3 pesées, 1 séance »  | Tout va bien.                                                                                                                                                                      |
| « Le raccourci « Kinetic Santé » n'a pas marché »  | Raccourci absent ou mal nommé : vérifie le nom exact.                                                                                                                              |
| « Le raccourci n'a rien renvoyé »                  | Le raccourci s'est arrêté avant « Ouvrir les URL », ou Raccourcis n'a pas le droit d'ouvrir Kinetic.                                                                               |
| « Le raccourci n'a pas renvoyé le code n »         | Étape 10 : `[n]` n'a pas été remplacé par la valeur `n` du dictionnaire.                                                                                                           |
| « Aucune donnée reçue de Santé »                   | Raccourcis n'a pas accès à Santé : **app Santé → ta photo → Apps → Raccourcis**, active tout (ou **Réglages → Apps → Santé → Accès aux données et appareils** sur iOS 18 et plus). |
| « … valeurs ignorées »                             | Une date n'a pas le bon format (étapes 4, 6, 7) ou une valeur est hors bornes.                                                                                                     |
| « Lien Santé expiré »                              | Lien trop ancien (plus de 15 minutes) ou rejoué : relance l'import depuis Kinetic.                                                                                                 |
| « Pesée gardée dans Kinetic, pas envoyée à Santé » | Raccourci « Kinetic Pesée » absent, mal nommé, en erreur, ou sans accès en écriture à Santé. La pesée reste dans Kinetic.                                                          |

Le Profil garde aussi **« Dernier essai : échoué »** sous le bouton tant qu'un import n'a
pas réussi.

### Accès direct HealthKit (compte développeur payant seulement)

Avec un compte Apple **gratuit**, AltStore retire l'autorisation HealthKit : une app ne
peut pas lire ni écrire Santé directement. C'est pourquoi Kinetic passe par Raccourcis.
L'ancienne IPA d'essai `kinetic-health-test.ipa` n'est donc **plus publiée** avec les
versions. Son code reste dans le dépôt pour un futur compte développeur payant : elle se
construit à la demande (**Actions → Applications → Run workflow**, case
`health_test_ipa`) et n'est jamais jointe à la page des versions.

## SideStore (sans ordinateur après l'installation)

SideStore renouvelle l'application depuis l'iPhone seul, sans ordinateur allumé. Son
installation est plus technique ; suis le guide de [sidestore.io](https://sidestore.io),
puis ajoute le `.ipa` de Kinetic comme à l'étape 5.

## Si ça ne marche pas

Chaque version est construite automatiquement et parcourue dans le simulateur
d'iPhone avant publication. Si quelque chose ne va pas sur ton téléphone, note ce qui
se passe (écran, message d'erreur) et signale-le. Détail des tests automatiques
(iPhone et Android) : [tests-mobiles.md](tests-mobiles.md).
