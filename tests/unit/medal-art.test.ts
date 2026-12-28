/**
 * Dessins des succès et des défis (10.17) : les mêmes sur tous les téléphones, à la place des
 * emojis. Un par badge et par mesure de défi, fichiers générés à jour, gardés entiers par x-svg.
 * Leur aspect dans les navigateurs : tests/e2e/medals.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHALLENGE_EMOJI, buildAchievementCatalog } from '@kinetic/core';
import { files } from '../../scripts/generate-medal-art.mjs';
import { challengeMedal } from '../../apps/web/src/components/challenges';
import { asCelebration, challengeCelebration } from '../../apps/web/src/lib/celebration';
import { challengeArt } from '../../apps/web/src/lib/challenges';
import { BADGE_ART } from '../../apps/web/src/lib/medals/badge-art';
import { CHALLENGE_ART } from '../../apps/web/src/lib/medals/challenge-art';
import { drawing } from '../../apps/web/src/lib/medals/drawing';
import {
  rebuildSafeSvg,
  type SourceNode,
  type TargetDocument,
} from '../../apps/web/src/lib/svg-directive';
import { achievements } from '../../apps/web/src/pages/achievements.page';

const WEB = resolve(__dirname, '../../apps/web/src');
const read = (path: string): string => readFileSync(resolve(WEB, path), 'utf8');

/** Page Succès, avec ces badges débloqués. */
function pageWith(unlocked: readonly string[]) {
  const page = achievements();
  page.$store = { achievements: { catalog: [], isUnlocked: (id) => unlocked.includes(id) } };
  return page;
}

// ── De quoi passer un SVG par x-svg sans navigateur ─────────────────────────
type Tag = SourceNode & { childNodes: SourceNode[] };
function parse(svg: string): Tag {
  const root: Tag = { nodeType: 1, localName: '#', textContent: null, childNodes: [] };
  const open = [root];
  for (const [, close, localName, attributes, alone] of svg.matchAll(
    /<(\/?)(\w+)((?: [\w-]+="[^"]*")*)(\/?)>/g,
  )) {
    if (close) {
      open.pop();
      continue;
    }
    const tag: Tag = {
      nodeType: 1,
      localName: localName!,
      textContent: null,
      attributes: [...attributes!.matchAll(/ ([\w-]+)="([^"]*)"/g)].map(([, name, value]) => ({
        name: name!,
        value: value!,
      })),
      childNodes: [],
    };
    open.at(-1)!.childNodes.push(tag);
    if (!alone) open.push(tag);
  }
  return root.childNodes[0] as Tag;
}
/** Écrit l'élément reconstruit ; un élément vide s'y ferme comme un chemin, « <path …/> ». */
const doc = {
  createElementNS: (_ns: string, name: string) => ({
    out: `<${name}`,
    children: '',
    setAttribute(n: string, v: string) {
      this.out += ` ${n}="${v}"`;
    },
    appendChild(child: { toString(): string }) {
      this.children += child.toString();
    },
    toString() {
      return name === 'path' ? `${this.out}/>` : `${this.out}>${this.children}</${name}>`;
    },
  }),
  createTextNode: (text: string) => text,
} as unknown as TargetDocument;

describe('dessins des succès et des défis', () => {
  const catalog = buildAchievementCatalog();
  const metrics = Object.keys(CHALLENGE_EMOJI);

  it('fichiers générés à jour (node scripts/generate-medal-art.mjs)', () => {
    for (const [name, content] of Object.entries(files())) {
      expect(read(`lib/medals/${name}`), name).toBe(content);
    }
  });

  it('chaque badge a son dessin ; les paliers d’un même mouvement le partagent', () => {
    const page = pageWith([]);
    const drawn = new Map(catalog.map((a) => [a.id, page.art(a.id)]));
    expect([...drawn].filter(([, svg]) => !svg)).toEqual([]);
    expect(new Set(drawn.values()).size).toBe(Object.keys(BADGE_ART).length);
    expect(drawn.get('strength:squat:80')).toBe(drawn.get('strength:squat:260'));
    expect(drawn.get('sessions:10')).not.toBe(drawn.get('sessions:100'));
  });

  it('chaque mesure de défi a le sien ; une mesure inconnue reçoit l’haltère', () => {
    expect(Object.keys(CHALLENGE_ART).sort()).toEqual([...metrics].sort());
    expect(new Set(metrics.map((m) => challengeArt(m))).size).toBe(metrics.length);
    expect(challengeArt('plus-tard')).toBe(challengeArt('sessions'));
  });

  it('x-svg garde chaque dessin en entier : aucun élément ni attribut retiré', () => {
    for (const art of [...Object.values(BADGE_ART), ...Object.values(CHALLENGE_ART)]) {
      for (const svg of [drawing(art), drawing(art, true)]) {
        expect(String(rebuildSafeSvg(parse(svg), doc))).toBe(svg);
      }
    }
  });

  it('gagné : relief sous le dessin ; verrouillé : le même dessin, à plat', () => {
    const [won, locked] = [pageWith(['streak:7']), pageWith([])].map((p) => p.art('streak:7'));
    expect(won).toContain('stroke="#000"');
    expect(locked).not.toContain('#000');
    const front = `<path d="${BADGE_ART['streak:7']!.slice(1)}" stroke="currentColor"`;
    expect(won).toContain(front);
    expect(locked).toContain(front);
    expect(drawing(undefined)).toBe('');
  });

  it('« Défi réussi » montre le dessin du défi, violet au mois et ambre à la semaine', () => {
    const art = challengeArt('sessions', false);
    const card = challengeCelebration('12 séances ce mois-ci', art, 50);
    expect(asCelebration(card)?.badge).toBe(art);
    expect(challengeMedal({ period: 'month' })).toBe('volume');
    expect(challengeMedal({ period: 'week' })).toBe('streak');
  });

  it('plus un emoji à l’écran : page Succès, carte de l’accueil, message « Succès débloqué »', () => {
    expect(read('pages/achievements.html')).not.toMatch(/emoji/i);
    const home = read('pages/dashboard.html');
    const card = home.slice(home.indexOf('x-data="challengeCard"'));
    expect(card.slice(0, card.indexOf('</a>'))).not.toMatch(/emoji/i);
    expect(read('stores/achievements.ts')).not.toMatch(/emoji/i);
    expect(JSON.stringify(catalog)).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
