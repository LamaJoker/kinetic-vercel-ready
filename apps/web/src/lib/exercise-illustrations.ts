/**
 * Schémas d'exercices : fichiers statiques `public/exercises/<nom>.svg`
 * (générés par scripts/generate-exercise-illustrations.mjs), téléchargés au
 * premier affichage puis gardés en mémoire. Rien dans le JS initial : ce
 * module n'est importé que par la fiche d'un exercice et la Mobilité.
 *
 * Le SVG est inséré dans la page (directive x-svg, liste fermée d'éléments)
 * pour que exercise-illustrations.css (.k-ill) lui applique les couleurs du thème. Pas
 * d'illustration → chaîne vide, rien n'est affiché.
 */
import './exercise-illustrations.css';

/** URL publique du schéma (servi tel quel, hors bundle). */
export function illustrationUrl(name: string): string {
  return `/exercises/${name}.svg`;
}

type Fetcher = (
  url: string,
) => Promise<{ ok: boolean; headers: { get(n: string): string | null }; text(): Promise<string> }>;

const cache = new Map<string, Promise<string>>();

/**
 * Texte SVG du schéma (mémorisé). Refuse ce qui n'est pas un SVG (page de
 * repli HTML d'un déploiement, erreur) ; un échec permet un nouvel essai.
 */
export function loadIllustration(
  name: string,
  fetcher: Fetcher = (url) => fetch(url),
): Promise<string> {
  let pending = cache.get(name);
  if (!pending) {
    pending = fetcher(illustrationUrl(name)).then(async (res) => {
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || /text\/html/i.test(type)) throw new Error(`Schéma indisponible : ${name}`);
      const text = await res.text();
      if (!/^\s*<svg[\s>]/i.test(text)) throw new Error(`Schéma invalide : ${name}`);
      return text;
    });
    pending.catch(() => cache.delete(name));
    cache.set(name, pending);
  }
  return pending;
}

/** Vide la mémoire (tests). */
export function clearIllustrationCache(): void {
  cache.clear();
}
