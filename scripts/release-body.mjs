#!/usr/bin/env node
/**
 * scripts/release-body.mjs — texte de la page d'une version sur GitHub.
 *
 * Les nouveautés sont celles que l'app montre après une mise à jour (release-notes.domain.ts) : la
 * page de téléchargement dit ce que change chaque version, sans rien recopier à la main. Le dépôt
 * vitrine reprend ce texte avec les fichiers (apps.yml, tâche « mirror »).
 *
 *   node scripts/release-body.mjs <version> <sortie.md>   (après la compilation de packages/core)
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SOURCE = 'https://github.com/LamaJoker/kinetic-vercel-ready';
const SHOWCASE = 'https://github.com/LamaJoker/Kinetic';

/**
 * Page d'une version : ce qui change, puis comment l'installer. Un paragraphe par ligne : ici,
 * GitHub garde chaque retour à la ligne, une phrase s'y couperait en deux.
 */
export function releaseBody(version, items = []) {
  if (!items.length) throw new Error(`Aucune nouveauté écrite pour la ${version}`);
  return [
    `## Nouveau dans la ${version}`,
    items.map((item) => `- ${item}`).join('\n'),
    `Les versions précédentes, en images : [ROADMAP.md](${SHOWCASE}/blob/main/ROADMAP.md#en-images).`,
    '## Installer',
    `**Android :** télécharge \`kinetic-v${version}.apk\` sur ton téléphone, ouvre-le et autorise l'installation depuis cette source. Avant de mettre à jour, fais une sauvegarde JSON depuis le Profil.`,
    `**iPhone :** installe \`kinetic-v${version}.ipa\` avec SideStore ou AltStore et ton compte Apple (gratuit). Dans AltStore, ajoute une fois la source \`${SOURCE}/releases/latest/download/altstore.json\` : les versions suivantes s'y proposent toutes seules. Mode d'emploi : [docs/iphone.md](${SHOWCASE}/blob/main/docs/iphone.md).`,
    "**Apple Santé (iPhone) :** passe par l'app Raccourcis (raccourcis « Kinetic Santé » et « Kinetic Pesée »), avec un compte Apple gratuit ; même mode d'emploi.",
    '**Essayer sans compte :** au premier lancement, choisis « Voir la démo ».',
    '',
  ].join('\n\n');
}

async function main([version, outPath]) {
  if (!version || !outPath) throw new Error('Usage : release-body.mjs <version> <sortie.md>');
  const core = new URL('../packages/core/dist/domain/release-notes.domain.js', import.meta.url);
  const { RELEASE_NOTES } = await import(core.href);
  const items = RELEASE_NOTES.find((n) => n.version === version)?.items;
  writeFileSync(outPath, releaseBody(version, items));
  console.log(`Page de la ${version} écrite : ${outPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
