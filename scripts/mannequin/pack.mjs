/** Mouvements → données compactes de moves.json : nombres arrondis, pièces de matériel partagées. */
import { workedMuscles } from './muscles.mjs';

const round = (v) => +v.toFixed(1);

/** Un mouvement ne garde, d'une pose clé à l'autre, que ce qui change. */
function keys(list, name) {
  const seen = {};
  return list.map((key) => {
    const out = {};
    for (const [f, v] of Object.entries(key)) {
      if (!v) continue;
      const now = v.map(round);
      if (now.some(Number.isNaN)) throw new Error(`${name} : nombre illisible dans « ${f} »`);
      if (seen[f]?.join() === now.join()) continue;
      out[f] = seen[f] = now;
    }
    // Un membre droit réglé à part l'est dans toutes les poses : sinon il garderait la précédente.
    for (const f of ['A', 'L'])
      if (seen[f] && !key[f]) throw new Error(`${name} : « ${f} » manque dans une pose`);
    return out;
  });
}

/**
 * `exercises` : ce que l'app montre (catalogue, puis bibliothèque de mobilité), avec les muscles
 * travaillés. `like` : même mouvement qu'un autre, aux champs donnés près. `still` : instant de
 * l'image fixe (STILL, moves.mjs).
 */
export function pack(moves, exercises, still) {
  const pieces = [];
  const known = new Map();
  const piece = (p) => {
    const row = p.map((v) => (typeof v === 'string' ? v : +v.toFixed(2)));
    const id = JSON.stringify(row);
    if (!known.has(id)) {
      known.set(id, pieces.length);
      pieces.push(row);
    }
    return known.get(id);
  };
  const out = {};
  for (const { id, muscles } of exercises) {
    if (!moves[id]) throw new Error(`${id} : pas de mouvement`);
    const { k, g, w = workedMuscles(muscles), like, ...rest } = moves[id];
    if (like && !out[like]) throw new Error(`${id} : « ${like} » inconnu ou placé après`);
    const own = like
      ? { like, ...(`${w}` === `${out[like].w}` ? {} : { w }) }
      : { k: keys(k, id), w };
    out[id] = { ...own, ...(g?.length ? { g: g.map(piece) } : {}), ...rest };
    if (id in still) out[id].i = still[id];
  }
  for (const id of Object.keys(still))
    if (!out[id]) throw new Error(`${id} : image sans mouvement`);
  return { pieces, moves: out };
}
