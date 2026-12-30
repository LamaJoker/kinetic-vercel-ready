/**
 * Emojis dessinés par l'app (10.20) : fichier généré à jour, dessins gardés entiers par x-emoji,
 * un pour chaque emoji que l'app montre d'elle-même et aucun en trop. Leur affichage :
 * tests/unit/emoji-directive.test.ts ; leur aspect dans les navigateurs : tests/e2e/emoji-art.spec.ts.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REWARDS, SOCIAL_AVATAR_EMOJIS, hourProfile } from '@kinetic/core';
import { file } from '../../scripts/generate-emoji-art.mjs';
import { emojiDrawing } from '../../apps/web/src/lib/emoji/drawing';
import { EMOJI_ART } from '../../apps/web/src/lib/emoji/emoji-art';
import { REACTIONS } from '../../apps/web/src/lib/friends/reactions';
import { rebuilt } from '../helpers/rebuilt-svg';

const ROOT = resolve(__dirname, '../..');
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8');
const EMOJI = /\p{Extended_Pictographic}\uFE0F?/gu;
/** Emojis d'un morceau de source : `emoji: '🐘'`, liste entre crochets… */
const inside = (source: string, part: RegExp) =>
  [...source.matchAll(part)].flatMap((m) => m[0].match(EMOJI) ?? []);
const plain = (emoji: string) => emoji.replaceAll('\uFE0F', '');
const PAGES = [
  'apps/web/index.html',
  ...readdirSync(resolve(ROOT, 'apps/web/src'), { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.html'))
    .map((path) => `apps/web/src/${path}`),
];

/** Tout ce que x-emoji peut recevoir sans que la personne l'ait tapé. */
const SHOWN: Record<string, readonly string[]> = {
  'avatars des amis': SOCIAL_AVATAR_EMOJIS,
  réactions: REACTIONS,
  'récompenses de niveau': REWARDS.map((r) => r.emoji),
  'heure habituelle (Bilan)': Array.from({ length: 24 }, (_, hour) => hourProfile(hour).emoji),
  // ✨ : première page du Bilan, sans disque, donc jamais montré.
  'disques du Bilan': inside(
    read('packages/core/src/domain/recap-story.domain.ts'),
    /emoji:.*'(?!✨)[^']+',/g,
  ),
  'comparaisons de tonnage': inside(
    read('packages/core/src/domain/recap.domain.ts'),
    /\{ kg: .*\}/g,
  ),
  'podium et événements des amis': [
    ...inside(read('apps/web/src/pages/friends.page.ts'), /'(🥇|🥈|🥉)'|badge: '[^']+'/g),
    ...inside(read('apps/web/src/lib/friends/feed.ts'), /badge: '[^']+'/g),
  ],
  'tâches de Vitalité': [
    ...inside(read('apps/web/src/stores/vitalite.ts'), /emojiSuggestions: \[[^\]]*\]/g),
    ...inside(read('packages/core/src/domain/task.domain.ts'), /icon: .*/g),
  ],
  'écrits dans les pages': PAGES.flatMap((path) => inside(read(path), /x-emoji="'[^']+'"/g)),
};

describe('emojis dessinés', () => {
  it('fichier généré à jour (node scripts/generate-emoji-art.mjs)', () => {
    expect(read('apps/web/src/lib/emoji/emoji-art.ts')).toBe(file());
  });

  it.each(Object.entries(SHOWN))('%s : chacun a son dessin', (_, emojis) => {
    expect(emojis.length).toBeGreaterThan(0);
    for (const emoji of emojis) expect(emojiDrawing(emoji), emoji).toMatch(/^<svg /);
  });

  it('aucun dessin en trop', () => {
    const used = new Set(Object.values(SHOWN).flat().map(plain));
    expect(Object.keys(EMOJI_ART).sort()).toEqual([...used].sort());
  });

  it('gardés entiers par le filtre de sécurité, tous différents, à la taille du texte', () => {
    const drawn = Object.keys(EMOJI_ART).map((emoji) => emojiDrawing(emoji));
    for (const [i, svg] of drawn.entries()) {
      const emoji = Object.keys(EMOJI_ART)[i];
      expect(svg, emoji).toMatch(/^<svg viewBox="0 0 48 48" width="1\.25em" height="1\.25em"/);
      expect(svg, emoji).not.toMatch(/undefined|NaN/);
      expect(rebuilt(svg), emoji).toBe(svg);
    }
    expect(new Set(drawn).size).toBe(drawn.length);
  });

  it('avec ou sans le signe « en couleur » (U+FE0F) : le même dessin ; sinon, rien', () => {
    expect(emojiDrawing('☀️')).toBe(emojiDrawing('☀'));
    expect(emojiDrawing('🏋️')).toBe(emojiDrawing('🏋'));
    for (const other of ['🥑', 'Léa', '', 'constructor', '__proto__'])
      expect(emojiDrawing(other), other).toBe('');
  });

  it('plus un emoji de l’app écrit en texte dans les pages', () => {
    for (const path of PAGES) {
      const html = read(path).replace(/<!--[\s\S]*?-->/g, '');
      expect(html.match(/x-text="[^"]*(emoji|spec\.icon|t\.icon|\.rank)[^"]*"/gi), path).toBeNull();
      expect(html.replace(/x-emoji="[^"]*"/g, '').match(EMOJI), path).toBeNull();
    }
  });
});
