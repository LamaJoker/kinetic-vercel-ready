import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/camera', () => ({ Camera: {}, CameraResultType: {}, CameraSource: {} }));

import { mensurations, smoothLine } from '../../apps/web/src/pages/mensurations.page.js';

describe('mensurations smoothLine', () => {
  it('draws straight segments under 3 points', () => {
    expect(smoothLine([])).toBe('');
    expect(
      smoothLine([
        [0, 1],
        [4, 2],
      ]),
    ).toBe('M 0.0 1.0 L 4.0 2.0');
  });

  it('uses one cubic per segment and ends on the last point', () => {
    const d = smoothLine([
      [0, 100],
      [50, 80],
      [100, 90],
    ]);
    expect(d.match(/C/g)).toHaveLength(2);
    expect(d.endsWith('100.0 90.0')).toBe(true);
  });
});

describe('mensurations : dates de la courbe dans le fuseau local', () => {
  const ORIGINAL_TZ = process.env['TZ'];
  beforeEach(() => {
    process.env['TZ'] = 'America/Montreal';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T15:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    if (ORIGINAL_TZ === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ORIGINAL_TZ;
  });

  it('America/Montreal : « 7 oct. | 2 déc. » (pas la veille), parcours au doigt au bon jour', () => {
    expect(new Date(Date.parse('2026-10-07')).getDate()).toBe(6); // le piège : minuit UTC = la veille
    const page = mensurations();
    page.entries = [
      { id: 'a', date: '2026-10-07', waist: 84.5 },
      { id: 'b', date: '2026-12-02', waist: 83 },
    ] as never;
    page.activeMetric = 'waist';
    page.period = 9999;
    const svg = page.chartSvg();
    expect(svg).toContain('>7 oct.</text>');
    expect(svg).toContain('>2 déc.</text>');
    expect(page.chartScrub()!.points.map((p) => p.label)).toEqual(['7 oct. 2026', '2 déc. 2026']);
  });

  it('période 90 j : jours locaux, le 3 sept. inclus, le 2 sept. exclu', () => {
    const page = mensurations();
    page.entries = [
      { id: 'a', date: '2026-09-02', waist: 85 },
      { id: 'b', date: '2026-09-03', waist: 84.5 },
      { id: 'c', date: '2026-12-02', waist: 83 },
    ] as never;
    page.period = 90;
    expect(page.filteredEntries.map((e) => e.date)).toEqual(['2026-09-03', '2026-12-02']);
  });
});

describe('mensurations : bornes de saisie', () => {
  it('845 cm de tour de taille refusé avec un message clair ; 84,5 accepté', async () => {
    const page = mensurations();
    page.fWaist = 845;
    expect(page.measureIssue).toBe(
      "Tour de taille — 845 cm, c'est beaucoup : vérifie la virgule (84,5 ?)",
    );
    expect(page.canSave).toBe(false);
    await page.addEntry();
    expect(page.entries).toHaveLength(0);
    page.fWaist = 84.5;
    expect(page.measureIssue).toBe('');
    expect(page.canSave).toBe(true);
    page.fNeck = 10;
    expect(page.measureIssue).toMatch(/^Cou — 10 cm, c'est peu/);
    expect(page.canSave).toBe(false);
  });

  it('le champ fautif est signalé (aria-invalid, aria-describedby) et le message suit son groupe', () => {
    const page = mensurations();
    expect(page.issueGroup).toBe('');
    expect(page.fieldInvalid.waist).toBe('false');
    expect(page.fieldDescribedBy.waist).toBeUndefined();
    page.fWaist = 845;
    expect(page.issueGroup).toBe('trunk');
    expect(page.fieldInvalid.waist).toBe('true');
    expect(page.fieldInvalid.hips).toBe('false');
    expect(page.fieldDescribedBy.waist).toBe('m-issue-trunk');
    expect(page.fieldDescribedBy.neck).toBeUndefined();
    page.fWaist = 84.5;
    page.fLeftCalf = 7;
    expect(page.issueGroup).toBe('legs');
    expect(page.fieldDescribedBy.leftCalf).toBe('m-issue-legs');
  });

  it('gabarit : chaque tour porte aria-invalid / aria-describedby, un message sous chaque groupe', () => {
    const html = readFileSync(
      resolve(__dirname, '../../apps/web/src/pages/mensurations.html'),
      'utf8',
    );
    const keys = [
      'neck',
      'shoulders',
      'chest',
      'leftBicep',
      'rightBicep',
      'waist',
      'hips',
      'leftThigh',
      'rightThigh',
      'leftCalf',
      'rightCalf',
    ];
    for (const k of keys) {
      expect(html, k).toContain(`:aria-invalid="fieldInvalid.${k}"`);
      expect(html, k).toContain(`:aria-describedby="fieldDescribedBy.${k}"`);
    }
    for (const g of ['upper', 'arms', 'trunk', 'legs']) {
      expect(html, g).toMatch(new RegExp(`id="m-issue-${g}"[^>]*x-show="issueGroup === '${g}'"`));
    }
  });
});
