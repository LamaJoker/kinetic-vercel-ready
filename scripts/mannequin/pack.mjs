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

/** `exercises` : catalogue de l'app (public/exercises.v1.json), qui dit les muscles travaillés. */
export function pack(moves, exercises) {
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
    const { k, g, w = workedMuscles(muscles), ...rest } = moves[id];
    out[id] = { k: keys(k, id), ...(g?.length ? { g: g.map(piece) } : {}), w, ...rest };
  }
  return { pieces, moves: out };
}
