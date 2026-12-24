/** Mouvements → données compactes de moves.json : nombres arrondis, pièces de matériel partagées. */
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

export function pack(moves) {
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
  for (const [name, { k, g, ...rest }] of Object.entries(moves))
    out[name] = { k: keys(k, name), ...(g?.length ? { g: g.map(piece) } : {}), ...rest };
  return { pieces, moves: out };
}
