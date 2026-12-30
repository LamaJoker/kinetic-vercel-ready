/**
 * Séance ou profil reçus par un lien (shared-link.ts) : une feuille les montre, et la séance ne
 * rejoint les modèles qu'avec l'accord de la personne. Chargé à la demande.
 */
import {
  decodeProfile,
  decodeWorkout,
  exerciseMeasure,
  frenchSessionName,
  matchReceived,
  shareAppLink,
  shareWebLink,
  sharedText,
  supersetLabel,
  type ReceivedWorkout,
  type SharedProfile,
  type StoragePort,
} from '@kinetic/core';
import { dropThumb, showThumb } from '../components/thumb';
import { getDeps } from '../deps';
import { newId } from '../ids';
import { navigate } from '../router';
import { button, el, openSheet, sheetHost } from './code-sheet';
import { notify } from './notify';
import { loc } from './num';
import { plural } from './plural';
import { isInstalled, isIosWeb } from './pwa-install';
import { copyText } from './share-out';
import { clearShare, pendingShare, takeShare } from './shared-link';
import {
  loadCustomExercises,
  loadExercises,
  loadTemplates,
  saveCustomExercises,
  saveTemplates,
} from './training/storage';
import { notifyWriteFailed } from './write-errors';

interface Sheet {
  title: string;
  content: Node[];
  /** Cases des images 3D, à rendre quand la feuille se ferme. */
  thumbs: HTMLElement[];
  /** Séance à garder ; absent : un profil, qui se regarde seulement. */
  keep?: { label: string; had: boolean; run: () => Promise<void> };
}

const MAIN = 'k-btn-primary mt-5';
/** Écrans d'avant l'app : la séance s'y voit, elle s'ajoute une fois entré. */
const START = /^\/(onboarding|login)$/;
let loading = false;
let seenAtStart = false;

/**
 * « Coller un lien reçu » (Séances, Modèles) : `copied` est ce que le téléphone a laissé lire.
 * Sinon (refus, autre chose de copié), un champ où coller ; ce qu'il contient s'ouvre aussitôt.
 */
export async function pasteShare(copied: string): Promise<void> {
  if (takeShare(copied)) return showReceived();
  const host = sheetHost();
  if (!host) return;
  const help = 'Colle ici le lien, ou tout le message reçu.';
  const hint = note(help);
  hint.setAttribute('role', 'status');
  const field = el('input', 'k-field mt-4');
  field.setAttribute('aria-label', 'Lien reçu');
  field.addEventListener('input', () => {
    if (takeShare(field.value)) {
      close();
      void showReceived();
    } else hint.textContent = field.value ? 'Il n’y a pas de lien Kinetic dans ce texte.' : help;
  });
  const close = openSheet(host, 'paste-share', 'Coller un lien reçu', [
    hint,
    field,
    button('k-link mx-auto mt-2 flex', 'Fermer', () => close()),
  ]);
  field.focus();
}

/** Montre ce qui a été reçu sur la page affichée, s'il y a lieu. */
export async function showReceived(): Promise<void> {
  const share = pendingShare();
  if (!share || loading) return;
  loading = true;
  let sheet: Sheet | null;
  try {
    sheet = await (share.kind === 'import' ? workoutSheet : profileSheet)(share.token);
  } finally {
    loading = false;
  }
  if (!sheet) {
    clearShare();
    notify('error', 'Ce lien de partage est abîmé ou coupé : demande qu’on te le renvoie.');
    return;
  }
  // Page affichée maintenant : elle a pu changer pendant la lecture.
  const path = window.location.pathname;
  const start = START.test(path);
  const host = sheetHost();
  if (!host || (start && seenAtStart) || /^\/(auth-callback|legal)/.test(path)) return;

  const { content, keep, thumbs } = sheet;
  const later = start && !!keep;
  // Site ouvert dans le navigateur d'un téléphone : l'app installée est peut-être à côté.
  const phone = !!keep && !isInstalled() && /Android|iPhone|iPad/.test(navigator.userAgent);
  let dismiss = 'Fermer';
  if (keep) dismiss = 'Non merci';
  if (later) {
    dismiss = phone ? 'Continuer ici' : 'C’est noté';
    // Séance fournie par Kinetic : elle l'attend, mais rien n'est encore à lui.
    const next = keep.had
      ? 'tu la trouveras dans tes modèles.'
      : 'tu pourras l’ajouter à tes modèles.';
    content.push(
      note(`${phone ? 'Pas encore l’app ? Continue ici : ' : 'Une fois dans Kinetic, '}${next}`),
    );
  } else if (keep) {
    if (keep.had) content.push(note('Elle est déjà dans tes modèles.'));
    const add = button(MAIN, keep.label, () => {
      add.disabled = true; // deux touchers : une seule séance ajoutée
      keep.run().then(close, () => (add.disabled = false));
    });
    content.push(add);
  }
  if (phone) {
    const app = el(
      'a',
      `text-center ${later ? MAIN : 'k-btn-2 mt-2'}`,
      'Ouvrir dans l’app Kinetic',
    );
    app.href = shareAppLink(share.kind, share.token);
    content.push(app);
    // iPhone : le site posé sur l'écran d'accueil garde ses données à part de cet onglet.
    if (isIosWeb()) {
      const link = shareWebLink(window.location.origin, share.kind, share.token);
      content.push(
        note('L’app ne s’ouvre pas ? Copie le lien, puis colle-le dans l’app : Séances, Modèles.'),
        button('k-link mx-auto flex', 'Copier le lien', () => {
          void copyText(link).then((done) => done === 'copied' && notify('success', 'Lien copié.'));
        }),
      );
    }
  }
  const alone = !keep || (later && !phone);
  content.push(button(alone ? MAIN : 'k-link mx-auto mt-2 flex', dismiss, () => close()));
  const close = openSheet(host, 'received-share', sheet.title, content, (left) => {
    thumbs.forEach(dropThumb);
    if (left) return;
    if (later) seenAtStart = true;
    else clearShare();
  });
}

const note = (text: string): HTMLElement => el('p', 'mt-3 text-sm text-gray-400 text-pretty', text);

const line = (name: string, value: string, detail: string): HTMLElement =>
  el('span', 'min-w-0 flex-1', [
    el('span', 'flex flex-wrap items-baseline justify-between gap-x-3', [
      el('span', 'text-base text-white', name),
      el('span', 'text-sm font-semibold text-kinetic-neon tabular-nums', value),
    ]),
    ...(detail ? [el('span', 'block text-xs text-gray-500', detail)] : []),
  ]);

async function workoutSheet(token: string): Promise<Sheet | null> {
  const workout = decodeWorkout(token);
  if (!workout) return null;
  const { storage } = await getDeps();
  const known = await loadExercises(storage);
  const received = matchReceived(workout, known);
  const { lines, names, missing } = received;
  const thumbs: HTMLElement[] = [];
  const rows = lines.map((l, i) => {
    const made = missing.find((e) => e.id === l.exerciseId);
    const box = el('span', 'k-thumb');
    box.setAttribute('aria-hidden', 'true');
    showThumb(box, l.exerciseId, made?.muscles);
    thumbs.push(box);
    const timed =
      exerciseMeasure(made ?? known.find((e) => e.id === l.exerciseId) ?? null) !== 'reps';
    const superset = supersetLabel(lines, l.exerciseId);
    const detail = [
      l.targetWeightKg && `${loc(l.targetWeightKg)} kg visés`,
      l.rpeChosen && `RPE\u00a0${loc(l.targetRpe)}`,
      superset && `superset ${superset}`,
    ];
    return el('li', 'k-row', [
      box,
      line(
        names[i]!,
        timed ? plural(l.sets, 'série') : `${l.sets} × ${l.targetReps}`,
        detail.filter(Boolean).join(' · '),
      ),
    ]);
  });
  // « (partagé) » : jamais le nom d'un de ses modèles, dont elle reprendrait l'historique.
  const given = frenchSessionName(workout.name.replace(/( \(partagé[ \d]*\))+$/, ''));
  const title = sharedText(given, 45) || 'Séance';
  let name = `${title} (partagé)`;
  const templates = await loadTemplates(storage);
  const kept = templates.find(
    (t) => t.name.startsWith(title) && JSON.stringify(t.exercises) === JSON.stringify(lines),
  );
  for (let n = 2; templates.some((t) => t.name === name); n++) name = `${title} (partagé ${n})`;
  const sets = lines.reduce((n, l) => n + l.sets, 0);
  const about = [
    `Séance reçue : ${plural(lines.length, 'exercice')}, ${plural(sets, 'série')}.`,
    ...(missing.length
      ? [
          `${missing.length > 1 ? 'Ceux que tu n’as pas rejoindront' : 'Celui que tu n’as pas rejoindra'} « Mes exercices ».`,
        ]
      : []),
  ];
  return {
    title,
    content: [
      el('p', 'mt-1 mb-3 text-sm text-gray-400 text-pretty', about.join(' ')),
      el('ul', 'k-list', rows),
    ],
    thumbs,
    keep: {
      label: kept ? 'Voir mes modèles' : 'Ajouter à mes modèles',
      had: !!kept,
      run: async () => {
        const id = kept?.id ?? (await addTemplate(storage, name, received));
        clearShare();
        navigate(`/seances?modele=${id}`, window.location.pathname === '/seances');
      },
    },
  };
}

async function addTemplate(
  storage: StoragePort,
  name: string,
  { lines, missing }: ReceivedWorkout,
): Promise<string> {
  const id = newId();
  try {
    if (missing.length) {
      const own = await loadCustomExercises(storage);
      await saveCustomExercises(storage, [...own, ...missing.map((e) => ({ ...e, custom: true }))]);
    }
    const createdAt = new Date().toISOString();
    await saveTemplates(storage, [
      ...(await loadTemplates(storage)),
      { id, name, createdAt, exercises: lines },
    ]);
  } catch (err) {
    notifyWriteFailed('la séance reçue', err);
    throw err; // la feuille reste ouverte
  }
  notify('success', `« ${name} » est dans tes modèles.`);
  return id;
}

async function profileSheet(token: string): Promise<Sheet | null> {
  const profile: SharedProfile | null = decodeProfile(token);
  if (!profile) return null;
  const stats = [
    ['Niveau', profile.level],
    ['Séances', profile.totalSessions],
    ['Série', `${profile.streak} j`],
  ].map(([label, value]) =>
    el('div', 'min-w-0 rounded-xl bg-kinetic-elevated px-2.5 py-2', [
      el('p', 'text-xs text-gray-500', String(label)),
      el('p', 'k-stat text-base', String(value)),
    ]),
  );
  const lifts = profile.bestLifts.map((l) =>
    el('li', 'k-row', [
      line(
        l.name,
        `${loc(l.weightKg)} kg × ${l.reps}`,
        `≈ ${loc(l.e1rmKg)} kg sur une seule répétition`,
      ),
    ]),
  );
  return {
    title: profile.pseudo ? `Profil de ${profile.pseudo}` : 'Profil partagé',
    content: [
      el('div', 'mt-4 grid grid-cols-[repeat(auto-fit,minmax(4.6rem,1fr))] gap-2', stats),
      ...(lifts.length
        ? [
            el('p', 'mt-4 mb-2 text-xs text-gray-500', 'Meilleures charges'),
            el('ul', 'k-list', lifts),
          ]
        : []),
    ],
    thumbs: [],
  };
}
