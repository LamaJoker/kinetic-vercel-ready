/** Libellés lus par les lecteurs d'écran : dates et couleurs dites en mots, jamais en codes. */
import { describe, expect, it } from 'vitest';
import { SOCIAL_AVATAR_COLORS } from '@kinetic/core';
import { spokenDay } from '../../apps/web/src/lib/new-day';
import dashboardHtml from '../../apps/web/src/pages/dashboard.html?raw';
import friendsHtml from '../../apps/web/src/pages/friends.html?raw';
import friendsTs from '../../apps/web/src/pages/friends.page.ts?raw';

describe('libellés pour lecteurs d’écran', () => {
  it('date en toutes lettres', () => {
    expect(spokenDay(new Date(2026, 11, 15))).toBe('mardi 15 décembre');
    expect(dashboardHtml).not.toMatch(/aria-label="[^"]*\.iso/);
  });

  it('un nom par couleur d’avatar', () => {
    expect(friendsHtml).toContain(':aria-label="colorLabel(c)"');
    const names = /'([a-zé,]+)'\.split\(','\)/.exec(friendsTs)?.[1]?.split(',') ?? [];
    expect(names).toHaveLength(SOCIAL_AVATAR_COLORS.length);
    expect(new Set(names).size).toBe(names.length);
  });
});
