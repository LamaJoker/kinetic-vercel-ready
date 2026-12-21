/**
 * Fiche de relecture du contenu Mobilité, pour un professionnel de santé.
 *
 * Générée depuis le contenu réel de l'application (jamais recopiée à la main) par
 * `pnpm mobility:review-sheet`, vers docs/mobilite-relecture/ :
 *   - fiche-relecture.csv : à ouvrir dans Excel, Numbers ou Google Sheets, une ligne par
 *     élément, colonnes Verdict / Commentaire / Relu par / Profession / Date à remplir ;
 *   - fiche-relecture.md : la même chose, lisible sur GitHub ou à imprimer.
 * Chaque ligne porte l'EMPREINTE du contenu relu : elle est recopiée telle quelle dans
 * MOBILITY_REVIEWS (mobility-review.domain) quand la relecture est enregistrée.
 *
 * Pur — aucune dépendance, aucun I/O (l'écriture des fichiers est faite par le script).
 * Jamais importé par l'application web.
 */

import type { MobilityDrill, MobilityRoutine, RomTest } from './mobility.domain.js';
import { formatMobilityDose, stepDose } from './mobility.domain.js';
import {
  MOBILITY_AFTER_SESSION_HINT,
  MOBILITY_APPROACH_HINT,
  MOBILITY_CATEGORY_LABELS,
  MOBILITY_DRILLS,
  MOBILITY_EQUIPMENT_LABELS,
  MOBILITY_EVIDENCE_LABELS,
  MOBILITY_GOALS,
  MOBILITY_JOINT_LABELS,
  MOBILITY_KEY_MESSAGES,
  MOBILITY_LEVEL_LABELS,
  MOBILITY_PATTERN_LABELS,
  MOBILITY_REGION_LABELS,
  MOBILITY_ROUTINES,
  MOBILITY_SAFETY,
  MOBILITY_SOURCES,
} from './mobility-library.domain.js';
import {
  mobilityContentFingerprint,
  mobilityReviewContent,
  mobilityReviewItems,
  type MobilityReviewKind,
} from './mobility-review.domain.js';

/** Une rubrique de la fiche : un intitulé et ses lignes. */
export interface MobilityReviewSection {
  label: string;
  lines: string[];
}

export interface MobilityReviewSheetRow {
  n: number;
  kind: MobilityReviewKind;
  id: string;
  name: string;
  fingerprint: string;
  sections: MobilityReviewSection[];
}

const KIND_LABELS: Record<MobilityReviewKind, string> = {
  general: 'Général',
  mouvement: 'Mouvement',
  routine: 'Routine',
  test: 'Test d’amplitude',
};

/** Libellé d'un objectif. Fonction, pas constante calculée : aucun appel au chargement,
 * sinon le module (jamais utilisé par l'app) resterait dans le JS de démarrage. */
function goalLabel(goal: string): string {
  return MOBILITY_GOALS.find((g) => g.goal === goal)?.label ?? goal;
}

function sourceLines(keys: readonly string[]): string[] {
  return keys.map((k) => {
    const s = MOBILITY_SOURCES.find((x) => x.key === k);
    if (!s) return k;
    return `${s.citation} (${s.year})${s.verified ? '' : ' — non vérifiée'}`;
  });
}

function drillName(id: string): string {
  return MOBILITY_DRILLS.find((d) => d.id === id)?.name ?? id;
}

function drillSections(d: MobilityDrill): MobilityReviewSection[] {
  const dose = [formatMobilityDose(d.dose)];
  if (d.dose.restSec) dose.push(`Repos entre séries : ${d.dose.restSec} s`);
  if (d.dose.tempo) dose.push(`Tempo : ${d.dose.tempo}`);
  return [
    {
      label: 'Choix du mouvement',
      lines: [
        `Catégorie : ${MOBILITY_CATEGORY_LABELS[d.category]}${d.alias ? ` (« ${d.alias} »)` : ''}`,
        `Niveau : ${MOBILITY_LEVEL_LABELS[d.level]}`,
        `Articulations : ${d.joints.map((j) => MOBILITY_JOINT_LABELS[j]).join(', ')}`,
        `Muscles : ${d.regions.map((r) => MOBILITY_REGION_LABELS[r]).join(', ')}`,
        `Prépare : ${d.prepares.map((p) => MOBILITY_PATTERN_LABELS[p]).join(', ') || '—'}`,
        `Matériel : ${d.equipment.map((e) => MOBILITY_EQUIPMENT_LABELS[e]).join(', ')}`,
      ],
    },
    { label: 'Exécution et consignes', lines: d.cues },
    { label: 'Erreurs fréquentes', lines: d.mistakes },
    { label: 'Dose', lines: dose },
    {
      label: 'Précautions et arrêt',
      lines: [
        ...(d.caution ? [`Précaution : ${d.caution}`] : []),
        ...(d.stop ?? []).map((s) => `Arrêter si : ${s}`),
        ...(!d.caution && !d.stop?.length ? ['Règles générales de sécurité uniquement'] : []),
      ],
    },
    {
      label: 'Preuve',
      lines: [
        `Niveau ${d.evidence} (méthode, pas le geste) : ${MOBILITY_EVIDENCE_LABELS[d.evidence]}`,
        ...sourceLines(d.sources),
      ],
    },
  ];
}

function routineSections(r: MobilityRoutine): MobilityReviewSection[] {
  const steps = r.steps.map((s, i) => {
    const d = MOBILITY_DRILLS.find((x) => x.id === s.drillId);
    if (!d) return `${i + 1}. ${s.drillId}`;
    const full = formatMobilityDose(stepDose(d, s, 'complete'));
    const short = s.optional ? 'sautée' : formatMobilityDose(stepDose(d, s, 'courte'));
    const extra = [
      s.altDrillId ? `variante : ${drillName(s.altDrillId)}` : '',
      s.note ? s.note : '',
    ].filter(Boolean);
    return `${i + 1}. ${d.name} — complète ${full}, courte ${short}${extra.length ? ` (${extra.join(' ; ')})` : ''}`;
  });
  return [
    {
      label: 'Objectif et usage',
      lines: [
        `Objectif : ${goalLabel(r.goal)} · Cible : ${r.target}`,
        r.intro,
        ...(r.frequency ? [`Fréquence : ${r.frequency}`] : []),
        ...(r.weeklySessions
          ? [`Séances par semaine : ${r.weeklySessions[0]} à ${r.weeklySessions[1]}`]
          : []),
        ...(r.afterSessionOnly ? ['Affichée « plutôt après la séance »'] : []),
        ...(r.reminder ? [`Rappel : ${r.reminder}`] : []),
      ],
    },
    { label: 'Enchaînement et doses', lines: steps },
    { label: 'Sources', lines: sourceLines(r.sources) },
  ];
}

function testSections(t: RomTest): MobilityReviewSection[] {
  const m = t.measure;
  const unit =
    m.kind === 'grade'
      ? `Note : ${m.grades.map((g) => `${g.value} = ${g.label}`).join(' ; ')}`
      : `Mesure en ${m.kind === 'cm' ? 'cm' : 'degrés'}, de ${m.min} à ${m.max}`;
  return [
    {
      label: 'Protocole',
      lines: [
        unit,
        ...(t.perSide ? ['Mesuré à gauche et à droite'] : []),
        ...t.protocol.map((p, i) => `${i + 1}. ${p}`),
      ],
    },
    {
      label: 'Interprétation',
      lines: [
        ...t.interpret.map(
          (i) =>
            `${i.label} : ${i.when} (preuve ${i.evidence}${i.verified ? '' : ', repère indicatif'})`,
        ),
        ...(t.asymmetryCm !== undefined
          ? [
              `Écart gauche/droite signalé au-delà de ${t.asymmetryCm}${m.kind === 'deg' ? '°' : ' cm'}`,
            ]
          : []),
        `Refaire le test après ${t.retestDays[0]} à ${t.retestDays[1]} jours`,
        `Routine corrective : ${MOBILITY_ROUTINES.find((r) => r.id === t.correctiveRoutineId)?.name ?? t.correctiveRoutineId}`,
        `Mouvements correctifs : ${t.correctiveDrillIds.map(drillName).join(', ')}`,
      ],
    },
    { label: 'Sources', lines: sourceLines(t.sources) },
  ];
}

function generalSections(id: string): { name: string; sections: MobilityReviewSection[] } {
  if (id === 'securite') {
    return {
      name: 'Règles de sécurité',
      sections: [
        { label: 'Avertissement', lines: [MOBILITY_SAFETY.disclaimer] },
        { label: 'Contre-indications', lines: MOBILITY_SAFETY.contraindications },
        { label: 'Signaux d’arrêt', lines: MOBILITY_SAFETY.stopSignals },
        { label: 'Règles', lines: MOBILITY_SAFETY.rules },
        { label: 'Sources', lines: sourceLines(MOBILITY_SAFETY.sources) },
      ],
    };
  }
  return {
    name: 'Objectifs et messages clés',
    sections: [
      { label: 'Objectifs', lines: MOBILITY_GOALS.map((g) => `${g.label} : ${g.intro}`) },
      { label: 'Messages clés', lines: [...MOBILITY_KEY_MESSAGES] },
      {
        label: MOBILITY_APPROACH_HINT.title,
        lines: [...MOBILITY_APPROACH_HINT.lines],
      },
      { label: MOBILITY_AFTER_SESSION_HINT.title, lines: [MOBILITY_AFTER_SESSION_HINT.text] },
    ],
  };
}

/** Lignes de la fiche, une par élément à relire. */
export function mobilityReviewSheetRows(): MobilityReviewSheetRow[] {
  return mobilityReviewItems().map(({ kind, id }, i) => {
    const content = mobilityReviewContent(kind, id);
    const fingerprint = mobilityContentFingerprint(content);
    const base = { n: i + 1, kind, id, fingerprint };
    if (kind === 'mouvement') {
      const d = content as MobilityDrill;
      return { ...base, name: d.name, sections: drillSections(d) };
    }
    if (kind === 'routine') {
      const r = content as MobilityRoutine;
      return { ...base, name: r.name, sections: routineSections(r) };
    }
    if (kind === 'test') {
      const t = content as RomTest;
      return { ...base, name: t.name, sections: testSections(t) };
    }
    return { ...base, ...generalSections(id) };
  });
}

// ─── CSV (Excel en français : séparateur « ; », BOM UTF-8) ──────────────────

export const MOBILITY_REVIEW_CSV_HEADER = [
  'N°',
  'Type',
  'Identifiant',
  'Nom',
  'À vérifier',
  'Empreinte',
  'Verdict (Validé / À corriger / À retirer)',
  'Commentaire',
  'Relu par (prénom et nom)',
  'Profession',
  'Date (AAAA-MM-JJ)',
] as const;

function csvCell(value: string | number): string {
  const text = String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function sectionsText(sections: readonly MobilityReviewSection[]): string {
  return sections
    .map((s) => `${s.label.toUpperCase()}\n${s.lines.map((l) => `- ${l}`).join('\n')}`)
    .join('\n\n');
}

export function mobilityReviewSheetCsv(rows = mobilityReviewSheetRows()): string {
  const lines = [MOBILITY_REVIEW_CSV_HEADER.map(csvCell).join(';')];
  for (const r of rows) {
    lines.push(
      [
        r.n,
        KIND_LABELS[r.kind],
        r.id,
        r.name,
        sectionsText(r.sections),
        r.fingerprint,
        '',
        '',
        '',
        '',
        '',
      ]
        .map(csvCell)
        .join(';'),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// ─── Markdown (lecture, impression) ─────────────────────────────────────────

export function mobilityReviewSheetMarkdown(rows = mobilityReviewSheetRows()): string {
  const count = (k: MobilityReviewKind) => rows.filter((r) => r.kind === k).length;
  const out = [
    '# Fiche de relecture — contenu Mobilité de Kinetic',
    '',
    '> Fichier généré par `pnpm mobility:review-sheet` à partir du contenu réel de',
    '> l’application. Ne pas le modifier à la main : le remplir dans',
    '> `fiche-relecture.csv`, ou noter les remarques à part avec le numéro de ligne.',
    '',
    `${rows.length} éléments : ${count('general')} textes généraux, ${count('mouvement')} mouvements, ${count('routine')} routines, ${count('test')} tests d’amplitude.`,
    '',
    'Pour chaque élément, vérifier : le **choix** du mouvement, son **exécution** et ses',
    '**consignes**, la **dose**, les **contre-indications** et signaux d’arrêt. Verdict :',
    '**Validé**, **À corriger** (dire quoi) ou **À retirer** (dire pourquoi).',
    '',
  ];
  for (const r of rows) {
    out.push(`## ${r.n}. ${KIND_LABELS[r.kind]} — ${r.name}`, '');
    out.push(`Identifiant \`${r.id}\` · empreinte \`${r.fingerprint}\``, '');
    for (const s of r.sections) {
      out.push(`**${s.label}**`, '');
      // Étapes déjà numérotées (« 1. … ») : liste numérotée, pas de puce en plus.
      for (const l of s.lines) out.push(/^\d+\. /.test(l) ? l : `- ${l}`);
      out.push('');
    }
    out.push('Verdict : ☐ Validé ☐ À corriger ☐ À retirer — Commentaire :', '', '---', '');
  }
  return `${out.join('\n').trimEnd()}\n`;
}
