# Kinetic sur TestFlight

Aujourd'hui, l'app iPhone s'installe avec **AltStore ou SideStore** et un compte Apple
gratuit (voir [iphone.md](iphone.md)) : il faut la re-signer tous les 7 jours, et 3 apps au
plus par compte. **TestFlight** supprime ces limites : les testeurs installent l'app
d'Apple « TestFlight », acceptent une invitation, et reçoivent chaque nouvelle version
automatiquement (valable 90 jours par version).

Le workflow `.github/workflows/testflight.yml` est prêt. **Il ne fait rien tant que les
secrets Apple ne sont pas ajoutés** : la tâche « Secrets Apple » affiche ceux qui manquent
et s'arrête en succès.

## Ce qu'il faut

- Un compte **Apple Developer Program** (99 €/an), au nom de la personne qui publie.
- Une fiche d'app dans **App Store Connect** pour l'identifiant `com.lamajoker.kinetic`.
- Une **clé API App Store Connect** (rôle _Admin_, ou _App Manager_) : le workflow s'en
  sert pour signer (signature gérée par Apple, aucun certificat à exporter) et envoyer.

## Étapes (une seule fois)

1. **Identifiant d'app** — [developer.apple.com](https://developer.apple.com/account) ›
   Certificates, Identifiers & Profiles › Identifiers › « + » › App IDs : description
   « Kinetic », Bundle ID explicite `com.lamajoker.kinetic`. Ne cocher HealthKit que si
   l'intégration Santé doit être testée (voir `apps/web/ios/health-test/`).
2. **Fiche App Store Connect** — [appstoreconnect.apple.com](https://appstoreconnect.apple.com)
   › Apps › « + » › Nouvelle app : plateforme iOS, nom « Kinetic », langue Français,
   Bundle ID `com.lamajoker.kinetic`, SKU libre (ex. `kinetic`).
3. **Clé API** — App Store Connect › Utilisateurs et accès › Intégrations › Clés API de
   l'App Store Connect › « + » : nom « GitHub TestFlight », accès **Admin**. Noter
   l'**ID de clé** et l'**Issuer ID** affichés au-dessus de la liste, puis **télécharger
   le fichier `AuthKey_XXXXXXXXXX.p8`** (une seule fois possible).
4. **Team ID** — developer.apple.com › Membership details › Team ID (10 caractères).
5. **Secrets GitHub** — dépôt `kinetic-vercel-ready` › Settings › Secrets and variables ›
   Actions › New repository secret :

   | Secret              | Valeur                                                   |
   | ------------------- | -------------------------------------------------------- |
   | `APPLE_TEAM_ID`     | Team ID (étape 4)                                        |
   | `ASC_KEY_ID`        | ID de la clé (étape 3)                                   |
   | `ASC_ISSUER_ID`     | Issuer ID (étape 3)                                      |
   | `ASC_KEY_P8_BASE64` | contenu du `.p8` en base64 : `base64 -i AuthKey_XXXX.p8` |

   Le fichier `.p8` est un secret : ne jamais le mettre dans le dépôt ni le coller dans
   une discussion. Une fois le secret enregistré, le garder dans un gestionnaire de mots
   de passe (ou le supprimer : une nouvelle clé peut être créée à tout moment).

## Envoyer une version

GitHub › Actions › **TestFlight** › Run workflow (branche `main`). Compter 15 à 25 min
de compilation, puis 10 à 30 min de traitement chez Apple. La version apparaît ensuite
dans App Store Connect › TestFlight.

- **Testeurs internes** (jusqu'à 100 membres de l'équipe App Store Connect) : disponibles
  tout de suite.
- **Testeurs externes** (amis, jusqu'à 10 000 par e-mail ou lien public) : créer un
  groupe, y ajouter la version ; la première version passe une courte vérification
  d'Apple (souvent moins de 24 h). Il faut remplir « Informations de test » (e-mail de
  contact, description) et la question sur le chiffrement (Kinetic n'utilise que le
  chiffrement standard : HTTPS).

Le numéro de build est `version.numéro de lancement` (ex. `94900.12`) : chaque relance a un numéro
neuf, ce que TestFlight exige.

## Si ça échoue

- **« No Accounts » / « No signing certificate »** : la clé API n'a pas le rôle Admin ou
  App Manager, ou le Team ID ne correspond pas au compte de la clé.
- **« No profiles for 'com.lamajoker.kinetic' were found »** : l'identifiant d'app
  (étape 1) n'existe pas encore sur le compte.
- **« The bundle version must be higher »** : relancer le workflow (le numéro de run
  augmente).
- **Version bloquée « Missing Compliance »** : répondre à la question sur le chiffrement
  dans App Store Connect › TestFlight.

Les IPA non signées pour AltStore / SideStore continuent d'être publiées à chaque version
(workflow « Applications ») : TestFlight vient en plus, il ne les remplace pas.
