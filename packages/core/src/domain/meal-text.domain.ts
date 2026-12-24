/**
 * Un repas écrit en une phrase : « 2 œufs, 150 g de riz et une banane ».
 *
 * Comme on tape au téléphone : avec ou sans virgules, la quantité avant ou après l'aliment
 * (« riz 150g poulet 200g »), nombres en lettres, fractions, fourchettes. Sans unité, le
 * nombre compte des portions usuelles (« 2 œufs ») ; au-delà de 20, ce sont des grammes
 * (« 150 riz »). Rien n'est ajouté sans que l'utilisateur ait vu la liste : ici, on propose.
 *
 * Trois temps : les mots (`readWords`), les aliments et leur quantité, puis la recherche dans
 * la base (`resolve`). Ce qui n'est pas trouvé reste dans la liste, pour le dire.
 *
 * Pur, sans I/O. Pas de `(?<…)` dans les expressions : iOS 15 ne sait pas les lire.
 */
import type { FoodServing } from './food-portions.domain.js';
import { foldText } from './text-search.domain.js';

/** `usual` : mots vagues (« riz », « lait ») pour lesquels c'est l'aliment d'usage. */
export interface MealFood {
  name: string;
  usual?: readonly string[];
  servings?: unknown;
}

/** Portions connues d'un aliment (« œuf », « tranche »…). */
type Servings = readonly FoodServing[] | undefined;

/** Quantité lue : des grammes, ou un nombre de portions (d'un nom donné, ou la première). */
export type MealAmount = { grams: number } | { count: number; serving: string };

export interface MealLine<T> {
  /** Morceau tel que tapé. */
  text: string;
  amount: MealAmount;
  /** Aliments possibles, le plus probable d'abord. Vide : rien trouvé. */
  choices: T[];
}

/** Un mot sans accent ni majuscule, et sa place dans le texte ; '' : séparation. */
interface Word {
  w: string;
  from: number;
  to: number;
}

/** Un aliment de la phrase ; `closed` : sa quantité est venue après lui. */
interface Item {
  words: Word[];
  amount: MealAmount | null;
  from: number;
  to: number;
  closed?: boolean;
}

type Table = Readonly<Record<string, number>>;
/** De un à seize, puis les dizaines à partir de vingt. */
const NUMBERS =
  'un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize vingt trente quarante cinquante soixante';
/** Ceux qui multiplient (« trois quarts », « deux cents »). */
const TIMES: Table = {
  demi: 0.5,
  moitie: 0.5,
  tiers: 1 / 3,
  quart: 0.25,
  dizaine: 10,
  douzaine: 12,
  cent: 100,
};
/** Grammes par unité ; les liquides de la base sont comptés à 1 g par ml. */
const UNITS: Table = {
  kg: 1000,
  kilo: 1000,
  livre: 500,
  g: 1,
  gr: 1,
  gramme: 1,
  l: 1000,
  litre: 1000,
  pinte: 500,
  dl: 100,
  cl: 10,
  ml: 1,
};
/** Au-delà, un nombre seul est un poids. */
const MAX_COUNT = 20;
const MAX_GRAMS = 5000;
const MAX_CHOICES = 8;

/** Mots sans rôle : « environ », « ce midi », « j'ai mangé ». */
const NOISE =
  /^(?:environ|env|entre|maxi?|peu|pres|presque|quelques?|ce|matin|midi|soir|dejeuner|dej|diner|gouter|repas|hier|aujourd|hui|j|ai|mange|pris|bu|mon|ma|mes)$/;
const OF = /^(?:de|du|des|d)$/;
const SMALL = /^(?:de|du|des|d|la|le|les|l|a|au|aux|en|sans)$/;
const LINK = /^(?:et|avec|sur)$/;
/** Précisions laissées de côté si l'aliment n'existe pas avec elles (« banane mûre »). */
const DETAIL =
  /^(?:(?:grille|saute|poele|roti|bouilli|cuit|cru|mur|entier|chaud|froid|surgele|allege|rape|fondu)e?s?|frais|fraiches?|bio|maison|nature|vapeur)$/;
const SIZE = /^(?:petit|moyen|grand|gros)/;
const SERVING =
  /^(?:tranche|verre|bol|tasse|mug|poignee|part|portion|pot|filet|morceau|bout|carre|assiette|cann?ette|bouteille|boite|barquette|sachet|paquet|tablette|boule|dose|scoop|shaker|louche|noix?|noisette|brique|gousse|quartier|cs|cc|cuill?ere)$/;
/** Cuillères : poids usuel, pour les aliments qui n'ont pas cette portion. */
const SPOONS: Readonly<Record<string, string>> = {
  cs: 'c a soupe|15',
  cc: 'c a cafe|5',
  cuillere: 'c a|15',
};

const singular = (q: string): string =>
  q
    .split(' ')
    .map((w) => (w.length > 3 ? w.replace(/[sx]$/, '') : w))
    .join(' ');
const labelOf = (s: FoodServing): string => singular(foldText(s.label));
const query = (ws: readonly Word[]): string =>
  ws
    .map((x) => x.w)
    .join(' ')
    .replace('.50', 'demi');

/** Valeur d'un mot, au pluriel ou au féminin aussi. */
function read(table: Table, w: string): number | undefined {
  const v = table[w] ?? table[w.replace(/[es]$/, '')];
  return typeof v === 'number' ? v : undefined;
}

/** Mots du texte. Les remplacements gardent la longueur : les positions restent justes. */
function readWords(text: string): Word[] {
  const low = text
    .toLowerCase()
    .replace(/[à-ÿ]/g, (c) => c.normalize('NFD')[0]!)
    .replace(/(\d)[/⁄](\d)(?!\d)/g, (m, a: number, b: number) =>
      a < b ? (a / b).toFixed(2).slice(1) : m,
    )
    .replace(/(\d *)[-–—](?= *\d)/g, '$1a')
    .replace(/([a-zœ])-(?=[a-z])/g, '$1 ')
    // « un verre et demi » : 1,5 verre
    .replace(/([a-zœ]+) et (?:demie?|\.50)\b/g, (m, w: string) => `.50 ${w.padStart(m.length - 4)}`)
    .replace(/[×*]/g, 'x')
    // « c. à soupe », « cuillères à café », « cas », « cc »
    .replace(/\bc(?:uil[a-z]*)?[. ]*a?[. ]*(s|soupe|c|cafe)\b\.?/g, (m, s: string) =>
      `c${s[0]!}`.padEnd(m.length, '_'),
    );
  const out: Word[] = [];
  // « 5 % » reste un mot ; apostrophes, parenthèses, « ~ » et « : » sont ignorés.
  for (const m of low.matchAll(/\d+(?:[.,]\d+)?(?: ?%)?|\.\d\d|[a-zœ]+_*|\n|[^\s'’()"«»~≈:]/gu)) {
    const w = m[0].replace(/[ _]+/, '').replace('œ', 'oe');
    if (!NOISE.test(w))
      out.push({
        w: /^(?:\W+|puis|plus)$/.test(w) ? '' : w,
        from: m.index,
        to: m.index + m[0].length,
      });
  }
  return out;
}

/** Nombre au rang `start` : chiffres ou lettres, fraction, fourchette (sa moyenne), produit. */
function readNumber(at: (i: number) => string, start: number): { n: number; next: number } | null {
  const first = at(start) === 'x' ? start + 1 : start;
  const letters = /^[a-z]/.test(at(first));
  let n = 0;
  let i = first;
  for (; at(i); i++) {
    const w = at(i);
    const rank = NUMBERS.split(' ').indexOf(w.replace(/^(un|vingt)[es]$/, '$1'));
    const v = rank < 0 ? Number(w.replace(',', '.')) : rank < 16 ? rank + 1 : (rank - 14) * 10;
    const times = read(TIMES, w);
    // « demi-écrémé », « 1/2 sel » : dans le nom
    if ((times ?? v) < 1 && /^(?:ecreme|sel)/.test(at(i + 1))) break;
    if (times) n = (n || 1) * times;
    else if (v === 20 && n % 100 === 4 && letters) n += 76;
    else if (i === first ? v >= 0 : v < 1 || (letters && n >= 20 && v < (n % 100 ? 20 : 100)))
      n += v;
    else break;
  }
  if (i === first) return null;
  // « la moitié d'une pizza », « 150 à 200 g », « 2 x 125 g »
  const link = at(i);
  const more = /^(?:d|a|ou|x)$/.test(link) ? readNumber(at, i + 1) : null;
  if (!more) return { n, next: link === 'x' ? i + 1 : i };
  return { n: /[dx]/.test(link) ? n * more.n : (n + more.n) / 2, next: more.next };
}

const scale = (a: MealAmount, n: number): MealAmount =>
  'grams' in a ? { grams: a.grams * n } : { ...a, count: a.count * n };

/** Poids (g) d'une quantité pour cet aliment. */
export function mealGrams(amount: MealAmount, known: Servings): number {
  let grams: number;
  if ('grams' in amount) grams = amount.grams;
  else {
    const [name = '', spoon] = amount.serving.split('|');
    const servings = known ?? [];
    const labelled = (n: string) => n && servings.find((s) => labelOf(s).startsWith(n));
    const own = labelled(name);
    // « grosse pomme » : la portion de ce nom, sinon celle de l'aliment, un peu plus lourde.
    const plain = name.replace(/^(?:petit|moyen|grand|gros)\S* /, '');
    const size = own || plain === name || name[0] === 'm' ? 1 : name[0] === 'p' ? 0.8 : 1.2;
    const g = (own || labelled(plain) || labelled(plain.split(' ')[0]!) || undefined)?.g;
    grams = amount.count * size * (g ?? (spoon ? Number(spoon) : (servings[0]?.g ?? 100)));
  }
  return Math.min(MAX_GRAMS, Math.max(0, Math.round(grams * 10) / 10));
}

/**
 * Lit la phrase, ou null si ce n'en est pas une (un seul aliment sans quantité : la recherche
 * habituelle s'en charge). `search` : la recherche de la page, mes aliments d'abord, sans
 * tolérer de faute si `exact` ; `mine` : aliment déjà mangé, il passe devant l'aliment d'usage.
 */
export function parseMealText<T extends MealFood>(
  text: string,
  search: (query: string, exact?: boolean) => T[],
  mine: (food: T) => boolean = () => false,
): MealLine<T>[] | null {
  const typed = text.replace(/[½¼¾]/g, ' $&').normalize('NFKC');
  const words = readWords(typed);
  const at = (i: number): string => words[i]?.w ?? '';
  const lines: MealLine<T>[] = [];
  let quantities = 0;

  const seen = new Map<string, T[]>();
  const find = (ws: readonly Word[], exact: boolean): T[] => {
    const q = query(ws);
    const key = q + exact;
    if (!seen.has(key)) seen.set(key, search(q, exact));
    return seen.get(key)!;
  };
  const exact = (ws: readonly Word[]): T[] => find(ws, true);
  /** Un seul aliment ? « œufs jambon » est dans « Galette (jambon, œuf) », mais non. */
  const names = (ws: readonly Word[]): boolean => {
    const q = singular(query(ws));
    const all = q.split(' ');
    // Début du nom, mots qui s'y suivent, ou mot-clé (« steak haché 5% »).
    return exact(ws).some((f) => {
      const name = singular(foldText(f.name));
      return (
        name.startsWith(all[0]!) ||
        name.includes(q) ||
        all.some((w) => !SMALL.test(w) && !name.includes(w))
      );
    });
  };
  /** Ces mots (« 4 fromages », « ail et fines ») se suivent-ils dans le nom d'un aliment ? */
  const inName = (ws: readonly Word[], part: string): boolean =>
    exact(ws).some((f) => ` ${foldText(f.name)}`.includes(` ${part}`));
  const served = (f: T, unit: string): boolean =>
    ((f.servings as Servings) ?? []).some((s) => labelOf(s).split(' ')[0] === unit.split(' ')[0]);
  const hasServing = (ws: readonly Word[], unit: string): boolean =>
    exact(ws).some((f) => served(f, unit));

  /** Les aliments d'un morceau : un seul, ou plusieurs à la suite (« burger frites coca »). */
  const split = (ws: Word[]): Word[][] => {
    const parts: Word[][] = [];
    let unknown = 0;
    for (let p = 0, next = 0; p < ws.length; p = next) {
      const { w } = ws[p]!;
      next = p + 1;
      // « confiture de fraises » : confiture ; « café sans sucre » : café.
      if (parts.length && (w === 'sans' || (OF.test(w) && !/^tartine/.test(ws[p - 1]!.w)))) break;
      // « burger petite frite », mais « poulet petits pois »
      if (SMALL.test(w) || DETAIL.test(w) || (SIZE.test(w) && !exact(ws.slice(p, p + 2)).length))
        continue;
      let end = 0;
      for (let k = next; k <= ws.length && exact(ws.slice(p, k)).length; k++)
        if (!SMALL.test(ws[k - 1]!.w) && names(ws.slice(p, k))) end = k;
      if (end) parts.push(ws.slice(p, (next = end)));
      else {
        // Mots inconnus à la suite : un seul morceau.
        if (p && unknown === p) parts.at(-1)!.push(ws[p]!);
        else parts.push([ws[p]!]);
        unknown = next;
      }
    }
    // Une faute de frappe : l'aliment entier s'il se retrouve ainsi.
    return unknown && find(ws, false).length ? [ws] : parts;
  };

  const resolve = ({ words: all, amount: given, from, to, closed }: Item): void => {
    let ws = all;
    let amount = given;
    let size = '';
    let serving = '';
    if (ws[0] && SIZE.test(ws[0].w) && (ws.length < 2 || !exact(ws).length)) {
      size = `${ws[0].w} `;
      ws = ws.slice(1);
    }
    // « 2 tranches de pain », « 1 pavé de saumon », mais « 2 noix de cajou »
    const unit = singular(ws[0]?.w ?? '');
    const of = OF.test(ws[1]?.w ?? '');
    const rest = ws.slice(of ? 2 : 1);
    if (
      rest.length &&
      (SERVING.test(unit) || (of && (unit === 'salade' || hasServing(rest, unit)))) &&
      !inName(ws, query(ws))
    ) {
      serving = SPOONS[unit] ?? unit;
      ws = rest;
      amount ??= { count: 1, serving: '' };
    }
    const parts = split(ws);
    if (parts.length && amount) quantities += 1;
    parts.forEach((part, n) => {
      const last = n === parts.length - 1;
      const word = singular(query(part));
      const own = ((closed ? last : !n) && amount) || { count: 1, serving: '' };
      const named = ('count' in own && own.serving) || (n ? '' : serving);
      // « 2 tranches de saumon » : le fumé ; « un verre de rouge » : le vin.
      const rank = (f: T): number =>
        (/^(?:tranche|verre)/.test(named) && !served(f, named) ? 3 : 0) +
        (mine(f) && foldText(f.name).startsWith(word.split(' ')[0]!)
          ? 0
          : f.usual?.map(singular).includes(word)
            ? 1
            : 2);
      lines.push({
        text: typed.slice(n ? part[0]!.from : from, last ? to : part.at(-1)!.to).trim(),
        // Sans portion nommée, celle du nom : « une baguette », pas « demi-baguette ». Mais
        // « skyr et amandes » : la portion d'usage, pas une amande.
        amount:
          'grams' in own
            ? own
            : {
                count: own.count,
                serving:
                  (n ? '' : size) +
                  (named || (own !== amount && /[sx]$/.test(part[0]!.w) ? '' : word)),
              },
        choices: [...find(part, false)].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_CHOICES),
      });
    });
  };

  const items: Item[] = [];
  let cur: Item | null = null;
  const open = (from: number, amount: MealAmount | null): Item => {
    const item: Item = { words: [], amount, from, to: from };
    items.push(item);
    return item;
  };
  /** Ce qui suit est encore un aliment, pas une fin ni une quantité. */
  const isFood = (i: number): boolean => /^[a-z]/.test(at(i)) && !LINK.test(at(i));

  /** Portion de l'aliment qui précède : « pain de mie 2 tranches », « glace 2 boules ». */
  const isPortion = (unit: string, i: number): boolean =>
    !!cur?.words.length &&
    !OF.test(at(i + 1)) &&
    (hasServing(cur.words, unit) ||
      (SERVING.test(unit) && !isFood(i + 1) && !unit.startsWith('noi')));

  /** Quantité : pour l'aliment qui précède s'il n'en a pas encore, sinon pour le suivant. */
  const addAmount = (word: Word, n: number, next: number): number => {
    const times = word.w === 'x';
    const unit = singular(at(next));
    const per = read(UNITS, at(next));
    const weight = per !== undefined || n > MAX_COUNT;
    const portion = !weight && isPortion(unit, next);
    const end = per === undefined && !portion ? next : next + 1;
    let amount: MealAmount = weight
      ? { grams: n * (per ?? 1) }
      : { count: n, serving: portion ? (SPOONS[unit] ?? unit) : '' };
    const ends = !isFood(end);
    const before = cur?.amount;
    const bare = before && 'count' in before && !before.serving ? before.count : 0;
    if (
      cur?.words.length &&
      (times ||
        (before
          ? bare && (portion || (weight && ends))
          : (weight || portion || ends) && !OF.test(at(end))))
    ) {
      // « skyr 150 g x2 » ; « 2 steaks de 125 g » : chacun ; « 3 œufs 150 g » : en tout.
      if (before && times) amount = scale(before, n);
      else if (bare && OF.test(cur.words.at(-1)!.w)) amount = scale(amount, bare);
      cur.amount = amount;
      cur.closed = true;
    } else cur = open(word.from, amount);
    cur.to = words[end - 1]!.to;
    return end;
  };
  const addWord = (word: Word, after?: Word): void => {
    const { w } = word;
    const last = cur?.words.at(-1);
    if (LINK.test(w)) {
      // « ail et fines herbes » est dans un nom ; « poulet et riz » sont deux aliments.
      if (cur && last && after && inName([...cur.words, after], `${last.w} ${w} ${after.w}`))
        return;
      cur = null;
    }
    // « riz 100 g cru », « poulet 150 g au curry » : la suite du même aliment.
    else if (!w || (cur?.closed && !DETAIL.test(w) && !/^aux?$|^a$/.test(w))) cur = null;
    if (!w || LINK.test(w) || (SMALL.test(w) && !cur?.words.length)) return;
    cur ??= open(word.from, null);
    cur.closed &&= DETAIL.test(w);
    cur.words.push(word);
    cur.to = word.to;
  };

  let named = -1;
  for (let i = 0; i < words.length; ) {
    const word = words[i]!;
    const after = words[i + 1];
    // « pizza 4 fromages », « quatre-quarts » : ce nombre et sa suite sont dans le nom.
    if (
      after &&
      /^(?:\d+|quatre)$/.test(word.w) &&
      inName([word, after], `${word.w} ${singular(after.w)}`)
    )
      named = i + 1;
    const number = i > named && readNumber(at, i);
    if (number) i = addAmount(word, number.n, number.next);
    else {
      addWord(word, after);
      i += 1;
    }
  }
  items.forEach(resolve);
  const found = lines.filter((l) => l.choices.length).length;
  return found > 1 || (found && quantities) ? lines : null;
}
