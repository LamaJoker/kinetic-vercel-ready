/**
 * Mannequin 3D : fichiers à jour, un mouvement juste par exercice, geste de mobilité et test
 * d'amplitude ; un mètre ruban bien placé pour chaque tour de corps.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOBILITY_DRILLS, ROM_TESTS } from '@kinetic/core';
import { SKELETON, movesFile } from '../../scripts/generate-mannequin.mjs';
import { readBody } from '../../apps/web/src/lib/mannequin/body';
import {
  ANCHORS,
  anchorFrames,
  buildGear,
  type Piece,
} from '../../apps/web/src/lib/mannequin/gear';
import {
  buildTrack,
  keyAt,
  mirror,
  progress,
  toPose,
  unfold,
  type Entry,
  type Move,
} from '../../apps/web/src/lib/mannequin/move';
import {
  RAD,
  add,
  bone as frame,
  cross,
  dot,
  place,
  size,
  solve,
  type Side,
  type Skeleton,
  type Vec,
} from '../../apps/web/src/lib/mannequin/pose';

const DIR = resolve(__dirname, '../../apps/web/src/lib/mannequin');
const text = readFileSync(resolve(DIR, 'moves.json'), 'utf8');
const file = JSON.parse(text) as { pieces: Piece[]; moves: Record<string, Entry> };
const { pieces } = file;
const moves = unfold(file.moves);
const raw = readFileSync(resolve(DIR, 'body.bin'));
const body = readBody(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const S: Skeleton = body.skeleton;
const catalogue = (
  JSON.parse(
    readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
  ) as { id: string }[]
).map((e) => e.id);
const gap = (a: Vec, b: Vec) => size(add(a, b, -1));
/** Mètre ruban de la page Mensurations : il a son propre cadre et ne colore aucun muscle. */
const isTape = (id: string) => id.startsWith('tape-');

/** Instants d'un mouvement : ses poses clés, et deux entre chacune. */
function* moments(move: Move) {
  const track = buildTrack(move);
  const span = track.keys.length - (track.loop ? 0 : 1);
  for (let i = 0; i <= span * 3; i++) {
    const pose = toPose(keyAt(track, i / 3), track);
    yield { track, pose, sides: solve(pose, S), key: i % 3 === 0 };
  }
}
/** Ce qui ne va pas, exercice par exercice (une seule ligne chacun). */
function faults(check: (id: string, move: Move) => string | undefined): string[] {
  return Object.entries(moves).flatMap(([id, move]) => check(id, move) ?? []);
}

/** Pose de la sculpture (stage.ts) : bras à 45°, jambes à 8°. */
const LIMB = (b: number) => ({ reach: false, v: [0, b, 0, b], end: [90, 0] as const });
const REST = {
  at: [0, (S.thigh + S.shank) * Math.cos(8 * RAD) + S.ankle, 0] as const,
  ...{ yaw: 0, lean: 0, roll: 0, chestLean: 0, chestRoll: 0, twist: 0, headLean: 0, headYaw: 0 },
  ...{ shrug: 0, reach: 0, wrist: 0, palms: false, onChest: false },
  arms: [LIMB(45), LIMB(45)] as const,
  legs: [LIMB(8), LIMB(8)] as const,
};

/** Points de peau de chaque côté, dans le repère de chacun de leurs os. */
const ALL_SKIN = solve(REST, S).map(({ bones }, side) => {
  const { shape, skin, muscles } = body.half;
  const flip = side ? -1 : 1;
  return Array.from({ length: shape.length / 6 }, (_, n) => {
    const [x, y, z, nx, ny, nz] = shape.subarray(n * 6, n * 6 + 6);
    return {
      muscle: muscles[n]!.a,
      parts: [0, 1, 2].map((k) => {
        const bone = skin[n * 8 + k]!;
        const [a, b, c, o] = bones[bone]!;
        const own = (v: Vec): Vec => [dot(a, v), dot(b, v), dot(c, v)];
        return {
          bone,
          share: skin[n * 8 + 4 + k]! / 255,
          own: own(add([x! * flip, y!, z!], o, -1)),
          turn: own([nx! * flip, ny!, nz!]),
        };
      }),
    };
  });
});
/** Un sur cinq : assez pour savoir où passe la peau. */
const SKIN = ALL_SKIN.map((points) => points.filter((_, n) => n % 5 === 0));

const TRUNK = [0, 1, 2, 5, 6, 10];
/**
 * Les onze tours de corps de la page, et la taille au plus étroit (femmes) : os dont la peau est
 * mesurée, et côté d'un membre.
 */
const GIRTHS: Record<string, { bones: number[]; side?: 0 | 1 }> = {
  'tape-neck': { bones: [2, 3, 4, 5] },
  'tape-shoulders': { bones: [...TRUNK, 7] },
  'tape-chest': { bones: TRUNK },
  'tape-waist': { bones: TRUNK },
  'tape-waist-narrow': { bones: TRUNK },
  'tape-hips': { bones: [...TRUNK, 11] },
  'tape-leftBicep': { bones: [6, 7, 8], side: 0 },
  'tape-rightBicep': { bones: [6, 7, 8], side: 1 },
  'tape-leftThigh': { bones: [10, 11, 12], side: 0 },
  'tape-rightThigh': { bones: [10, 11, 12], side: 1 },
  'tape-leftCalf': { bones: [12, 13, 14], side: 0 },
  'tape-rightCalf': { bones: [12, 13, 14], side: 1 },
};

describe('fichiers générés', () => {
  it('moves.json est à jour (node scripts/generate-mannequin.mjs moves)', () => {
    expect(movesFile() === text).toBe(true);
  });

  it('le corps a le squelette des mouvements (node scripts/generate-mannequin.mjs)', () => {
    for (const [name, value] of Object.entries(SKELETON)) {
      const read = [S[name as keyof Skeleton]].flat();
      [value].flat().forEach((v, i) => expect(read[i], name).toBeCloseTo(v, 1));
    }
  });

  it('corps lisible : triangles, os et parts valides, assez léger', () => {
    expect(raw.length).toBeLessThan(45_000);
    for (const { shape, skin, index } of [body.half, body.fist, body.flat]) {
      const points = shape.length / 6;
      expect(Math.max(...index)).toBeLessThan(points);
      expect(shape.every(Number.isFinite)).toBe(true);
      for (let v = 0; v < points; v++) {
        const [b0, b1, b2, , w0, w1, w2] = skin.subarray(v * 8, v * 8 + 8);
        expect(Math.max(b0!, b1!, b2!)).toBeLessThan(16);
        expect(Math.abs(w0! + w1! + w2! - 255)).toBeLessThan(3);
      }
    }
  });
});

describe('un mouvement par exercice, geste de mobilité et test d’amplitude', () => {
  it('tous, et aucun de trop', () => {
    const drills = [...MOBILITY_DRILLS, ...ROM_TESTS].map((d) => d.id);
    expect(Object.keys(moves).sort()).toEqual(
      [...catalogue, ...drills, ...Object.keys(GIRTHS)].sort(),
    );
  });

  it('muscles à colorer : toujours un principal, tous présents sur le corps', () => {
    const drawn = new Set(body.half.muscles.map((m) => m.a));
    expect(
      faults((id, { w: [main, help] }) =>
        !!main.length !== isTape(id) && [...main, ...help].every((m) => drawn.has(m))
          ? undefined
          : id,
      ),
    ).toEqual([]);
  });

  it('un seul bras ou une seule jambe travaille : un seul côté en couleur', () => {
    const LEGS = [14, 15, 16, 17, 18, 19, 20, 21];
    expect(
      faults((id, { k, c, o, w: [main] }) => {
        if (!catalogue.includes(id)) return undefined;
        const moves = (f: 'a' | 'A') => new Set(k.flatMap((key) => key[f]?.join() ?? [])).size > 1;
        const own = (f: 'A' | 'L') => k.some((key) => key[f]);
        const arm = own('A') && moves('a') !== moves('A') && !main.some((m) => LEGS.includes(m));
        const leg = own('L') && main.every((m) => LEGS.includes(m));
        return (!c && (arm || leg)) === !!o ? undefined : id;
      }),
    ).toEqual([]);
    // Flexion latérale : c'est le côté sans haltère qui remonte le buste.
    expect([moves.sarow!.o, moves.pistol!.o, moves.side_bend!.o]).toEqual([1, 1, 2]);
  });

  it('geste « par côté » : le gauche en couleur, sauf si les deux travaillent', () => {
    const both = ['dyn-cossack', 'dyn-90-90', 'act-dead-bug', 'act-marche-laterale'];
    const side = MOBILITY_DRILLS.filter((d) => d.dose.perSide && !both.includes(d.id));
    expect(MOBILITY_DRILLS.filter((d) => moves[d.id]!.o).map((d) => d.id)).toEqual(
      side.map((d) => d.id),
    );
    expect(side.every((d) => moves[d.id]!.o === 1)).toBe(true);
    expect(ROM_TESTS.map((t) => moves[t.id]!.o === 1)).toEqual(ROM_TESTS.map((t) => t.perSide));
  });

  it('étirement tenu : l’arrivée dure plus longtemps que le reste du mouvement', () => {
    const still = (id: string) => {
      const track = buildTrack(moves[id]!);
      const last = track.keys.length - 1;
      return Array.from({ length: 400 }, (_, i) => progress(track, i / 40) === last).filter(Boolean)
        .length;
    };
    expect(
      MOBILITY_DRILLS.filter((d) => d.category === 'statique' && still(d.id) < 80).map((d) => d.id),
    ).toEqual([]);
    // Un test d'amplitude aussi : le temps de voir ce qui se mesure.
    expect(ROM_TESTS.filter((t) => still(t.id) < 80).map((t) => t.id)).toEqual([]);
    expect(still('sq')).toBeLessThan(60);
  });

  it('le muscle principal est tourné vers la vue de départ', () => {
    // Part de sa surface face à l'œil, au meilleur instant (ce qui le cache n'est pas compté).
    const facing = (move: Move) => {
      const [yaw, pitch] = [(move.v ?? 50) * RAD, (move.u ?? 9) * RAD];
      const eye: Vec = [
        Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(yaw) * Math.cos(pitch),
      ];
      const skin = SKIN.map((points, i) =>
        points.filter((p) => move.w[0].includes(p.muscle) && (!move.o || move.o === i + 1)),
      );
      let best = 0;
      for (const { sides, key } of moments(move)) {
        if (!key) continue;
        let seen = 0;
        skin.forEach((points, i) => {
          for (const { parts } of points)
            seen += Math.max(
              0,
              parts.reduce((sum, { bone, share, turn }) => {
                const f = sides[i]!.bones[bone]!;
                return sum + share * (dot(eye, place(f, turn)) - dot(eye, f[3]));
              }, 0),
            );
        });
        best = Math.max(best, seen / (skin[0]!.length + skin[1]!.length));
      }
      return best;
    };
    expect(faults((id, m) => (!isTape(id) && !(facing(m) >= 0.1) ? id : undefined))).toEqual([]);
  });

  it('matériel : pièces connues et toutes utiles, huit tiges au plus (limite du dessin)', () => {
    const used = new Set(Object.values(moves).flatMap((m) => m.g ?? []));
    expect(used.size).toBe(pieces.length);
    expect(Math.max(...used)).toBe(pieces.length - 1);
    for (const [shape, material, anchor, ...v] of pieces) {
      expect(['t', 'b', 'o', 'r', 'w', 'm']).toContain(shape);
      // Le mètre ruban a sa couleur, et lui seul.
      if (shape === 'm') expect(material).toBe(4);
      else expect(material).toBeLessThan(4);
      expect(anchor).toBeLessThan(ANCHORS.length);
      expect(v.every(Number.isFinite)).toBe(true);
    }
    expect(
      faults((id, m) =>
        buildGear((m.g ?? []).map((i) => pieces[i]!)).rods.length > 8 ? id : undefined,
      ),
    ).toEqual([]);
  });

  it('mur : un seul, en dernier, effacé quand on le regarde de derrière', () => {
    const walls = (m: Move) => (m.g ?? []).map((i) => pieces[i]![0] === 'w');
    expect(faults((id, m) => (walls(m).slice(0, -1).includes(true) ? id : undefined))).toEqual([]);
    const gear = (id: string) => buildGear(moves[id]!.g!.map((i) => pieces[i]!));
    // Devant lui, dans son dos, et sans mur.
    expect([gear('st-mollet-tendu').wall, gear('wallsit').wall, gear('bp').wall]).toEqual([
      [0, 0, 1],
      [0, 0, -1],
      null,
    ]);
    const { solid, mesh } = gear('mob-genou-mur');
    expect([solid, mesh.index.length > 0]).toEqual([0, true]);
  });

  it('les os gardent leur longueur, à tout instant', () => {
    const lengths: [number, number, number][] = [
      [7, 9, S.upperArm],
      [11, 13, S.thigh],
      [13, 14, S.shank],
    ];
    expect(
      faults((id, move) => {
        for (const { sides } of moments(move))
          for (const { bones, hand } of sides) {
            for (const [a, b, long] of lengths)
              if (Math.abs(gap(bones[a]![3], bones[b]![3]) - long) > 0.01) return `${id} os ${a}`;
            if (Math.abs(gap(bones[9]![3], hand[3]) - S.forearm) > 0.01) return `${id} avant-bras`;
          }
        return undefined;
      }),
    ).toEqual([]);
  });

  it('mains et pieds touchent vraiment leur appui', () => {
    expect(
      faults((id, move) => {
        for (const { track, pose, sides, key } of moments(move)) {
          if (!key) continue;
          for (const i of [0, 1] as const) {
            const { bones, hand } = sides[i];
            const arm = pose.arms[i];
            const leg = pose.legs[i];
            const point = arm.v.slice(0, 3) as unknown as Vec;
            const to = track.onChest ? place(bones[2]!, point) : point;
            const got = track.palms ? hand[3] : place(hand, [0, -S.grip, 0]);
            // 1,2 cm : un poignet plié peut rester un peu en deçà.
            if (arm.reach && gap(to, got) > 1.2) return `${id} main ${gap(to, got).toFixed(1)}`;
            const foot = leg.v.slice(0, 3) as unknown as Vec;
            if (leg.reach && gap(foot, bones[14]![3]) > 1) return `${id} pied`;
          }
        }
        return undefined;
      }),
    ).toEqual([]);
  });

  it('rien ne passe sous le sol (2 cm : la peau s’écrase)', () => {
    const lowest = (sides: readonly [Side, Side]) => {
      let low = 9;
      sides.forEach(({ bones, hand }, i) => {
        low = Math.min(low, place(hand, [0, -9, 0])[1] - 2.2);
        for (const { parts } of SKIN[i]!) {
          let y = 0;
          for (const { bone, share, own } of parts) y += place(bones[bone]!, own)[1] * share;
          low = Math.min(low, y);
        }
      });
      return low;
    };
    expect(
      faults((id, move) => {
        for (const { sides } of moments(move)) {
          const low = lowest(sides);
          if (low < -2) return `${id} ${low.toFixed(1)}`;
        }
        return undefined;
      }),
    ).toEqual([]);
  });

  it('ni la tête ni les pieds n’entrent dans le matériel posé au sol (2 cm)', () => {
    /**
     * Profondeur d'un point dans une pièce, au plus près d'une de ses faces. Une plaque ou un
     * coussin compte aussi ce qui en ressort, jusqu'à 12 cm, du côté opposé au reste du corps.
     */
    const depth = ([shape, , , ...v]: Piece): ((p: Vec, rest: Vec) => number) => {
      const [a, b] = [v.slice(0, 3), v.slice(3, 6)] as unknown as [Vec, Vec];
      if (shape === 't') {
        const axis = add(b, a, -1);
        return (p) => {
          const from = add(p, a, -1);
          const at = dot(from, axis) / dot(axis, axis);
          return Math.min(v[6]! - size(add(from, axis, -at)), Math.min(at, 1 - at) * size(axis));
        };
      }
      const lean = (v[7] ?? 0) * RAD;
      const [x, y] = frame(a, [0, -Math.cos(lean), -Math.sin(lean)], [0, 0, 1]);
      const axes = [x, y, cross(x, y)];
      const thin = b.findIndex((half) => half < 4);
      return (p, rest) => {
        const out = thin < 0 ? 1 : Math.sign(dot(add(rest, a, -1), axes[thin]!)) || 1;
        return Math.min(
          ...axes.map((n, i) => {
            const at = dot(add(p, a, -1), n);
            return i === thin
              ? Math.min(b[i]! - out * at, b[i]! + 12 + out * at)
              : b[i]! - Math.abs(at);
          }),
        );
      };
    };
    const [NECK, HEAD, FOOT, TOES] = [3, 4, 14, 15];
    const skin = SKIN.map((points) =>
      points.filter(({ parts }) => [NECK, HEAD, FOOT, TOES].includes(parts[0]!.bone)),
    );
    expect(
      faults((id, move) => {
        const solid = (move.g ?? [])
          .map((i) => pieces[i]!)
          .filter(([shape, , on]) => 'tbw'.includes(shape) && !on)
          .map(depth);
        if (!solid.length) return undefined;
        let worst = 0;
        for (const { sides } of moments(move))
          skin.forEach((points, i) => {
            const { bones } = sides[i]!;
            for (const { parts } of points) {
              const p = parts.reduce<Vec>(
                (sum, { bone, share, own }) => add(sum, place(bones[bone]!, own), share),
                [0, 0, 0],
              );
              // Le reste du corps : le thorax pour la tête, le genou pour le pied.
              const rest = bones[parts[0]!.bone < FOOT ? 2 : 13]![3];
              for (const f of solid) worst = Math.max(worst, f(p, rest));
            }
          });
        return worst > 2 ? `${id} ${worst.toFixed(1)}` : undefined;
      }),
    ).toEqual([]);
  });

  it('aucun membre ne traverse le corps : son axe reste hors de la peau', () => {
    const [TRUNK, LEG, ARM] = [
      [0, 1, 2, 3, 4],
      [11, 13, 14],
      [7, 9],
    ];
    /** Case de la peau autour d'un os : tranche de 4 cm, douzième de tour. */
    const slot = (bone: number, [x, y, z]: Vec) => {
      const turn = Math.atan2(z, bone < 5 ? Math.abs(x) : x) / (2 * Math.PI);
      return `${bone} ${Math.floor(y / 4)} ${Math.floor((turn + 1) * 12) % 12}`;
    };
    /** Distance de l'os à la peau, case par case. */
    const radius = ALL_SKIN.map((points) => {
      const far = new Map<string, number>();
      for (const { parts } of points) {
        const { bone, own } = parts.reduce((a, b) => (b.share > a.share ? b : a));
        const at = slot(bone, own);
        far.set(at, Math.max(far.get(at) ?? 0, Math.hypot(own[0], own[2])));
      }
      return far;
    });
    const inside = (p: Vec, sides: readonly [Side, Side], bones: readonly number[][]) =>
      bones.some((list, side) =>
        list.some((bone) => {
          const [x, y, z, o] = sides[side]!.bones[bone]!;
          const d = add(p, o, -1);
          const own: Vec = [dot(x, d), dot(y, d), dot(z, d)];
          return Math.hypot(own[0], own[2]) < (radius[side]!.get(slot(bone, own)) ?? 0);
        }),
      );
    /** Points sur l'axe d'un membre, et ce qu'ils ne doivent pas traverser : son côté, l'autre. */
    const limbs = ({ bones, hand }: Side): [string, Vec[], number[], number[]][] => {
      const [elbow, hip, knee, ankle] = [9, 11, 13, 14].map((b) => bones[b]![3]) as Vec[];
      const along = (a: Vec, b: Vec, at: number[]) => at.map((k) => add(a, add(b, a, -1), k));
      const legs = [...TRUNK, ...LEG];
      return [
        ['avant-bras', along(elbow!, hand[3], [0.4, 0.7, 1]), legs, [...legs, ...ARM]],
        ['main', [place(hand, [0, -S.grip, 0])], legs, [...legs, ...ARM]],
        ['jambe', along(knee!, ankle!, [0.3, 0.6, 1]), TRUNK, legs],
        ['cuisse', along(hip!, knee!, [0.7, 1]), TRUNK.slice(1), legs.slice(1)],
      ];
    };
    expect(
      faults((id, move) => {
        for (const { sides } of moments(move))
          for (const side of [0, 1] as const)
            for (const [name, points, own, other] of limbs(sides[side]))
              if (points.some((p) => inside(p, sides, side ? [other, own] : [own, other])))
                return `${id} ${name} ${side ? 'droit' : 'gauche'}`;
        return undefined;
      }),
    ).toEqual([]);
  });

  it('genoux : jamais croisés ni rentrés de plus de 3 cm entre la hanche et le pied', () => {
    expect(
      faults((id, move) => {
        for (const { sides } of moments(move)) {
          const [across] = sides[0].bones[0]!;
          for (const [i, { bones }] of sides.entries()) {
            const [hip, knee, ankle] = [11, 13, 14].map((b) => bones[b]![3]) as Vec[];
            const line = add(ankle!, hip!, -1);
            const thigh = add(knee!, hip!, -1);
            const aside = add(thigh, line, -dot(thigh, line) / dot(line, line));
            const inward = dot(aside, across) * (i ? 1 : -1);
            if (inward > 3) return `${id} rentré de ${inward.toFixed(1)}`;
          }
          const [left, right] = sides.map(({ bones }) => bones[13]![3]) as [Vec, Vec];
          if (dot(add(left, right, -1), across) < 0) return `${id} croisés`;
        }
        return undefined;
      }),
    ).toEqual([]);
  });

  it('une boucle se referme sans saut, un aller-retour s’arrête aux deux bouts', () => {
    const spots = (move: Move, at: number) => {
      const track = buildTrack(move);
      const pose = toPose(keyAt(track, at), track);
      const sides = solve(pose, S);
      const { rods } = buildGear((move.g ?? []).map((i) => pieces[i]!));
      return [
        ...sides.flatMap(({ bones, grip }) => [...bones.map((b) => b[3]), grip]),
        // Ce que tient la main : la corde à sauter tourne d'un tour complet.
        ...anchorFrames(sides, rods, pose.turn).map((f) => add(f[3], f[1], 30)),
      ];
    };
    expect(
      faults((id, move) => {
        const track = buildTrack(move);
        const { length } = track.keys;
        const [from, to] = track.loop ? [length - 1e-4, 0] : [length - 1.001, length - 1];
        const a = spots(move, from);
        const b = spots(move, to);
        const jump = Math.max(...a.map((p, i) => gap(p, b[i]!)));
        return jump > 0.5 ? `${id} ${jump.toFixed(1)}` : undefined;
      }),
    ).toEqual([]);
  });
});

describe('mètre ruban : là où se prend chaque tour de corps', () => {
  const turn = 2 * Math.PI;
  /** Écart entre deux directions, de 0 à un demi-tour. */
  const apart = (a: number, b: number) => {
    const d = (((a - b) % turn) + turn) % turn;
    return Math.min(d, turn - d);
  };
  /** Ruban et peau d'un tour, `breath` degrés de souffle, dans le repère du ruban. */
  function wrapped(id: string, breath = 0) {
    const move = moves[id]!;
    const track = buildTrack(move);
    const pose = toPose(keyAt(track, 1), track);
    const sides = solve({ ...pose, chestLean: pose.chestLean + breath }, S);
    const gear = buildGear(move.g!.map((i) => pieces[i]!));
    const [, , anchor, ...v] = pieces[move.g![0]!]!;
    const carrier = anchorFrames(sides, gear.rods)[anchor]!;
    const [c, axis] = [v.slice(0, 3), v.slice(3, 6)] as unknown as [Vec, Vec];
    const tape = frame(place(carrier, c), add(place(carrier, axis), carrier[3], -1), carrier[2]);
    const read = (p: Vec): Vec => {
      const d = add(p, tape[3], -1);
      return [dot(tape[0], d), dot(tape[1], d), dot(tape[2], d)];
    };
    const { shape } = gear.mesh;
    const point = (n: number) =>
      read(place(carrier, [shape[n * 6]!, shape[n * 6 + 1]!, shape[n * 6 + 2]!]));
    /** Rangées de 8 points (gear.ts) : bords du haut et du bas, côté peau. */
    const rows = Array.from({ length: shape.length / 48 }, (_, r) => {
      const [top, low] = [point(r * 8), point(r * 8 + 7)];
      return { at: Math.atan2(top[0], top[2]), far: Math.hypot(top[0], top[2]), top, low };
    });
    /** Rayon du ruban dans la direction `at`, s'il y passe à la hauteur `h` (deux fois au plus). */
    const over = (at: number, h: number) =>
      rows.slice(1).flatMap((b, i) => {
        const a = rows[i]!;
        const step = apart(a.at, b.at);
        const u = apart(a.at, at) / step;
        if (step < 1e-9 || u > 1 || apart(b.at, at) > step) return [];
        const mix = (k: (row: typeof a) => number) => k(a) + (k(b) - k(a)) * u;
        return mix((r) => r.low[1]) <= h && h <= mix((r) => r.top[1]) ? [mix((r) => r.far)] : [];
      });
    const { bones, side } = GIRTHS[id]!;
    const lists = ALL_SKIN.flatMap((points, i) =>
      i === (side ?? i)
        ? [
            points.map(({ parts }) => {
              const share = parts.reduce((n, p) => n + (bones.includes(p.bone) ? p.share : 0), 0);
              if (share < 0.5) return null;
              return read(
                parts.reduce<Vec>(
                  (sum, { bone, share, own }) =>
                    add(sum, place(sides[i]!.bones[bone]!, own), share),
                  [0, 0, 0],
                ),
              );
            }),
          ]
        : [],
    );
    /** Points où la peau croise la hauteur `h`. */
    const cut = (h: number): { at: number; far: number; x: number; z: number }[] =>
      lists.flatMap((points) =>
        Array.from(body.half.index).flatMap((n, t, index) => {
          const [a, b] = [points[n], points[index[t % 3 === 2 ? t - 2 : t + 1]!]];
          if (!a || !b || a[1] < h === b[1] < h) return [];
          const u = (h - a[1]) / (b[1] - a[1]);
          const [x, z] = [a[0] + (b[0] - a[0]) * u, a[2] + (b[2] - a[2]) * u];
          return [{ at: Math.atan2(x, z), far: Math.hypot(x, z), x, z }];
        }),
      );
    /** Tour de la peau à cette hauteur, ruban tendu : le plus loin dans chaque direction. */
    const girth = (h: number) => {
      const points = cut(h);
      const wide = (t: number) =>
        Math.max(...points.map(({ x, z }) => x * Math.sin(t) + z * Math.cos(t)));
      // Périmètre d'un contour convexe : largeurs moyennes, sur un tour (formule de Cauchy).
      return Array.from({ length: 72 }, (_, i) => wide((i * turn) / 72) * (turn / 72)).reduce(
        (a, b) => a + b,
      );
    };
    const tall = v[7]!;
    return { move, rows, over, cut, girth, tall, tape, sides };
  }

  it('n’entre jamais dans la peau, souffle compris, et la serre de tous les côtés', () => {
    const wrong: string[] = [];
    for (const id of Object.keys(GIRTHS))
      for (const breath of [-0.7, 0, 0.7]) {
        const { over, cut, tall } = wrapped(id, breath);
        let deep = 0;
        const held: number[] = [];
        for (let i = -8; i <= 8; i++) {
          const h = (i * tall) / 4;
          for (const { at, far } of cut(h))
            for (const tape of over(at, h)) {
              deep = Math.max(deep, far - tape);
              if (tape - far < 0.6) held.push(at);
            }
        }
        if (deep > 0) wrong.push(`${id} ${breath} : enfoncé de ${deep.toFixed(2)}`);
        for (let t = 0; t < 24; t++)
          if (!held.some((at) => apart(at, (t * turn) / 24) < turn / 4))
            wrong.push(`${id} ${breath} : lâche vers ${t * 15}°`);
      }
    expect(wrong).toEqual([]);
    // 2,4 s de calcul, le double sur une machine chargée.
  }, 30_000);

  it('la peau des bras reste dehors : le ruban passe sous les aisselles', () => {
    for (const id of ['tape-chest', 'tape-waist', 'tape-waist-narrow', 'tape-hips']) {
      const { over, sides, tape } = wrapped(id);
      const inside: string[] = [];
      ALL_SKIN.forEach((points, i) =>
        points.forEach(({ parts }) => {
          if (parts.some((p) => p.share > 0.4 && !(p.bone >= 7 && p.bone <= 9))) return;
          const p = parts.reduce<Vec>(
            (sum, { bone, share, own }) => add(sum, place(sides[i]!.bones[bone]!, own), share),
            [0, 0, 0],
          );
          const d = add(p, tape[3], -1);
          const [x, y, z] = [dot(tape[0], d), dot(tape[1], d), dot(tape[2], d)];
          if (over(Math.atan2(x, z), y).some((far) => Math.hypot(x, z) < far))
            inside.push(`${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`);
        }),
      );
      expect(inside, id).toEqual([]);
    }
  });

  it('à l’endroit que dit la consigne écrite', () => {
    /** Tours de la peau, de `from` à `to` centimètres au-dessus du ruban. */
    const around = (id: string, from: number, to: number) => {
      const { girth } = wrapped(id);
      const all = Array.from({ length: to - from + 1 }, (_, i) => girth(from + i));
      return { own: girth(0), max: Math.max(...all), min: Math.min(...all) };
    };
    // « Au plus large » : épaules, fesses, biceps (plus haut, c'est déjà l'épaule), mollet.
    for (const [id, up] of [
      ...([
        ['shoulders', 5],
        ['hips', 5],
        ['leftBicep', 3],
        ['rightBicep', 3],
      ] as const),
      ...([
        ['leftCalf', 5],
        ['rightCalf', 5],
      ] as const),
    ]) {
      const { own, max } = around(`tape-${id}`, -5, up);
      expect(own / max, id).toBeGreaterThan(0.98);
    }
    // « Au plus étroit, entre les côtes et le nombril ».
    const narrow = around('tape-waist-narrow', -8, 12);
    expect(narrow.own / narrow.min).toBeLessThan(1.02);
    const height = (id: string) => wrapped(id).tape[3][1];
    expect(height('tape-waist-narrow')).toBeGreaterThan(height('tape-waist') + 2);
    // Nombril : aux trois cinquièmes de la taille.
    const tall = place(wrapped('tape-waist').sides[0].bones[4]!, [0, 23, 0])[1];
    expect(height('tape-waist') / tall).toBeGreaterThan(0.58);
    expect(height('tape-waist') / tall).toBeLessThan(0.62);
    // Mamelons : là où la poitrine avance le plus.
    const chest = wrapped('tape-chest');
    const ahead = (h: number) => Math.max(...chest.cut(h).map((p) => p.z));
    expect(ahead(0)).toBeGreaterThan(Math.max(...[-6, -4, -2, 2, 4, 6].map(ahead)) - 0.5);
    // « Juste sous le pli de la fesse » : elle dépasse au-dessus du ruban, plus en dessous.
    for (const id of ['tape-leftThigh', 'tape-rightThigh']) {
      const { cut } = wrapped(id);
      const behind = (h: number) => Math.max(...cut(h).map((p) => -p.z));
      expect(behind(7) - behind(0), id).toBeGreaterThan(1.5);
      expect(Math.abs(behind(-5) - behind(0)), id).toBeLessThan(1);
    }
    // Sous la pomme d'Adam, « un peu incliné vers l'avant ».
    const neck = wrapped('tape-neck');
    const front = place(neck.tape, [0, 0, 7])[1];
    expect(place(neck.tape, [0, 0, -7])[1] - front).toBeGreaterThan(3);
    const [low, chin] = [neck.sides[0].bones[3]![3][1], neck.sides[0].bones[4]![3][1]];
    expect(front).toBeGreaterThan(low);
    expect(front).toBeLessThan(chin);
    // Les autres sont droits : perpendiculaires au corps, ou au membre qui pend.
    for (const id of Object.keys(GIRTHS).filter((id) => id !== 'tape-neck'))
      expect(wrapped(id).tape[1][1], id).toBeGreaterThan(0.95);
  });

  it('tours plausibles pour ce corps d’un mètre quatre-vingts', () => {
    const about: Record<string, [number, number]> = {
      ...{ neck: [38, 50], shoulders: [115, 135], chest: [92, 106], waist: [76, 90] },
      ...{ 'waist-narrow': [74, 88], hips: [88, 102], leftBicep: [32, 42], leftThigh: [44, 58] },
      ...{ leftCalf: [33, 41] },
    };
    for (const [name, [from, to]] of Object.entries(about)) {
      const long = wrapped(`tape-${name}`).girth(0);
      expect(long, name).toBeGreaterThan(from);
      expect(long, name).toBeLessThan(to);
    }
  });

  it('gauche et droite : chacun son côté, l’un reflet de l’autre', () => {
    for (const name of ['Bicep', 'Thigh', 'Calf']) {
      const [left, right] = [wrapped(`tape-left${name}`), wrapped(`tape-right${name}`)];
      expect(left.tape[3][0], name).toBeGreaterThan(8);
      expect(left.tape[3][0] + right.tape[3][0], name).toBeCloseTo(0, 1);
      expect(left.move.v! + right.move.v!, name).toBe(0);
    }
  });

  it('il se déroule du début à la fin, reste le temps d’être regardé, et se ferme face à l’œil', () => {
    for (const id of Object.keys(GIRTHS)) {
      const { move, rows } = wrapped(id);
      const track = buildTrack(move);
      const held = Array.from({ length: 200 }, (_, i) => progress(track, i / 20)).filter(
        (at) => at === 1,
      );
      expect(held.length / 20, id).toBeGreaterThan(5);
      // Un peu plus d'un tour, toujours dans le même sens : on peut n'en dessiner que le début.
      const turns = rows.slice(1).map(({ at }, i) => {
        const d = at - rows[i]!.at;
        return d < -Math.PI ? d + turn : d;
      });
      expect(Math.min(...turns), id).toBeGreaterThanOrEqual(-1e-9);
      expect(turns.reduce((a, b) => a + b) / turn, id).toBeCloseTo(1.1, 1);
      const middle = (rows[0]!.at + rows.at(-1)!.at) / 2;
      expect(apart(middle, move.v! * RAD), id).toBeLessThan(0.3);
    }
  });
});

describe('mouvement : du temps à la pose', () => {
  const track = buildTrack({
    k: [
      { p: [0, 90, 0], a: [0, 0, 0, 0, 90, 0], l: [9, 9, 0, 90, 0, 90, 0] },
      { p: [0, 60, -10], c: [20, 0, 0] },
      { p: [0, 50, -10] },
    ],
    w: [[1], []],
    s: [10, 20],
  });

  it('un champ absent garde sa valeur, le côté droit reflète le gauche', () => {
    expect(track.keys[2]!.slice(6, 9)).toEqual([20, 0, 0]);
    const pose = toPose(track.keys[2]!, track);
    expect(pose.at).toEqual([0, 50, -10]);
    expect(pose.legs[0].v[0]).toBe(9);
    expect(pose.legs[1].v[0]).toBe(-9);
  });

  it('la courbe passe par les poses clés, sans jamais les dépasser', () => {
    for (let at = 0; at <= 2; at += 0.05) {
      const y = keyAt(track, at)[1]!;
      expect(y).toBeLessThanOrEqual(90);
      expect(y).toBeGreaterThanOrEqual(50);
      if (at > 1) expect(keyAt(track, at)[2]).toBeCloseTo(-10, 6);
    }
    expect(keyAt(track, 1)[1]).toBeCloseTo(60, 6);
  });

  it('aller, arrêt, retour plus lent, arrêt, et on recommence', () => {
    expect(progress(track, 0)).toBe(0);
    expect(progress(track, 1)).toBeCloseTo(1);
    expect(progress(track, 2.2)).toBe(2);
    expect(progress(track, 2.35 + 2)).toBeCloseTo(1);
    expect(progress(track, 6.5)).toBe(0);
    expect(progress(track, 6.7 + 1)).toBeCloseTo(1);
    // Troisième durée : le maintien à l'arrivée.
    const held = { ...track, speed: [10, 20, 30] as [number, number, number] };
    expect([2.1, 3.5, 4.9].map((t) => progress(held, t))).toEqual([2, 2, 2]);
    expect(progress(held, 5 + 2)).toBeCloseTo(1);
  });

  it('« comme » un autre mouvement : les mêmes poses, à quelques champs près', () => {
    const base: Move = { k: [{ p: [0, 90, 0] }], w: [[17], [14]], v: 48 };
    expect(unfold({ sq: base, lent: { like: 'sq', s: [30, 10] } }).lent).toMatchObject({
      ...base,
      s: [30, 10],
    });
  });

  it('boucle en miroir : la seconde moitié est le reflet de la première', () => {
    const walk = buildTrack({
      k: [
        { p: [2, 90, 0], a: [10, 5, 0, 0, 0, 0], A: [-10, 5, 0, 0, 0, 0], l: [0, 0, 0, 0, 0, 0] },
        { p: [0, 92, 0], a: [0, 5, 0, 0, 0, 0], A: [0, 5, 0, 0, 0, 0] },
      ],
      w: [[17], []],
      c: 2,
    });
    expect(walk.keys).toHaveLength(4);
    expect(walk.keys[2]![0]).toBe(-2);
    expect(walk.keys[2]!.slice(15, 17)).toEqual([-10, 5]);
    expect(mirror(mirror(walk.keys[0]!)).map((v) => v + 0)).toEqual(walk.keys[0]);
  });
});
