/**
 * Premiers jours : l'exemple que montrent Progression, Records et Amis tant qu'il n'y a rien.
 * Des chiffres inventés, mais justes entre eux, dits comme tels, et rien à y toucher.
 */
import { describe, expect, it, vi } from 'vitest';
import { e1rm } from '@kinetic/core';
import { DEFAULT_EXERCISES } from '../../apps/web/src/lib/training/seed';
import { EXAMPLE_E1RMS, progression } from '../../apps/web/src/pages/progression.page';
import { EXAMPLE_RECORDS } from '../../apps/web/src/pages/records.page';
import { pageHtml } from '../helpers/page-html';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const oneLine = (html: string): string => html.replace(/\s+/g, ' ');

describe('exemple de Records', () => {
  it('la charge max estimée et les barres sont celles que Kinetic calculerait', () => {
    const top = Math.max(...EXAMPLE_RECORDS.map((r) => r.e1rm));
    for (const r of EXAMPLE_RECORDS) {
      const [, kg, reps] = r.set.match(/^(\d+) kg × (\d+)$/)!;
      expect(r.e1rm, r.name).toBe(Math.round(e1rm(Number(kg), Number(reps))));
      expect(r.pct, r.name).toBe(Math.round((r.e1rm / top) * 100));
    }
  });

  it('des exercices du catalogue, qui ont leur image', () => {
    const ids = DEFAULT_EXERCISES.map((e) => e.id);
    for (const r of EXAMPLE_RECORDS) expect(ids).toContain(r.id);
  });
});

describe('exemple de Progression', () => {
  it('le chiffre, la hausse et la durée annoncés sont ceux de la courbe', () => {
    const [first, last] = [EXAMPLE_E1RMS[0]!, EXAMPLE_E1RMS.at(-1)!];
    const html = oneLine(pageHtml('progression.html'));
    expect(html).toContain(`>${last}<span class="k-unit">kg</span>`);
    const gain = Math.round((last / first - 1) * 100);
    const weeks = EXAMPLE_E1RMS.length - 1;
    expect(html).toContain(`> +${gain} % en ${weeks} semaines <`);
    const svg = progression().exampleChart();
    expect(svg).toContain(`il y a ${weeks} sem.`);
    expect(svg).toContain('aujourd’hui');
  });
});

describe('exemple clairement marqué', () => {
  it.each(['progression.html', 'records.html', 'friends.html'])('%s', (name) => {
    const html = pageHtml(name);
    const sections = html.match(
      /<section(?:(?!<\/section>)[\s\S])*?example-title[\s\S]*?<\/section>/g,
    );
    expect(sections).toHaveLength(1);
    const section = oneLine(sections![0]!);
    expect(section).toContain('border-dashed');
    expect(section).toMatch(/<h2 id="\w+-example-title" class="k-section">Exemple<\/h2>/);
    expect(section).toMatch(/chiffres sont inventés\./);
    // Une image de la page : rien à toucher, rien à lire à voix haute comme de vraies données.
    expect(section).not.toMatch(/<(?:a|button|input|label|select)\b|@click|x-model/);
    const shown = section.slice(section.indexOf('</p>') + 4).trim();
    expect(shown).toMatch(/^<div class="space-y-[\d.]+" aria-hidden="true">/);
    // Seulement quand la page est vide.
    const guard = html.slice(0, html.indexOf(sections![0]!)).split('<template x-if="').pop()!;
    expect(guard.split('"')[0]).toMatch(/=== 0$|^showExample$/);
  });
});
