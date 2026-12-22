#!/usr/bin/env node
/**
 * scripts/altstore-source.mjs — source AltStore (gratuite) de la version publiée.
 *
 * Avec cette source ajoutée une fois dans AltStore, chaque nouvelle version y apparaît
 * comme une mise à jour. Le fichier est joint à la release avec l'IPA : l'adresse
 * …/releases/latest/download/altstore.json décrit donc toujours une version téléchargeable.
 *
 * AltStore refuse une app dont les autorisations annoncées ne correspondent pas à celles
 * de l'IPA : tout est lu dans l'Info.plist de l'app compilée, rien n'est recopié à la main.
 *
 *   node scripts/altstore-source.mjs <Info.json> <fichier.ipa> <sortie.json>
 *   (Info.json : plutil -convert json -o Info.json App.app/Info.plist)
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = 'LamaJoker/kinetic-vercel-ready';
const ICON = `https://raw.githubusercontent.com/${REPO}/main/apps/web/public/icons/icon-512.png`;

/** Source AltStore (format « Classic ») d'une version, d'après son Info.plist. */
export function altstoreSource({ info, ipaName, size, date, notes = [] }) {
  const version = info.CFBundleShortVersionString;
  for (const key of ['CFBundleShortVersionString', 'CFBundleVersion', 'CFBundleIdentifier'])
    if (!info[key]) throw new Error(`Info.plist sans ${key}`);
  if (ipaName !== `kinetic-v${version}.ipa`)
    throw new Error(`${ipaName} ne correspond pas à la version ${version}`);
  if (!(size > 0)) throw new Error('IPA vide');
  const privacy = Object.fromEntries(
    Object.entries(info).filter(([key]) => key.endsWith('UsageDescription')),
  );
  return {
    name: 'Kinetic',
    subtitle: 'Carnet de musculation hors-ligne',
    iconURL: ICON,
    website: `https://github.com/${REPO}`,
    tintColor: '#FF7A66',
    apps: [
      {
        name: 'Kinetic',
        bundleIdentifier: info.CFBundleIdentifier,
        developerName: 'LamaJoker',
        subtitle: 'Carnet de musculation hors-ligne',
        localizedDescription:
          'Séance du jour, suivi des charges et des records, nutrition, poids et mensurations, récupération. Sans compte ni publicité, tes données restent sur ton téléphone.',
        iconURL: ICON,
        tintColor: '#FF7A66',
        category: 'lifestyle',
        versions: [
          {
            version,
            buildVersion: String(info.CFBundleVersion),
            date,
            ...(notes.length
              ? { localizedDescription: notes.map((n) => `• ${n}`).join('\n') }
              : {}),
            downloadURL: `https://github.com/${REPO}/releases/download/v${version}/${ipaName}`,
            size,
            ...(info.MinimumOSVersion ? { minOSVersion: String(info.MinimumOSVersion) } : {}),
          },
        ],
        // IPA non signée : aucun entitlement (AltStore signe avec le compte Apple).
        appPermissions: { entitlements: [], privacy },
      },
    ],
    news: [],
  };
}

async function main([infoPath, ipaPath, outPath]) {
  if (!infoPath || !ipaPath || !outPath)
    throw new Error('Usage : altstore-source.mjs <Info.json> <fichier.ipa> <sortie.json>');
  const info = JSON.parse(readFileSync(infoPath, 'utf8'));
  const core = new URL('../packages/core/dist/domain/release-notes.domain.js', import.meta.url);
  const all = existsSync(core) ? (await import(core.href)).RELEASE_NOTES : [];
  const notes = all.find((n) => n.version === info.CFBundleShortVersionString)?.items ?? [];
  const source = altstoreSource({
    info,
    ipaName: basename(ipaPath),
    size: statSync(ipaPath).size,
    date: new Date().toISOString(),
    notes,
  });
  writeFileSync(outPath, `${JSON.stringify(source, null, 2)}\n`);
  console.log(`Source AltStore ${source.apps[0].versions[0].version} écrite : ${outPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
