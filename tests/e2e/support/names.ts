/**
 * Les noms que lit une page (« r.emoji ») existent-ils dans les données qu'elle reçoit ?
 *
 * Un nom mal écrit dans un gabarit ne provoque aucune erreur : la page laisse juste un vide. Le
 * « Défi de la semaine » a ainsi perdu l'emoji de chacun de la 10.16 à la 10.18.
 */
import type { Page } from '@playwright/test';

/** Absents quand il n'y a rien à montrer : le gabarit le prévoit. */
const OPTIONAL = [
  'item.rec', // fil des amis : un record…
  'item.session', // … ou une séance
  'r.weigh', // Nutrition, « Ta semaine » : lien « Me peser » si la dernière pesée est ancienne
  'set.note',
  'term.example',
  'term.formula',
];

export interface NamesRead {
  /** Noms suivis jusqu'à leur valeur. */
  read: number;
  /** « nom : morceau absent », une fois chacun. */
  missing: string[];
}

export function namesRead(page: Page): Promise<NamesRead> {
  return page.evaluate((optional) => {
    type Scope = Record<string, unknown>;
    type Bound = Element & { _x_dataStack?: Scope[]; _x_teleportBack?: Bound };
    const scopes = (from: Element): Scope[] => {
      for (let el: Bound | null = from; el; el = el._x_teleportBack ?? el.parentElement)
        if (el._x_dataStack) return el._x_dataStack;
      return [];
    };
    const missing = new Set<string>();
    let read = 0;
    for (const el of document.querySelectorAll('*')) {
      for (const { name, value } of el.attributes) {
        // « :key » d'une liste se lit dans chaque ligne, pas sur le gabarit qui la porte.
        if (name === ':key' || !/^(:|x-(text|svg|emoji|show|if|for|model|bind))/.test(name))
          continue;
        const expression = value.replace(/'[^']*'/g, "''").replace(/^.*\bin\s/s, '');
        for (const [path] of expression.matchAll(
          /(?<![\w$.)\]])[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+/g,
        )) {
          const [root, ...rest] = path.split('.') as [string, ...string[]];
          const scope = scopes(el).find((s) => root in s);
          if (!scope) {
            if (!(root in window)) missing.add(`${path} : « ${root} » (${name})`);
            continue;
          }
          read++;
          let at: unknown = scope[root];
          for (const step of rest) {
            if (at === null || at === undefined) break; // rien encore : prévu par le gabarit
            if (!(step in Object(at))) {
              if (!optional.includes(path)) missing.add(`${path} : « ${step} » (${name})`);
              break;
            }
            at = (at as Scope)[step];
          }
        }
      }
    }
    return { read, missing: [...missing] };
  }, OPTIONAL);
}
