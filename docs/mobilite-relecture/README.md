# Relecture professionnelle du contenu Mobilité

Les sources scientifiques de l’onglet Mobilité décrivent des **méthodes** (étirement
statique, dynamique, contracté-relâché…). Elles ne disent pas qu’un professionnel a validé
le **choix** de chaque mouvement, son **exécution**, ses **consignes**, sa **dose** et ses
**contre-indications**. Cette relecture sert à cela, avec une trace de qui a relu et quand.

Tant qu’un élément n’est pas relu, l’application affiche sous lui :
« Pas encore relu par un professionnel de santé. » Kinetic ne présente jamais la
bibliothèque comme validée par des professionnels avant que ce soit vrai.

## Fichiers

| Fichier               | Pour qui              | Usage                                                                                             |
| --------------------- | --------------------- | ------------------------------------------------------------------------------------------------- |
| `fiche-relecture.csv` | la personne qui relit | à ouvrir dans Excel, Numbers ou Google Sheets, une ligne par élément, colonnes à remplir à droite |
| `fiche-relecture.md`  | lecture, impression   | même contenu, mis en page                                                                         |

Les deux sont **générés** depuis le contenu réel de l’application :
`pnpm mobility:review-sheet`. Ne pas les modifier à la main. Un test échoue s’ils ne sont
plus à jour après une modification du contenu.

80 éléments : les règles de sécurité, les objectifs et messages clés, 53 mouvements,
17 routines et 8 tests d’amplitude.

## Pour la personne qui relit

Qui : de préférence un **kinésithérapeute** ; un médecin du sport, un enseignant en APA
ou un préparateur physique pour les routines d’échauffement.

Pour chaque ligne, vérifier :

1. **Choix** : ce mouvement est-il pertinent pour les muscles et exercices indiqués, et pour
   le niveau annoncé ?
2. **Exécution et consignes** : sont-elles justes, claires, sans ambiguïté dangereuse ?
3. **Erreurs fréquentes** : les bonnes, et formulées pour être évitées ?
4. **Dose** : séries, durée ou répétitions raisonnables pour un pratiquant de musculation ?
5. **Précautions** : manque-t-il une contre-indication ou un signal d’arrêt propre à ce
   mouvement ?

Puis remplir : **Verdict** (Validé, À corriger, À retirer), **Commentaire** (obligatoire
si À corriger ou À retirer : dire quoi changer), **Relu par**, **Profession**, **Date**.
Il est possible de ne relire qu’une partie des lignes.

La colonne **Empreinte** ne se modifie pas : elle identifie le texte exact relu.

## Pour enregistrer la relecture (développement)

1. Demander l’**accord écrit** de la personne pour afficher son nom et sa profession dans
   l’application. Sans accord, ne rien enregistrer.
2. Pour chaque ligne remplie, ajouter une entrée dans `MOBILITY_REVIEWS`
   (`packages/core/src/domain/mobility-review.domain.ts`), en recopiant l’empreinte de
   la fiche :

   ```ts
   {
     kind: 'mouvement',
     id: 'mob-genou-mur',
     fingerprint: 'xxxxxxxx', // colonne Empreinte de la fiche
     reviewer: { name: 'Prénom Nom', profession: 'kinesitherapeute' },
     date: '2027-01-15',
     verdict: 'valide',
   },
   ```

3. « À corriger » : corriger le contenu, régénérer la fiche, faire relire la nouvelle
   version. L’ancienne relecture devient automatiquement **périmée** : l’application
   affiche « Modifié depuis sa relecture » au lieu du nom.
4. « À retirer » : retirer le mouvement des routines, puis de la bibliothèque.

Les tests (`tests/domain/mobility-review.domain.test.ts`) refusent : un élément inconnu,
une date invalide ou future, une personne non identifiée, un verdict négatif sans
commentaire. Une relecture périmée n’est pas une erreur de test : l’application
l’affiche « Modifié depuis sa relecture » jusqu’à la nouvelle relecture.
