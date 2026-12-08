# Raccourci « Kinetic Santé » (import) : définition de référence

Raccourci de l'app **Raccourcis** d'iPhone qui lit Apple Santé et rouvre Kinetic avec les
données dans le lien. Guide pas à pas pour l'utilisateur :
[docs/iphone.md › Apple Santé via Raccourcis](../iphone.md#apple-santé-via-raccourcis).
Ce fichier fixe le contrat entre le raccourci et Kinetic : il suit le code
(`packages/core/src/domain/health-import.domain.ts`) et un test vérifie qu'il cite chaque
clé du texte de retour (`tests/unit/health-ui.test.ts`).

Pourquoi un guide et pas un fichier `.shortcut` prêt à importer : iOS n'importe qu'un
raccourci **signé**, et `shortcuts sign` (Mac) fait valider le fichier par Apple avec une
session iCloud ; il refuse aussi les fichiers écrits à la main. Une construction
automatique (GitHub Actions) ne peut donc pas le produire. Une fois le raccourci construit
sur un iPhone, il se partage par **Partager › Copier le lien iCloud** ; ce lien peut être
mis dans `HEALTH_SHORTCUT_ICLOUD_URL` (même fichier du domaine) pour que **Profil ›
Installer le raccourci** l'ouvre directement.

## Lancement par Kinetic

```text
shortcuts://x-callback-url/run-shortcut?name=Kinetic%20Sant%C3%A9&input=text&text=<JSON>
  &x-success=com.lamajoker.kinetic://open/sante?n=<jeton>
  &x-error=com.lamajoker.kinetic://open/sante-erreur?n=<jeton>
  &x-cancel=com.lamajoker.kinetic://open/sante-annule?n=<jeton>
```

Entrée (texte JSON, lu par « Obtenir le dictionnaire ») :

```json
{
  "v": 1,
  "jours": 14,
  "seances": [{ "debut": "2026-12-07 18:30", "fin": "2026-12-07 19:42" }],
  "n": "<jeton>"
}
```

- `n` : jeton à usage unique (32 caractères hexadécimaux), valable 15 minutes. Kinetic
  refuse tout lien de retour sans lui.
- `seances` : au plus 3 séances terminées ces 3 derniers jours (10 à 300 min), sans mesures
  de la montre déjà importées.

## Actions (noms français de l'app Raccourcis)

1. **Obtenir le dictionnaire** de l'**Entrée du raccourci** → `Requête`.
2. **Rechercher des échantillons de santé** : Type **Nombre de pas**, Date de début dans
   les **14** derniers jours, **Regrouper par Jour**, tri par Date de début.
3. **Répéter avec chaque élément** : **Formater la date** (Date de début, personnalisé
   `yyyy-MM-dd`), puis **Texte** `[date]_[Valeur]`. Après la boucle : **Combiner le
   texte** avec le séparateur personnalisé `;` → `Pas`.
4. Étapes 2 et 3 pour **Énergie active** (kcal) → `Kcal` et **Minutes d'exercice** → `Ex`.
5. **Analyse du sommeil**, 8 derniers jours, sans regroupement, limite 800. Texte
   `[début]_[fin]_[Valeur]`, dates au format `yyyy-MM-dd'T'HH:mm` → `Som`.
6. **Fréquence cardiaque au repos** et **Variabilité de la fréquence cardiaque**, 14 jours,
   sans regroupement : Texte `[date]_[Valeur]`, date `yyyy-MM-dd'T'HH:mm` → `Fcr`, `Vfc`.
7. **Poids** (kg) et **Masse grasse**, 14 jours : même forme → `Poids`, `Mg`.
8. **Répéter avec chaque élément** de la valeur `seances` de `Requête` : Énergie active
   entre `debut` et `fin` → **Calculer les statistiques** Somme ; Fréquence cardiaque sur
   la même fenêtre → Moyenne ; Texte `[debut]_[somme]_[moyenne]` (`debut` tel quel).
   Combiner avec `;` → `Seance`.
9. **Texte**, une ligne par clé (voir le tableau) : `v=1`, `r=1`, `pas=[Pas]`,
   `kcal=[Kcal]`, `ex=[Ex]`, `som=[Som]`, `fcr=[Fcr]`, `vfc=[Vfc]`, `poids=[Poids]`,
   `mg=[Mg]`, `seance=[Seance]`.
10. **Encoder l'URL** ce texte, puis **Ouvrir les URL** :
    `com.lamajoker.kinetic://open/sante?n=[n]&d=[texte encodé]`, où `[n]` est la valeur
    `n` de `Requête`.

Le raccourci rouvre Kinetic lui-même (étape 10) : depuis iOS 26.5 / 18.7.9, Raccourcis
appelle `x-error` au lieu de `x-success` quand l'app attend un résultat. Ce second retour
(même jeton) est ignoré par Kinetic.

## Texte de retour (format v1)

Lignes `clé=élément;élément`, champs d'un élément séparés par `_`. Dates : `AAAA-MM-JJ`
(jour) ou `AAAA-MM-JJTHH:mm` (instant local). Nombres en français ou en anglais
(`8 532`, `8,532`, `72,4`, `72.4 kg`).

| Clé       | Élément               | Bornes (au-delà : valeur ignorée, jamais corrigée)                 | Max |
| --------- | --------------------- | ------------------------------------------------------------------ | --- |
| `v=`      | `1` (format)          | autre valeur : « Ton raccourci « Kinetic Santé » est trop ancien » | 1   |
| `r=`      | version du raccourci  | entier                                                             | 1   |
| `pas=`    | `jour_valeur`         | 0 à 100 000                                                        | 31  |
| `kcal=`   | `jour_valeur`         | 0 à 10 000 kcal actives                                            | 31  |
| `ex=`     | `jour_minutes`        | 0 à 1 440                                                          | 31  |
| `som=`    | `début_fin_phase`     | 1 à 960 min, fin après le début                                    | 800 |
| `fcr=`    | `instant_bpm`         | 25 à 150                                                           | 100 |
| `vfc=`    | `instant_ms`          | 5 à 300                                                            | 300 |
| `poids=`  | `instant_kg`          | bornes de la saisie des pesées                                     | 60  |
| `mg=`     | `instant_pct`         | 3 à 60 % (`0,152` est lu comme 15,2 %)                             | 60  |
| `seance=` | `début_kcal_fcmoy`    | 0 à 3 000 kcal, FC 30 à 230 (vide ou 0 : inconnue)                 | 3   |
| `ent=`    | `début_fin_type_kcal` | réservée (entraînements détaillés) : ne pas l'envoyer              | 60  |

- Phases de sommeil reconnues (sans casse ni accents) : au lit / in bed, éveillé / awake,
  paradoxal / REM, profond / deep, essentiel / core / léger, endormi / asleep / sommeil.
- Dates acceptées : des 35 derniers jours jusqu'à aujourd'hui (jamais demain).
- Lien entier : 48 000 caractères au plus, 60 lignes au plus. Clé inconnue ignorée ; clé en
  double : la première compte.
- Aucun texte libre n'est gardé ni affiché : seuls des nombres, des dates vérifiées et des
  valeurs de listes fermées sortent du parseur.

## Points à vérifier sur l'iPhone

Non confirmés par Apple, tolérés par le parseur : libellés exacts des phases de sommeil,
présence du type « Entraînements » (sinon `ent=` reste absent), reconnaissance de
`2026-12-07 18:30` par « Obtenir les dates de l'entrée », masse grasse rendue en `15,2` ou
en `0,152`.
