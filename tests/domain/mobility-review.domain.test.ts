/**
 * Relecture professionnelle du contenu Mobilité (P3) : traçabilité (qui, quand, quoi),
 * empreinte du contenu relu (une relecture devient périmée si le texte change), ligne
 * affichée honnête, et fiche de relecture générée à jour.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  MOBILITY_REVIEWS,
  mobilityContentFingerprint,
  mobilityReviewContent,
  mobilityReviewItems,
  mobilityReviewLine,
  mobilityReviewStatus,
  mobilityReviewSummary,
  staleMobilityReviews,
  validateMobilityReviews,
  type MobilityReview,
} from '../../packages/core/src/domain/mobility-review.domain.js';
import {
  MOBILITY_REVIEW_CSV_HEADER,
  mobilityReviewSheetCsv,
  mobilityReviewSheetMarkdown,
  mobilityReviewSheetRows,
} from '../../packages/core/src/domain/mobility-review-sheet.js';
import {
  MOBILITY_DRILLS,
  MOBILITY_ROUTINES,
  MOBILITY_SAFETY,
  ROM_TESTS,
} from '../../packages/core/src/domain/mobility-library.domain.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHEET_DIR = join(ROOT, 'docs', 'mobilite-relecture');

const drill = MOBILITY_DRILLS[0]!;
const fp = mobilityContentFingerprint(drill);

function review(over: Partial<MobilityReview> = {}): MobilityReview {
  return {
    kind: 'mouvement',
    id: drill.id,
    fingerprint: fp,
    reviewer: { name: 'Camille Martin', profession: 'kinesitherapeute' },
    date: '2026-12-01',
    verdict: 'valide',
    ...over,
  };
}

describe('Relectures enregistrées', () => {
  it('cohérentes (aucun élément inconnu, date, personne, commentaire)', () => {
    expect(validateMobilityReviews()).toEqual([]);
  });

  it('aucune relecture inventée : chaque entrée cite une personne et une date réelles', () => {
    // Garde-fou : la liste est remplie uniquement depuis une fiche relue et signée.
    for (const r of MOBILITY_REVIEWS) {
      expect(r.reviewer.name).not.toMatch(/test|exemple|xxx/i);
    }
  });

  it('les relectures périmées sont signalées, jamais affichées comme validées', () => {
    for (const r of staleMobilityReviews()) {
      expect(mobilityReviewLine(r.kind, r.id)).not.toContain(r.reviewer.name);
    }
  });
});

describe('Empreinte du contenu relu', () => {
  it('stable : même contenu, ordre des clés indifférent', () => {
    expect(mobilityContentFingerprint({ a: 1, b: [1, 'x'] })).toBe(
      mobilityContentFingerprint({ b: [1, 'x'], a: 1 }),
    );
    expect(fp).toMatch(/^[0-9a-f]{8}$/);
    expect(mobilityContentFingerprint(drill)).toBe(fp);
  });

  it('change dès qu’une consigne, une dose ou une précaution change', () => {
    const variants = [
      { ...drill, cues: [...drill.cues.slice(0, -1), `${drill.cues.at(-1)} !`] },
      { ...drill, dose: { ...drill.dose, sets: drill.dose.sets + 1 } },
      { ...drill, caution: 'Nouvelle précaution.' },
      { ...drill, level: drill.level === 'avance' ? 'debutant' : 'avance' },
    ];
    for (const v of variants) expect(mobilityContentFingerprint(v)).not.toBe(fp);
  });

  it('chaque élément à relire existe et a une empreinte distincte', () => {
    const items = mobilityReviewItems();
    expect(items).toHaveLength(
      2 + MOBILITY_DRILLS.length + MOBILITY_ROUTINES.length + ROM_TESTS.length,
    );
    const keys = items.map((i) => `${i.kind}:${i.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    const prints = items.map((i) =>
      mobilityContentFingerprint(mobilityReviewContent(i.kind, i.id)),
    );
    expect(new Set(prints).size).toBe(prints.length);
    expect(mobilityReviewContent('general', 'securite')).toBe(MOBILITY_SAFETY);
    expect(mobilityReviewContent('mouvement', 'inconnu')).toBeNull();
  });
});

describe('Statut et ligne affichée', () => {
  it('sans relecture : « Pas encore relu par un professionnel de santé. »', () => {
    expect(mobilityReviewStatus('mouvement', drill.id, [])).toEqual({ status: 'non-relu' });
    expect(mobilityReviewLine('mouvement', drill.id, [])).toBe(
      'Pas encore relu par un professionnel de santé.',
    );
  });

  it('validé et à jour : cite la personne, sa profession et la date', () => {
    expect(mobilityReviewStatus('mouvement', drill.id, [review()]).status).toBe('valide');
    expect(mobilityReviewLine('mouvement', drill.id, [review()])).toBe(
      'Relu par Camille Martin, kinésithérapeute, le 1er déc. 2026.',
    );
  });

  it('contenu modifié depuis : périmé, le nom n’est plus affiché', () => {
    const old = review({ fingerprint: '00000000' });
    expect(mobilityReviewStatus('mouvement', drill.id, [old]).status).toBe('perime');
    const line = mobilityReviewLine('mouvement', drill.id, [old]);
    expect(line).toBe('Modifié depuis sa relecture : en attente d’une nouvelle relecture.');
    expect(line).not.toContain('Camille');
    expect(staleMobilityReviews([old])).toEqual([old]);
  });

  it('« à corriger » ou « à retirer » : jamais présenté comme relu', () => {
    for (const verdict of ['a-corriger', 'a-retirer'] as const) {
      const r = review({ verdict, comment: 'Dose trop longue.' });
      expect(mobilityReviewStatus('mouvement', drill.id, [r]).status).toBe(verdict);
      expect(mobilityReviewLine('mouvement', drill.id, [r])).toBe(
        'Pas encore relu par un professionnel de santé.',
      );
    }
  });

  it('la relecture la plus récente l’emporte', () => {
    const first = review({ date: '2026-11-01', verdict: 'a-corriger', comment: 'Revoir.' });
    const later = review({ date: '2026-12-01' });
    expect(mobilityReviewStatus('mouvement', drill.id, [later, first]).status).toBe('valide');
    expect(mobilityReviewStatus('mouvement', drill.id, [first, later]).status).toBe('valide');
  });

  it('bilan : tout est « non relu » tant que la liste est vide', () => {
    const s = mobilityReviewSummary([]);
    expect(s['non-relu']).toBe(s.total);
    expect(mobilityReviewSummary([review()]).valide).toBe(1);
  });
});

describe('Contrôle des relectures', () => {
  const today = '2026-12-21';
  it('accepte une relecture complète', () => {
    expect(
      validateMobilityReviews(
        [
          review({
            reviewer: {
              name: 'Camille Martin',
              profession: 'kinesitherapeute',
              rpps: '10101010101',
            },
          }),
        ],
        today,
      ),
    ).toEqual([]);
  });

  it('refuse élément inconnu, empreinte, dates, personne, RPPS, commentaire, doublon', () => {
    const errors = validateMobilityReviews(
      [
        review({ id: 'mob-inexistant' }),
        review({ fingerprint: 'abc' }),
        review({ date: '2026-13-01' }),
        review({ date: '2027-01-01' }),
        review({ reviewer: { name: ' ', profession: 'kinesitherapeute' } }),
        review({
          reviewer: { name: 'Camille Martin', profession: 'kinesitherapeute', rpps: '123' },
        }),
        review({ verdict: 'a-corriger' }),
        review(),
        review(),
      ],
      today,
    );
    for (const part of [
      'élément inconnu',
      'empreinte invalide',
      'date invalide',
      'date dans le futur',
      'nom de la personne manquant',
      'n° RPPS invalide',
      'commentaire requis',
      'en double',
    ]) {
      expect(
        errors.some((e) => e.includes(part)),
        part,
      ).toBe(true);
    }
  });
});

describe('Fiche de relecture', () => {
  const rows = mobilityReviewSheetRows();

  it('une ligne par élément, empreinte identique à celle du contrôle', () => {
    expect(rows).toHaveLength(mobilityReviewItems().length);
    for (const r of rows) {
      expect(r.fingerprint).toBe(mobilityContentFingerprint(mobilityReviewContent(r.kind, r.id)));
    }
  });

  it('reprend tout ce qu’un professionnel doit vérifier pour chaque mouvement', () => {
    const md = mobilityReviewSheetMarkdown(rows);
    for (const d of MOBILITY_DRILLS) {
      for (const text of [...d.cues, ...d.mistakes, ...(d.stop ?? [])]) expect(md).toContain(text);
      if (d.caution) expect(md).toContain(d.caution);
    }
    for (const c of MOBILITY_SAFETY.contraindications) expect(md).toContain(c);
    for (const t of ROM_TESTS) for (const p of t.protocol) expect(md).toContain(p);
  });

  it('CSV lisible par Excel en français : BOM, « ; », cellules multilignes entre guillemets', () => {
    const csv = mobilityReviewSheetCsv(rows);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.split('\r\n')[0]).toBe(`\uFEFF${MOBILITY_REVIEW_CSV_HEADER.join(';')}`);
    const firstRow = csv.split('\r\n')[1]!;
    expect(firstRow.startsWith('1;Général;securite;Règles de sécurité;"')).toBe(true);
    // Tous les éléments sont présents (empreintes).
    for (const r of rows) expect(csv).toContain(`;${r.fingerprint};`);
  });

  it('fichiers de docs/mobilite-relecture à jour (pnpm mobility:review-sheet)', () => {
    expect(readFileSync(join(SHEET_DIR, 'fiche-relecture.md'), 'utf8')).toBe(
      mobilityReviewSheetMarkdown(rows),
    );
    expect(readFileSync(join(SHEET_DIR, 'fiche-relecture.csv'), 'utf8')).toBe(
      mobilityReviewSheetCsv(rows),
    );
  });
});
