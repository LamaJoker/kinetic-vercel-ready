# Mannequin 3D des exercices

Chaque exercice du catalogue est montré par un mannequin animé : le geste, le matériel, les
muscles travaillés en couleur. Tout est fait pour Kinetic (corps, mouvements, dessin) : aucun
modèle ni animation venus d'ailleurs, aucune bibliothèque, aucun appel réseau.

## Où est quoi

| Quoi                                                    | Fichier                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------- |
| Corps sculpté, muscle par muscle → `body.bin`           | `scripts/mannequin/sculpt.mjs`, `body.mjs`                             |
| Mouvements écrits à la main → `moves.json`              | `scripts/mannequin/moves/*.mjs` (vocabulaire : `kit.mjs`)              |
| Muscles du catalogue → muscles du corps                 | `scripts/mannequin/muscles.mjs`                                        |
| Pose → articulations, coudes et genoux calculés         | `apps/web/src/lib/mannequin/pose.ts`                                   |
| Poses clés → pose à chaque instant                      | `apps/web/src/lib/mannequin/move.ts`                                   |
| Matériel (barres, bancs, câbles)                        | `apps/web/src/lib/mannequin/gear.ts`                                   |
| Dessin WebGL, une seule carte 3D pour toutes les fiches | `apps/web/src/lib/mannequin/stage.ts`                                  |
| Lecture, pause, rotation                                | `apps/web/src/lib/mannequin/player.ts`, `components/exercise-guide.ts` |

`body.bin` et `moves.json` sont chargés à la première fiche ouverte, puis copiés avec l'app pour
le mode hors ligne. Appareil sans WebGL : la fiche montre le schéma plat de l'exercice.

## Ajouter ou corriger un mouvement

1. Écrire l'exercice dans le fichier de sa famille (`legs.mjs`, `push.mjs`…), sous son
   identifiant du catalogue : deux ou trois poses clés suffisent, l'app calcule le reste.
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

Un exercice du catalogue sans mouvement fait échouer les tests. Ils vérifient aussi, à tout
instant : longueur des os, mains et pieds sur leur appui, rien sous le sol, boucles sans saut,
muscle principal tourné vers la vue de départ.

## Repères

- Centimètres et degrés ; x vers sa gauche, y vers le haut, z devant lui.
- Une direction : `a` de profil (0 en bas, 90 devant, 180 en haut), `b` vers l'extérieur.
- Bras ou jambe **libre** (6 nombres : haut du membre, bas du membre, pouce ou pointe du pied) ou
  **appuyé** (7 nombres : point touché, sens du coude ou du genou, pouce ou pointe). Appuyé, il ne
  glisse pas.
- Écrire le côté gauche ; le droit en est le reflet s'il n'est pas donné.
- `o` : un seul côté travaille, donc un seul est coloré (1 le gauche, 2 le droit). Un exercice à un
  bras ou une jambe l'indique toujours, un test le vérifie.
- `v` : angle de vue (0 de face, 90 de profil, 180 de dos) ; `s` : durée de l'aller et du retour,
  en dixièmes de seconde.

Le geste doit suivre les consignes de la fiche (`apps/web/public/exercise-cues.fr.json`).
