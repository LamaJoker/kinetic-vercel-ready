/** Ni ponctuation ni unité seule en début de ligne (lib/typography.ts, page-includes.ts). */
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compactHtml } from '../../apps/web/page-includes';
import { glueSpaces } from '../../apps/web/src/lib/typography';
import { PAGES_DIR, pageHtml } from '../helpers/page-html';

/** Espaces insécables rendues visibles. */
const shown = (text: string) => text.replace(/\u00a0/g, '_');

describe('glueSpaces', () => {
  it.each([
    ['Dose : 2 × 30 s par côté', 'Dose_: 2_×_30_s par côté'],
    ['Supprimer « Push A » ? Oui !', 'Supprimer «_Push_A_»_? Oui_!'],
    ['Haut du corps A · 24 séries', 'Haut du corps_A · 24 séries'],
    ['Charge max · Jambes B', 'Charge max · Jambes_B'],
    ['Biceps · Haltères · En étirement', 'Biceps · Haltères · En_étirement'],
    ['120 → 127,5 kg (+6 %)', '120 → 127,5_kg (+6_%)'],
    ['P 187 · G 293 · L 50 g', 'P_187_· G_293_· L_50_g'],
    ['180 g · 198 kcal · P 41 g', '180_g · 198_kcal_· P_41_g'],
    ['LP 10, Press P', 'LP 10, Press P'],
    ['Post-séance (< 2 h)', 'Post-séance (<_2_h)'],
    ['+2 kg/sem., 12 reps, 5 min', '+2_kg/sem., 12_reps, 5_min'],
    ['Record : 62,5 kg × 12', 'Record_: 62,5_kg ×_12'],
  ])('%s', (text, expected) => {
    expect(shown(glueSpaces(text))).toBe(expected);
  });

  it('laisse les mots se couper : dates, jours, tailles de fichier', () => {
    for (const text of ['25 déc.', '3 semaines', '5 mètres', '4,3 Mo / 10,00 Go', 'Press Bench'])
      expect(glueSpaces(text)).toBe(text);
  });

  it('appliquée deux fois, ne change plus rien', () => {
    const once = glueSpaces('Volume : 3 × 10 à 80 % de 100 kg ?');
    expect(glueSpaces(once)).toBe(once);
  });
});

describe('textes fixes des pages', () => {
  it('le texte seulement : attributs, <pre> et <textarea> intacts', () => {
    const html = compactHtml(
      '<p title="Repos : 5 min" x-show="a > 1 ? b : c">Repos\n  : 5 min</p><pre>a : b</pre>',
    );
    expect(shown(html)).toBe(
      '<p title="Repos : 5 min" x-show="a > 1 ? b : c">Repos_: 5_min</p><pre>a : b</pre>',
    );
  });

  it('toutes les pages : aucune ponctuation ne peut commencer une ligne', () => {
    for (const page of readdirSync(PAGES_DIR).filter((f) => f.endsWith('.html'))) {
      const html = compactHtml(pageHtml(page));
      const tags = html.match(/<[^>"]*(?:"[^"]*"[^>"]*)*>/g) ?? [];
      const text = html.replace(/<[^>"]*(?:"[^"]*"[^>"]*)*>/g, '|');
      expect(text.match(/.{0,20} [:;!?»%].{0,10}/g), page).toBeNull();
      expect(tags.join(''), page).not.toContain('\u00a0');
    }
  });
});
