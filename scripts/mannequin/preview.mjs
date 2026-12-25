#!/usr/bin/env node
/**
 * Planche des mouvements du mannequin 3D, pour les juger à l'œil : départ, milieu, arrivée.
 *
 *   node scripts/mannequin/preview.mjs planche.png sq,bp,dl        ces exercices, vue conseillée
 *   node scripts/mannequin/preview.mjs planche.png legs.mjs 0,90   un fichier, de face et de profil
 *   node scripts/mannequin/preview.mjs planche.png st-couch        un geste de mobilité
 *
 * Dessinée par le code de l'app (stage.ts) dans le Chromium de Playwright, à partir des réglages de
 * scripts/mannequin/moves/ : inutile de régénérer moves.json entre deux essais. Node 22.18 ou plus.
 */
/* global window, document */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { buildSync } from 'esbuild'; // installé avec Vite
import { unfold } from '../../apps/web/src/lib/mannequin/move.ts';
import { SHOWN, movesFile } from '../generate-mannequin.mjs';

const ROOT = new URL('../../', import.meta.url);
const APP = new URL('apps/web/src/lib/mannequin/', ROOT);
const [out = 'planche.png', names = 'sq', views = ''] = process.argv.slice(2);
const { pieces, moves } = JSON.parse(movesFile());
const ids = names.endsWith('.mjs')
  ? Object.values(await import(new URL(`moves/${names}`, import.meta.url)))
      .flatMap(Object.keys)
      .filter((id) => moves[id])
  : names.split(',');
const unknown = ids.filter((id) => !moves[id]);
if (unknown.length) throw new Error(`mouvements inconnus : ${unknown.join(', ')}`);

/** Module de l'app, lisible par une page sans serveur. */
const bundle = (file, globalName) =>
  buildSync({
    entryPoints: [fileURLToPath(new URL(file, APP))],
    ...{ bundle: true, write: false, format: 'iife', globalName },
  }).outputFiles[0].text;

const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e.message));
await page.setContent('<body style="margin:0"><canvas></canvas>');
for (const content of [bundle('stage.ts', 'S'), bundle('body.ts', 'B')])
  await page.addScriptTag({ content });
await page.evaluate(
  ({ body, moves, pieces, titles, yaws }) => {
    const { S, B } = window;
    const stage = new S.Stage(B.readBody(new Uint8Array(body).buffer));
    const [px, label, times] = [240, 18, [0, 0.5, 1]];
    const sheet = document.querySelector('canvas');
    const wide = px * times.length * yaws.length;
    const columns = Math.max(1, Math.floor(1920 / wide));
    sheet.width = wide * Math.min(columns, titles.length);
    sheet.height = (px + label) * Math.ceil(titles.length / columns);
    const pen = sheet.getContext('2d');
    pen.fillStyle = '#151927';
    pen.fillRect(0, 0, sheet.width, sheet.height);
    pen.fillStyle = '#c5cbe0';
    const palette = {
      colors: [
        [0.37, 0.41, 0.56],
        [0.26, 0.29, 0.4],
        [0.07, 0.08, 0.14],
        [0.04, 0.05, 0.1],
      ],
      tones: [
        [0.68, 0.3, 0.35],
        [1, 0.2, 0.13],
      ],
      shadow: 0.55,
    };
    titles.forEach(([id, title], i) => {
      const [x, y] = [(i % columns) * wide, Math.floor(i / columns) * (px + label)];
      pen.fillText(`${id} · ${title}`, x + 6, y + 12);
      const scene = stage.scene(moves[id], pieces);
      const { keys, loop, speed } = scene.track;
      const last = ((keys.length - (loop ? 0.01 : 1)) * speed[0]) / 10;
      yaws.forEach((yaw, j) =>
        times.forEach((u, k) => {
          stage.draw(scene, u * last, yaw ?? scene.yaw, scene.pitch, px, palette);
          const at = x + (j * times.length + k) * px;
          pen.drawImage(stage.canvas, 0, 0, px, px, at, y + label, px, px);
        }),
      );
      stage.free(scene);
    });
  },
  {
    body: [...readFileSync(new URL('body.bin', APP))],
    ...{ pieces, moves: unfold(moves) },
    titles: ids.map((id) => [id, SHOWN.find((e) => e.id === id).name]),
    yaws: views ? views.split(',').map(Number) : [null],
  },
);
await page.locator('canvas').screenshot({ path: out });
await browser.close();
console.log(`${out} : ${ids.length} mouvement(s)`);
