# Kinetic sur Android : ta montre Garmin

Kinetic peut récupérer les données de ta montre Garmin de **deux façons**. Elles se
complètent : active les deux si tu peux.

| Donnée                          | Health Connect | Clé API Garmin |
| ------------------------------- | :------------: | :------------: |
| Pas, calories actives           |       ✅       |       ✅       |
| Sommeil (phases)                |       ✅       |       ✅       |
| FC au repos                     |       ✅       |       ✅       |
| Activités (course, vélo…)       |       ✅       |       ✅       |
| Pesées (balance Index, autre)   |       ✅       |       ✅       |
| FC et kcal d'une séance Kinetic |       ✅       |       ✅       |
| VFC (variabilité cardiaque)     |       —        |       ✅       |
| Body Battery, stress            |       —        |       ✅       |

Dans Kinetic, les deux sont l'une sous l'autre : **Profil › Santé** (Health Connect) puis
**Profil › Réglages › Garmin Connect** (clé API).

Tout arrive aux mêmes endroits : **Récupération** (cœur, Body Battery max, stress, activités),
**Séances** (kcal et FC de la montre), **Pesées**, et les tâches « 8 000 pas » et
« Dormir 7 h » de la routine. Une activité vue par les deux voies n'est affichée
**qu'une fois**. Ce que tu saisis à la main n'est **jamais** remplacé, et une pesée que tu
supprimes n'est jamais réimportée.

## 1. Health Connect

1. Dans **Garmin Connect** : **Plus › Paramètres › Applications connectées › Health
   Connect**. Active le partage et **autorise tout** (pas, sommeil, cœur, poids,
   activités, calories). Le nom exact des menus peut changer selon la version de Garmin
   Connect.
2. Dans **Kinetic › Profil › Santé** : active **Health Connect** et accepte tout.
   - Tu l'avais déjà activé avant la v9.35 ? Touche **« Autoriser les nouvelles
     données »** (la ligne n'apparaît que s'il manque une autorisation).
   - Android ne montre plus la fenêtre après deux refus : Kinetic ouvre alors Health
     Connect. Va dans **Autorisations des applis › Kinetic** et active tout.
3. Touche **« Importer maintenant »**. Ensuite, Kinetic relit Health Connect tout seul
   quand tu ouvres l'app, au plus toutes les 2 h.

## 2. Clé API Garmin (Body Battery, stress, VFC)

Garmin donne à chacun une **clé personnelle gratuite** pour lire ses propres données.

1. Sur un ordinateur ou dans le navigateur du téléphone, va sur **connect.garmin.com**
   et connecte-toi (le guide « Créer ta clé » du Profil a un lien direct).
2. Ouvre ton profil › **Paramètres** › **« Personal API Key »**. (Le libellé exact peut
   varier : cherche « API » dans les paramètres.)
3. Crée une clé et choisis sa durée : de **30 jours à 1 an**.
4. Copie la clé **en entier**. Dans **Kinetic › Profil › Réglages › Garmin Connect**, colle-la dans
   « Ta clé API », indique la date d'expiration (facultatif, mais conseillé) et touche
   **Enregistrer**.
5. Kinetic vérifie la clé tout de suite, puis lit tes 28 derniers jours. Ensuite, il
   relit Garmin quand tu ouvres l'app, au plus toutes les 2 h. **« Synchroniser
   maintenant »** lance une lecture tout de suite.

### Expiration

- À partir de **7 jours avant** la date que tu as indiquée, Kinetic te prévient (une fois
  par jour à l'ouverture, et dans le Profil).
- Après la date, ou si Garmin refuse la clé (révoquée, expirée sans date indiquée), la
  lecture automatique s'arrête et Kinetic te prévient une fois par jour. Le champ « Ta clé
  API » réapparaît dans le Profil : colle la nouvelle clé et touche **Enregistrer**.
- **Nouvelle clé avant la fin** : touche **« Remplacer la clé »**. Si Garmin refuse la
  nouvelle, l'ancienne reste.
- **Changer la date** : modifie « Elle expire le » dans le Profil (Kinetic confirme).

### Ta clé et tes données

- La clé reste **sur ce téléphone** : Kinetic ne la synchronise pas avec ton compte, ne la
  met pas dans ses sauvegardes ni dans ses exports, et ne l'écrit jamais dans un journal
  (même la version de test de l'app ne journalise pas les échanges avec Garmin). Elle
  n'est jamais réaffichée après l'enregistrement.
- Elle permet seulement de **lire** tes données Garmin. Tu peux la révoquer à tout moment
  sur connect.garmin.com.
- **Sauvegarde Google** : elle ne contient jamais cette clé (ni ta session, ni tes photos de progrès).
  Kinetic n'y met que ses sauvegardes automatiques, et seulement si la copie est chiffrée
  de bout en bout (Android 9 et plus, écran verrouillé par un code). Après une
  réinstallation, Kinetic propose de la reprendre ; la clé Garmin est à recoller.
- **Changement de téléphone par câble ou Wi-Fi** : tout est copié, clé comprise, d'un
  téléphone à l'autre.
- **Limite sur iPhone** : la sauvegarde iCloud copie l'application entière, donc aussi
  cette clé, dans **ta** sauvegarde. Ne la partage avec personne.
- **« Supprimer la clé »** l'efface de ce téléphone. Les données déjà importées restent
  dans Kinetic. **« Effacer les données de cet appareil »** et la suppression du compte
  effacent aussi la clé.
- Kinetic ne garde que des nombres (pas, durées, FC…) et le type d'activité : jamais le
  nom de l'activité, le lieu, ni le parcours GPS. Les kcal d'une activité sont les kcal
  **actives** (Garmin compte aussi le métabolisme de base : Kinetic le retire), comme avec
  Health Connect.

La clé fonctionne aussi dans l'app iPhone. Sur le site web de Kinetic, elle n'est pas
disponible (Garmin bloque les navigateurs).

## Un lien reçu : l'app ou le navigateur

Depuis la 10.15.3, une séance, un profil ou l'invitation d'un ami reçus par un lien s'ouvrent
directement dans l'app. Android vérifie une fois, en installant la mise à jour, que le site et
l'app vont ensemble : il lui faut Internet à ce moment-là.

Le lien ouvre encore le navigateur ? Sur la page du site, « Ouvrir dans l'app Kinetic » fait la
même chose. Pour régler le téléphone : **Infos sur l'appli** (appui long sur l'icône) ›
**Ouvrir par défaut**, puis autorise `kinetic-xi-ten.vercel.app`. Le nom des menus change d'une
marque à l'autre.

## Dépannage

| Problème                                     | Que faire                                                                                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| « Garmin refuse cette clé »                  | La clé est incomplète, expirée ou révoquée. Recopie-la en entier, ou crée-en une nouvelle.                                            |
| « Ta clé Garmin n'est plus valable »         | Crée une nouvelle clé sur connect.garmin.com et colle-la dans le champ réaffiché du Profil, puis « Enregistrer ».                     |
| « Une partie de tes données Garmin… »        | Un type de données n'a pas répondu (le reste est importé). Kinetic réessaie ; si ça dure, signale-le.                                 |
| « Garmin ne répond pas »                     | Pas de réseau ou Garmin indisponible : Kinetic réessaie à la prochaine ouverture (2 h plus tard au plus tôt).                         |
| Aucune donnée                                | Synchronise d'abord ta montre dans l'app Garmin Connect, puis « Synchroniser maintenant » ou « Importer maintenant ».                 |
| Pas de VFC, Body Battery ni stress           | Ils ne passent pas par Health Connect : ajoute ta clé API Garmin.                                                                     |
| Une pesée revient après l'avoir supprimée    | Ça ne doit pas arriver : une pesée supprimée écarte ce jour pour toutes les sources. Signale-le.                                      |
| Une activité apparaît deux fois              | Les deux voies sont dédoublonnées (début à 3 min près, durée proche). Si les heures diffèrent davantage, signale-le avec une capture. |
| « Autoriser les nouvelles données » reste là | Ouvre Health Connect › Autorisations des applis › Kinetic et active tout.                                                             |
