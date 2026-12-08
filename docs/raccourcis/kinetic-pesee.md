# Raccourci « Kinetic Pesée » (envoi à Santé) : définition de référence

Raccourci de l'app **Raccourcis** d'iPhone qui écrit dans Apple Santé une pesée saisie dans
Kinetic. Il sert seulement si l'option **Profil › Apple Santé (via Raccourcis) › Envoyer mes
pesées à Santé** est activée. Guide pour l'utilisateur :
[docs/iphone.md › Envoyer tes pesées à Santé](../iphone.md#envoyer-tes-pesées-à-santé).
Code : `sendWeightToHealth` (`apps/web/src/lib/health-shortcut.ts`) et `buildWeightRequest`
(`packages/core/src/domain/health-import.domain.ts`).

## Quand Kinetic le lance

- Après **Enregistrer** dans Pesées, pour une pesée saisie à la main : nouvelle pesée, ou
  poids / masse grasse modifiés. Une note seule modifiée, ou une pesée venue de Santé gardée
  telle quelle, ne sont pas renvoyées.
- Seules les pesées saisies sur cet iPhone partent (l'option est gardée sur l'appareil) :
  une pesée saisie sur le web ou un autre appareil, puis synchronisée, n'est pas envoyée.
- Le raccourci ne peut qu'**ajouter** dans Santé : une pesée corrigée s'ajoute à côté de
  l'ancienne (Santé fait alors la moyenne du jour) ; supprimée ou déplacée à une autre date
  dans Kinetic, elle reste dans Santé. Fais la même chose aussi dans l'app Santé
  (Parcourir › Mesures › Poids › Afficher toutes les données).
- Jamais sur le web, sur Android (Health Connect écrit déjà les pesées) ni dans l'IPA
  d'essai HealthKit quand Apple Santé y est activé (le plugin écrit déjà). Sans accès
  HealthKit (AltStore gratuit), l'IPA d'essai passe aussi par ce raccourci.
- Pas d'import automatique dans les 5 minutes après un envoi : un seul aller-retour vers
  Raccourcis.
- Pas de boucle : au prochain import, Santé renvoie cette pesée, mais Kinetic garde toujours
  la saisie manuelle du jour.

```text
shortcuts://x-callback-url/run-shortcut?name=Kinetic%20Pes%C3%A9e&input=text&text=<JSON>
  &x-success=com.lamajoker.kinetic://open/sante-pesee?n=<jeton>
  &x-error=com.lamajoker.kinetic://open/sante-erreur?n=<jeton>
  &x-cancel=com.lamajoker.kinetic://open/sante-annule?n=<jeton>
```

Entrée (texte JSON) :

```json
{ "v": 1, "kg": 72.4, "mg": 15.2, "date": "2026-12-07 08:00", "n": "<jeton>" }
```

- `kg` : poids en kilos (point décimal), dans les bornes de la saisie.
- `mg` : masse grasse en %, **absente** si elle n'a pas été saisie.
- `date` : maintenant pour une pesée du jour ; **midi** pour un jour passé (une pesée
  ancienne ne devient pas le poids actuel dans Santé).
- `n` : jeton du lancement, à renvoyer tel quel.

## Actions (noms français de l'app Raccourcis)

1. **Obtenir le dictionnaire** de l'**Entrée du raccourci** → `Pesée`.
2. **Enregistrer un échantillon de santé** : Type **Poids** (à choisir à la main : ce champ
   n'accepte pas de variable), Valeur = `kg` de `Pesée`, unité **kg**, Date = `date` de
   `Pesée`. Si la date n'est pas reconnue, ajoute avant **Obtenir les dates de l'entrée**
   sur `date`.
3. **Si** `mg` de `Pesée` **a une valeur** : **Enregistrer un échantillon de santé**, Type
   **Masse grasse**, Valeur = `mg`, unité **%**, même Date. Fin de la condition.
4. **Ouvrir les URL** : `com.lamajoker.kinetic://open/sante-pesee?n=[n]&ok=1`, où `[n]` est
   la valeur `n` de `Pesée`.

Retour dans Kinetic : « Pesée envoyée à Santé ». Si le raccourci manque ou échoue
(x-error) : « Pesée gardée dans Kinetic, pas envoyée à Santé : vérifie le raccourci
« Kinetic Pesée » et son accès à Santé ». La pesée reste toujours enregistrée dans Kinetic.
Une annulation (x-cancel) n'affiche rien : c'est toi qui as annulé.

## À vérifier au premier envoi

Dans **Santé › Parcourir › Mesures › Masse grasse**, la valeur doit être `15,2 %`. Si Santé
affiche `1 520 %`, ajoute avant l'étape 3 **Calculer** `mg ÷ 100` et utilise ce résultat.
