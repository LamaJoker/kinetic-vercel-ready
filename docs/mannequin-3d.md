# Mannequin 3D des exercices et de la mobilité

Chaque exercice du catalogue, chaque geste de mobilité et chaque test d'amplitude est montré par un
mannequin animé : le geste, le matériel, les muscles travaillés ou étirés en couleur. Le même montre
où passer le mètre ruban pour chaque tour de corps (Corps › Mensurations). Tout est fait
pour Kinetic (corps, mouvements, dessin) : aucun modèle ni animation venus d'ailleurs, aucune
bibliothèque, aucun appel réseau.

## Où est quoi

| Quoi                                                    | Fichier                                                                 |
| ------------------------------------------------------- | ----------------------------------------------------------------------- |
| Corps sculpté, muscle par muscle → `body.bin`           | `scripts/mannequin/sculpt.mjs`, `body.mjs`                              |
| Mouvements écrits à la main → `moves.json`              | `scripts/mannequin/moves/*.mjs` (vocabulaire : `kit.mjs`)               |
| Mètre ruban de chaque mesure, calculé sur le corps      | `scripts/mannequin/moves/tapes.mjs`                                     |
| Muscles du catalogue → muscles du corps                 | `scripts/mannequin/muscles.mjs`                                         |
| Pose → articulations, coudes et genoux calculés         | `apps/web/src/lib/mannequin/pose.ts`                                    |
| Poses clés → pose à chaque instant                      | `apps/web/src/lib/mannequin/move.ts`                                    |
| Matériel (barres, bancs, câbles, mètre ruban)           | `apps/web/src/lib/mannequin/gear.ts`                                    |
| Dessin WebGL, une seule carte 3D pour toutes les fiches | `apps/web/src/lib/mannequin/stage.ts`                                   |
| Lecture, pause, rotation, côté droit, maintien          | `apps/web/src/lib/mannequin/player.ts`                                  |
| Cadre des fiches, schéma de secours                     | `apps/web/src/components/figure-box.ts`, `pages/shared/figure-box.html` |
| Carte des muscles : deux vues fixes, zone touchée       | `apps/web/src/lib/mannequin/map.ts`                                     |
| Carte à l'écran, silhouette de secours                  | `apps/web/src/components/body-figure.ts`, `muscle-map-svg.ts`           |
| Petite image d'un exercice, exercice perso compris      | `apps/web/src/lib/mannequin/still.ts`                                   |
| Images des listes, dessinées une à une                  | `apps/web/src/components/thumb.ts` (`x-thumb="id"`)                     |

`body.bin` et `moves.json` sont chargés à la première fiche ouverte, puis copiés avec l'app pour
le mode hors ligne. Appareil sans WebGL : la fiche montre le schéma plat, s'il existe.

Dans la routine guidée (Récup › Mobilité), le mannequin est dans l'anneau du décompte. Il attend
« Commencer », s'arrête avec la pause, montre l'autre côté du corps au côté droit, et garde un
étirement chronométré au lieu d'y revenir en boucle.

La carte des muscles (accueil, Progression, bilan) montre le même corps debout, de face et de dos :
une image, dessinée quand elle approche de l'écran, puis seulement si ses couleurs, sa taille ou le
thème changent. `ZONES` (map.ts) range chaque muscle du corps dans une zone de la carte ; les
couleurs sont celles de la légende et des barres (`--k-mm-…`, `visual-views.css`).

Dans les listes (choix d'exercice, séance, historique, records, modèles, mobilité), `x-thumb`
montre le mannequin à l'instant le plus parlant du geste (`STILL`, `scripts/mannequin/moves.mjs` :
0 au départ, 1 à l'arrivée), cadré au plus près, sans le matériel éloigné. Une image à la fois,
quand elle approche de l'écran ; redessinée si le thème change. Un exercice perso n'a pas de geste :
le corps debout, coupé au bassin, avec ses muscles en couleur. Appareil sans 3D : la case disparaît,
ou garde son icône.

Sur la page Mensurations, un mètre ruban (`tape-neck`, `tape-waist`…) entoure le corps là où le dit
la consigne écrite (`MEASURE_HINTS`, `pages/mensurations.page.ts`) : une petite image à côté d'elle,
la même en grand et animée quand on la touche, et celle de la mesure choisie en haut de la page. La
taille se prend au nombril (`tape-waist`), ou au plus étroit pour une femme (`tape-waist-narrow`).

## Ajouter ou corriger un mouvement

1. Écrire l'exercice dans le fichier de sa famille (`legs.mjs`, `push.mjs`… ; `mobility.mjs` pour
   un geste de mobilité, `rom.mjs` pour un test d'amplitude), sous son identifiant : deux ou trois
   poses clés suffisent, l'app calcule le reste. Même geste qu'un autre : `{ like: 'bike' }`.
2. Le regarder, sous plusieurs angles au besoin :

   ```sh
   node scripts/mannequin/preview.mjs planche.png mon_exercice
   node scripts/mannequin/preview.mjs planche.png mon_exercice 0,90,180
   ```

3. Régénérer les données, puis lancer les tests :

   ```sh
   node scripts/generate-mannequin.mjs moves
   npx vitest run tests/unit/mannequin.test.ts
   ```

Un exercice, un geste de mobilité ou un test sans mouvement fait échouer les tests. Ils vérifient
aussi, à tout instant : longueur des os, mains et pieds sur leur appui, rien sous le sol, aucun
membre à travers le corps, genoux jamais croisés ni rentrés, boucles sans saut, muscle principal
tourné vers la vue de départ, corps entier dans l'image sous tous les angles.

## Mètre ruban

`tapes.mjs` coupe la peau à la hauteur voulue et tend le ruban autour de la coupe, comme un vrai : il
ne suit pas les creux. Le résultat, 36 rayons, est rangé dans `moves.json` ; rien n'est calculé sur
le téléphone, sinon les graduations. Corps ou consigne modifiés : ajuster `MEASURES`, puis
régénérer. Les tests vérifient que le ruban n'entre jamais dans la peau, qu'il serre de tous les
côtés, qu'il laisse les bras dehors et qu'il est bien là où le dit la consigne (au plus large, au
plus étroit, sous le pli de la fesse…).

## Repères

- Centimètres et degrés ; x vers sa gauche, y vers le haut, z devant lui.
- Une direction : `a` de profil (0 en bas, 90 devant, 180 en haut), `b` vers l'extérieur.
- Bras ou jambe **libre** (6 nombres : haut du membre, bas du membre, pouce ou pointe du pied) ou
  **appuyé** (7 nombres : point touché, sens du coude ou du genou, pouce ou pointe). Appuyé, il ne
  glisse pas.
- Écrire le côté gauche ; le droit en est le reflet s'il n'est pas donné.
- `o` : un seul côté travaille, donc un seul est coloré (1 le gauche, 2 le droit). Un exercice à un
  bras ou une jambe l'indique toujours, un test le vérifie.
- `v` : angle de vue (0 de face, 90 de profil, 180 de dos) ; `s` : durée de l'aller, du retour,
  puis du maintien à l'arrivée s'il y en a un, en dixièmes de seconde.
- Un mur (`wall`) disparaît quand on le regarde de derrière : toujours la dernière pièce.
- `z` : points à garder dans l'image, à la place du corps entier (mètre ruban).

Le geste doit suivre les consignes de la fiche : `apps/web/public/exercise-cues.fr.json` pour un
exercice, `packages/core/src/domain/mobility-library.domain.ts` pour la mobilité et les tests.
