# Étirement et contraction

Depuis la 10.12, chaque exercice de musculation porte une étiquette, et chaque séance créée par
l'application contient, pour chaque muscle, un exercice de chaque sorte.

| Étiquette          | Le plus dur est…                                           | Exemples                                                         |
| ------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------- |
| **En étirement**   | la partie du mouvement où le muscle est étiré              | développé couché, squat, tractions, curl incliné, leg curl assis |
| **En contraction** | la partie du mouvement où le muscle est court et contracté | écarté à la poulie, leg extension, rowing, élévation latérale    |

Restent sans étiquette : cardio, maintiens, portés et mouvements du corps entier.

## Où c'est dans le code

- Classement et reconnaissance des exercices personnels par leur nom :
  `packages/core/src/domain/exercise-tension.domain.ts`, vérifié sur tout le catalogue par
  `tests/unit/exercise-tension.test.ts`.
- Séances par paires : `workout-generator.domain.ts` (générateur, « Mon programme ») et
  `apps/web/src/lib/training/seed.ts` (modèles fournis).
- Ce qui manque à un modèle (« À compléter ») : `tensionGaps`.

## Ce que disent les études

Elles confirment le classement, muscle par muscle, plus qu'elles ne désignent un gagnant :

- **Ischios** : assis, le muscle travaille plus étiré qu'allongé ; il a plus grossi (+14 % contre
  +9 %). Maeo et al. 2021,
  [Greater Hamstrings Muscle Hypertrophy but Similar Damage Protection after Training at Long versus Short Muscle Lengths](https://pubmed.ncbi.nlm.nih.gov/33009197/).
- **Triceps** : bras au-dessus de la tête, +19,9 % contre +13,9 % bras le long du corps. Maeo et
  al. 2023, [étude](https://pubmed.ncbi.nlm.nih.gov/35819335/).
- **Mollets** : debout, +12,4 % (jumeau externe) et +9,2 % (interne) ; assis, +1,7 % et +0,6 %.
  Kinoshita et al. 2023,
  [Triceps surae muscle hypertrophy is greater after standing versus seated calf-raise training](https://www.frontiersin.org/articles/10.3389/fphys.2023.1272106/full).
- **Épaules** : l'élévation latérale est la plus dure bras le long du corps à la poulie, bras levé
  avec un haltère ; même progrès avec les deux. Larsen et al. 2025,
  [Dumbbell versus cable lateral raises for lateral deltoid hypertrophy](https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2025.1611468/full).
- **Tous muscles confondus**, les synthèses ne s'accordent pas :
  [amplitude partielle, muscle long ou court](https://pure.ulster.ac.uk/en/publications/muscle-hypertrophy-from-partial-repetition-at-long-vs-short-muscl/),
  [Wolf et al. 2025](https://www.sciopen.com/local/article_pdf/10.1016/j.smhs.2025.03.001.pdf),
  [Which ROMs Lead to Rome?](https://pubmed.ncbi.nlm.nih.gov/36662126/).

L'application décrit donc les exercices, sans les noter ni promettre plus de muscle avec l'un des
deux. Associer les deux par muscle est une méthode d'entraîneur ancienne
([Positions of Flexion](https://www.x-rep.com/?p=70032)) : elle varie la partie du mouvement qui
travaille le plus.
