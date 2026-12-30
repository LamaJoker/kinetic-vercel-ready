/**
 * tests/e2e/friends-connected.spec.ts — Amis, compte CONNECTÉ, dans l'app réelle.
 *
 * Build : `dist-e2e-friends` (pnpm build:e2e:friends, compris dans pnpm build:e2e), où
 * Supabase vise une adresse factice servie par un faux serveur en mémoire
 * (support/fake-supabase.ts, règles de la migration 012). L'app est servie avec la CSP de
 * production (vercel.json) : toute violation CSP ou erreur Alpine fait échouer le test.
 *
 * Parcours : premier réglage (« Rien » par défaut), inviter (code, QR, copie, partage,
 * code d'un ami), accepter une demande, fil et 💪, profil d'un ami, retrait, confidentialité
 * (de l'ami et la mienne), invitation reçue par lien, hors-ligne, Profil › Amis et partage,
 * clavier (focus des feuilles, Échap), accessibilité (axe) en sombre et en clair.
 * v9.37.0 : le fil mêle séances et records récents des amis (friend_profile, sans nouveau
 * RPC) ; carte « Fil des amis » sur l'accueil, masquée sans ami ou hors ligne.
 */
import { isIgnorablePageError } from './support/demo';
import { namesRead } from './support/names';
import { missingRoom, textSpill } from './support/room';
import { cutByVisit, reload, visit } from './support/visit';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { existsSync } from 'node:fs';
import { APP_ORIGIN, DIST_DIR, FakeFriendsBackend, ME, fakeSession } from './support/fake-supabase';

const BOB = '22222222-2222-4222-8222-222222222222';
const CHLOE = '33333333-3333-4333-8333-333333333333';
const DAN = '44444444-4444-4444-8444-444444444444';

test.skip(
  !existsSync(`${DIST_DIR}/index.html`),
  'Build absent : lancer pnpm build:e2e (il produit aussi apps/web/dist-e2e-friends).',
);
// Le service worker servirait l'app sans passer par l'interception.
test.use({ serviceWorkers: 'block' });

const today = () => new Date().toISOString();
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

function seed(opts: { withMe?: boolean; friends?: boolean } = {}): FakeFriendsBackend {
  const be = new FakeFriendsBackend();
  if (opts.withMe !== false) {
    be.addUser({
      user_id: ME,
      handle: 'Alice',
      avatar_emoji: '🔥',
      avatar_color: '#22c55e',
      invite_code: 'K7M2P9QX',
    });
  }
  be.addUser({
    user_id: BOB,
    handle: 'Bob',
    avatar_emoji: '🦊',
    avatar_color: '#f97316',
    invite_code: 'B9BC9DE2',
    visibility: 'sessions',
  });
  be.addUser({
    user_id: CHLOE,
    handle: 'Chloé',
    avatar_emoji: '🦁',
    avatar_color: '#3b82f6',
    invite_code: 'CHL9EAAA',
  });
  be.addUser({
    user_id: DAN,
    handle: 'Dan',
    avatar_emoji: '🐺',
    avatar_color: '#a855f7',
    invite_code: 'DANZ2345',
  });
  if (opts.withMe !== false && opts.friends !== false) {
    be.befriend(BOB);
    be.requestFrom(CHLOE);
  }
  be.stats.set(BOB, {
    streak: 5,
    sessionsThisMonth: 9,
    tonnageThisMonth: 12_500,
    month: today().slice(0, 7),
    recentRecords: [{ exercise: 'Squat', date: today().slice(0, 10), weightKg: 120, reps: 5 }],
    updatedAt: today(),
  });
  be.publishSession(BOB, 's1', {
    name: 'Push A',
    templateName: 'Push',
    startedAt: daysAgo(1),
    durationMin: 62,
    setCount: 18,
    tonnageKg: 5400,
    topExercises: [{ name: 'Développé couché', sets: 4, best: { weightKg: 90, reps: 6 } }],
  });
  return be;
}

/** Ouvre l'app connectée (session Supabase factice sur l'appareil) et relève les erreurs. */
async function openApp(
  page: Page,
  be: FakeFriendsBackend,
  path: string,
  init: { theme?: 'light' | 'dark'; pendingInvite?: string } = {},
): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => {
    if (!cutByVisit(page, err.message) && !isIgnorablePageError(err.message))
      errors.push(err.message);
  });
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error' && /Content Security Policy|Alpine|is not defined/i.test(text))
      errors.push(text);
  });
  await be.attach(page);
  await page.addInitScript(
    ({ session, theme, invite }) => {
      (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
      if (sessionStorage.getItem('e2e-seeded')) return;
      sessionStorage.setItem('e2e-seeded', '1');
      // Bannière « Installer l'app » (Safari iOS) : elle recouvrirait le bas de la page.
      localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
      localStorage.setItem('kinetic-auth', JSON.stringify(session));
      if (theme) localStorage.setItem('kinetic:theme-mode', theme);
      if (invite)
        localStorage.setItem(
          'kinetic:friends:invite',
          JSON.stringify({ code: invite, at: Date.now() }),
        );
    },
    { session: fakeSession(), theme: init.theme ?? null, invite: init.pendingInvite ?? null },
  );
  await visit(page, `${APP_ORIGIN}${path}`);
  return errors;
}

async function expectNoSeriousA11y(page: Page, name: string): Promise<void> {
  // Fin des transitions (changement de page, ouverture de feuille) : axe mesurerait des
  // couleurs à mi-fondu.
  await page.waitForTimeout(700);
  const results = await new AxeBuilder({ page })
    .include('#app-outlet')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map(
      (v) =>
        `${name}: ${v.id} → ${v.nodes.map((n) => `${n.target.join(' ')} [${n.failureSummary ?? ''}]`).join(' | ')}`,
    );
  expect(serious).toEqual([]);
}

/** Message de la zone de notifications (toasts). */
const toast = (page: Page, text: string) =>
  page.getByLabel('Notifications').getByText(text, { exact: true });

const count = (be: FakeFriendsBackend, fn: string) => be.calls.filter((c) => c.fn === fn).length;

test.describe('Amis (connecté)', () => {
  test('premier réglage : pseudo, « Rien » par défaut, puis inviter et envoyer un code', async ({
    page,
    context,
    browserName,
  }) => {
    // Presse-papiers lisible par le test : Chromium seulement (WebKit ne connaît pas
    // ces permissions) ; ailleurs, on vérifie l'action sans relire le presse-papiers.
    const clipboard = browserName === 'chromium';
    if (clipboard)
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP_ORIGIN });
    const be = seed({ withMe: false });
    const errors = await openApp(page, be, '/amis');

    const setup = page.getByTestId('friends-setup');
    await expect(setup).toBeVisible();
    // « Rien » est coché par défaut ; le texte « jamais partagé » est affiché.
    const privacy = setup.getByRole('radiogroup', { name: 'Confidentialité' });
    await expect(privacy.getByRole('radio', { name: /^Rien/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(setup.getByText(/Jamais partagé\s: poids corporel/)).toBeVisible();

    const handle = page.getByTestId('friends-handle');
    await handle.fill('A');
    await expect(setup.getByText(/Au moins/)).toBeVisible();
    await handle.fill('Alice');
    await setup.getByRole('radio', { name: '🦁' }).click();
    // Entrée dans le champ du pseudo crée le profil (comme le bouton).
    await handle.press('Enter');

    await expect(page.getByTestId('friends-ready')).toBeVisible();
    await expect(page.getByText('Je partage : Rien')).toBeVisible();
    const created = be.calls.find((c) => c.fn === 'ensure_social_profile');
    expect(created?.args).toMatchObject({ p_handle: 'Alice', p_avatar_emoji: '🦁' });
    // « Rien » : aucune visibilité posée, rien publié.
    expect(count(be, 'set_social_visibility')).toBe(0);
    expect(count(be, 'publish_shared_stats') + count(be, 'publish_shared_session')).toBe(0);
    expect(count(be, 'list_friends')).toBe(2); // chargement + rechargement après création
    // Pas encore d'ami : ce que la page montrera, marqué comme exemple, et pas de fil vide en plus.
    await expect(page.getByRole('region', { name: 'Exemple' })).toContainText('sont inventés');
    await expect(page.getByRole('heading', { name: 'Fil de tes amis' })).toBeHidden();
    await expect(page.getByText('Rien pour l’instant', { exact: true })).toBeHidden();

    // Inviter : feuille, focus à l'intérieur, code, QR, lien de l'app.
    const inviteBtn = page.getByTestId('friends-invite');
    await inviteBtn.click();
    const sheet = page.getByRole('dialog', { name: 'Inviter un ami' });
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId('friends-my-code')).toHaveText('K7M2-P9QX');
    await expect(sheet.locator('svg[aria-label="QR code de mon invitation"]')).toBeVisible();
    await expect(sheet.getByText('com.lamajoker.kinetic://amis?invite=K7M2P9QX')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')))
      .toBe(true);

    await sheet.getByRole('button', { name: 'Copier le code' }).click();
    await expect(toast(page, 'Code copié ✓')).toBeVisible();
    if (clipboard)
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('K7M2P9QX');

    // Sans feuille de partage (Chromium de test) : le lien est copié.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
    await sheet.getByRole('button', { name: 'Partager' }).click();
    await expect(toast(page, 'Lien copié ✓')).toBeVisible();
    if (clipboard)
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        'com.lamajoker.kinetic://amis?invite=K7M2P9QX',
      );

    // Code d'un ami : bouton actif seulement pour un code complet ; issues en français.
    const input = page.getByTestId('friends-code-input');
    const send = sheet.getByRole('button', { name: 'Envoyer', exact: true });
    await input.fill('zzzz');
    await expect(send).toBeDisabled();
    await input.fill('zzzz-2345');
    await send.click();
    await expect(sheet.getByText('Code inconnu. Vérifie les 8 caractères.')).toBeVisible();
    await input.fill('k7m2 p9qx');
    await send.click();
    await expect(sheet.getByText("C'est ton propre code.")).toBeVisible();
    // Touche Entrée (« OK » du clavier mobile) : envoie aussi.
    await input.fill('danz-2345');
    await input.press('Enter');
    await expect(sheet.getByText('Demande envoyée ✓ (Dan)')).toBeVisible();
    await expect(input).toHaveValue('');

    // Échap ferme la feuille, le focus revient sur « Inviter ».
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(inviteBtn).toBeFocused();

    const outgoing = page.getByRole('heading', { name: 'Demandes envoyées' }).locator('..');
    await expect(outgoing.getByText('Dan')).toBeVisible();
    await outgoing.getByRole('button', { name: 'Annuler' }).click();
    await expect(toast(page, 'Demande annulée.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Demandes envoyées' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('accepter une demande, réagir 💪 dans le fil, profil d’un ami, le retirer', async ({
    page,
  }) => {
    const be = seed();
    const errors = await openApp(page, be, '/amis');
    await expect(page.getByTestId('friends-ready')).toBeVisible();
    // Un seul chargement malgré le double init() d'Alpine.
    await expect(page.getByTestId('friends-feed').getByText('Push A')).toBeVisible();
    expect(count(be, 'list_friends')).toBe(1);
    expect(count(be, 'friends_feed')).toBe(1);

    // Défi de la semaine (v9.70.0) : moi et Bob (il partage ses séances), calculé sur
    // l'appareil ; Chloé (demande) n'y est pas.
    const week = page.getByTestId('friends-week');
    await expect(week.getByRole('heading', { name: 'Défi de la semaine' })).toBeVisible();
    await expect(week.getByText(/^Le plus de séances depuis lundi · /)).toBeVisible();
    await expect(week.getByRole('listitem')).toHaveCount(2);
    await expect(week.getByRole('listitem', { name: /^\d+(er|e) : Bob, / })).toBeVisible();
    await expect(week.getByRole('listitem', { name: /\(toi\), / })).toBeVisible();
    // L'emoji de chacun, dans son rond de couleur.
    for (const emoji of ['🦊', '🔥'])
      await expect(week.getByText(emoji, { exact: true })).toBeVisible();

    const incoming = page.getByRole('heading', { name: 'Demandes reçues' }).locator('..');
    await incoming.getByRole('button', { name: 'Accepter' }).click();
    await expect(toast(page, 'Chloé est maintenant ton ami ✓')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Demandes reçues' })).toHaveCount(0);
    const list = page.locator('a.k-row[href^="/ami?id="]');
    await expect(list.filter({ hasText: 'Chloé' })).toContainText('Ne partage rien pour l’instant');
    expect(be.areFriends(ME, CHLOE)).toBe(true);

    // 💪 dans le fil : bouton à bascule annoncé, compteur mis à jour.
    const card = page.getByTestId('friends-feed').locator('article').filter({ hasText: 'Push A' });
    await expect(card).toContainText('1 h 02 · 18 séries · 5,4 t');
    await expect(card).toContainText('4 séries · 90 kg × 6');
    const react = card.getByRole('button', { name: 'Envoyer un 💪' });
    await expect(react).toHaveAttribute('aria-pressed', 'false');
    await react.click();
    const undo = card.getByRole('button', { name: 'Retirer mon 💪' });
    await expect(undo).toHaveAttribute('aria-pressed', 'true');
    await expect(undo).toHaveText('💪 1');
    await expect.poll(() => be.reactions.get(be.sessions[0]!.id)?.has(ME)).toBe(true);

    // Profil de Bob : stats, records, séances. Le fil de /amis lit déjà friend_profile pour
    // les records des amis qui partagent leurs stats (v9.37.0) : on compte l'appel de la fiche.
    const profileCalls = count(be, 'friend_profile');
    await list.filter({ hasText: 'Bob' }).click();
    await expect(page).toHaveURL(new RegExp(`/ami\\?id=${BOB}$`));
    const ready = page.getByTestId('friend-ready');
    await expect(ready).toBeVisible();
    await expect(ready).toContainText('Série (jours)');
    await expect(ready).toContainText('12,5 t');
    await expect(ready).toContainText('Squat');
    await expect(ready).toContainText('120 kg × 5');
    await expect(ready.getByRole('button', { name: 'Retirer mon 💪' })).toHaveText('💪 1');
    expect(count(be, 'friend_profile')).toBe(profileCalls + 1);

    // Retirer : confirmation (Échap annule, focus rendu), puis retrait effectif.
    const removeRow = ready.getByRole('button', { name: /Retirer de mes amis/ });
    await removeRow.click();
    const dialog = page.getByRole('alertdialog', { name: 'Retirer Bob ?' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(removeRow).toBeFocused();
    expect(be.areFriends(ME, BOB)).toBe(true);
    await removeRow.click();
    await dialog.getByRole('button', { name: 'Retirer', exact: true }).click();
    await expect(page).toHaveURL(`${APP_ORIGIN}/amis`);
    await expect(toast(page, 'Bob a été retiré de tes amis.')).toBeVisible();
    await expect(page.locator('a.k-row[href^="/ami?id="]').filter({ hasText: 'Bob' })).toHaveCount(
      0,
    );
    // Chloé reste, et ne partage rien : le fil est vide, sans exemple à la place.
    await expect(page.getByText('Rien pour l’instant', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Exemple' })).toHaveCount(0);
    expect(be.areFriends(ME, BOB)).toBe(false);
    expect(be.reactions.get(be.sessions[0]!.id)?.has(ME)).toBe(false);

    // Après le retrait, le profil n'est plus lisible.
    await visit(page, `${APP_ORIGIN}/ami?id=${BOB}`);
    await expect(page.getByTestId('friend-forbidden')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('réactions rapides (migration 013) : 💪 🔥 👏, une par séance, changée puis retirée', async ({
    page,
  }) => {
    const be = seed();
    be.quickReactions = true;
    const errors = await openApp(page, be, '/amis');
    const card = page.getByTestId('friends-feed').locator('article').filter({ hasText: 'Push A' });
    await expect(card.getByRole('button', { name: /^Envoyer un / })).toHaveCount(3);
    await card.getByRole('button', { name: 'Envoyer un 🔥' }).click();
    const fire = card.getByRole('button', { name: 'Retirer mon 🔥' });
    await expect(fire).toHaveAttribute('aria-pressed', 'true');
    await expect(fire).toHaveText('🔥 1');
    await expect.poll(() => be.myEmoji.get(be.sessions[0]!.id)).toBe('🔥');

    // Une seule réaction par personne : 👏 remplace 🔥.
    await card.getByRole('button', { name: 'Envoyer un 👏' }).click();
    await expect(card.getByRole('button', { name: 'Retirer mon 👏' })).toHaveText('👏 1');
    await expect(card.getByRole('button', { name: 'Envoyer un 🔥' })).toHaveText('🔥 0');
    await expect.poll(() => be.myEmoji.get(be.sessions[0]!.id)).toBe('👏');

    // Toucher la sienne la retire.
    await card.getByRole('button', { name: 'Retirer mon 👏' }).click();
    await expect(card.getByRole('button', { name: /^Retirer mon / })).toHaveCount(0);
    await expect.poll(() => be.reactions.get(be.sessions[0]!.id)?.has(ME) ?? false).toBe(false);
    expect(errors).toEqual([]);
  });

  test('confidentialité : l’ami baisse son réglage, ses séances quittent le fil ; mon réglage', async ({
    page,
  }) => {
    const be = seed();
    const errors = await openApp(page, be, '/amis');
    await expect(page.getByTestId('friends-feed').getByText('Push A')).toBeVisible();

    // Bob passe à « Mes stats » (sur son appareil) : le serveur efface ses séances.
    be.setVisibility(BOB, 'stats');
    await reload(page);
    await expect(page.getByTestId('friends-ready')).toBeVisible();
    await expect(page.getByTestId('friends-feed').getByText('Push A')).toHaveCount(0);
    // Ses stats restent partagées (v9.37.0) : son record reste dans le fil, seul.
    await expect(page.locator('[data-feed-record]')).toHaveText([
      /🏆 Bob\s: record au squat 120\skg\s×\s5\s*aujourd'hui/,
    ]);
    await expect(page.getByText('Rien pour l’instant', { exact: true })).toBeHidden();
    await expect(
      page.locator('a.k-row[href^="/ami?id="]').filter({ hasText: 'Bob' }),
    ).toContainText('Partage ses stats');
    // Puis plus rien du tout : le fil est vide.
    be.setVisibility(BOB, 'none');
    await reload(page);
    await expect(page.getByTestId('friends-ready')).toBeVisible();
    await expect(page.getByText('Rien pour l’instant', { exact: true })).toBeVisible();
    await expect(page.locator('[data-feed-record]')).toHaveCount(0);
    await expect(
      page.locator('a.k-row[href^="/ami?id="]').filter({ hasText: 'Bob' }),
    ).toContainText('Ne partage rien pour l’instant');

    // Mon réglage, depuis la feuille « Réglage » (focus, Échap).
    const open = page.getByRole('button', { name: 'Réglage' });
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Ce que tes amis voient' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('radio', { name: /^Mes stats et mes séances/ }).click();
    await expect(toast(page, 'Partage : Mes stats et mes séances')).toBeVisible();
    await expect(sheet.getByRole('radio', { name: /^Mes stats et mes séances/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(be.profiles.get(ME)?.visibility).toBe('sessions');
    // Monter le réglage republie (stats) ; le drapeau de démarrage est posé.
    await expect.poll(() => count(be, 'publish_shared_stats')).toBeGreaterThan(0);
    expect(await page.evaluate(() => localStorage.getItem('kinetic:friends:active'))).toBe(ME);

    await sheet.getByRole('radio', { name: /^Rien/ }).click();
    await expect(toast(page, 'Partage : Rien')).toBeVisible();
    expect(be.profiles.get(ME)?.visibility).toBe('none');
    expect(be.stats.has(ME)).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('kinetic:friends:active'))).toBeNull();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
    await expect(page.getByText('Je partage : Rien')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('invitation reçue par lien avant connexion : proposée, puis envoyée', async ({ page }) => {
    const be = seed();
    const errors = await openApp(page, be, '/amis', { pendingInvite: 'DANZ2345' });
    const card = page.getByTestId('friends-pending-invite');
    await expect(card).toBeVisible();
    await expect(card).toContainText('DANZ-2345');
    await card.getByRole('button', { name: 'Envoyer la demande' }).click();
    await expect(card).toBeHidden();
    await expect(toast(page, 'Demande envoyée ✓ (Dan)')).toBeVisible();
    expect(be.friendship(ME, DAN)?.status).toBe('pending');
    expect(await page.evaluate(() => localStorage.getItem('kinetic:friends:invite'))).toBeNull();
    expect(errors).toEqual([]);
  });

  test('hors-ligne : message clair et réessai ; Profil › Amis et partage', async ({ page }) => {
    const be = seed();
    be.offline = true;
    const errors = await openApp(page, be, '/amis');
    const alert = page.getByRole('alert').filter({ hasText: 'Hors ligne' });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Les amis ont besoin du réseau.');
    be.offline = false;
    await alert.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.getByTestId('friends-ready')).toBeVisible();

    // Profil : résumé, réglage modifiable, nouveau code avec confirmation.
    await visit(page, `${APP_ORIGIN}/profile`);
    const section = page.getByTestId('profile-friends');
    await expect(section.getByText('Alice · je partage : Rien')).toBeVisible();
    await section.getByRole('radio', { name: /^Mes stats$|^Mes stats Série/ }).click();
    await expect(section.getByText('Alice · je partage : Mes stats')).toBeVisible();
    expect(be.profiles.get(ME)?.visibility).toBe('stats');
    await section.getByRole('button', { name: 'Nouveau code' }).click();
    await section.getByRole('button', { name: 'Confirmer' }).click();
    await expect(toast(page, 'Nouveau code créé : l’ancien ne fonctionne plus.')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('partage actif : publication automatique au démarrage ; « Quitter les amis » efface tout', async ({
    page,
  }) => {
    const be = seed();
    be.setVisibility(ME, 'stats');
    await page.addInitScript((me) => {
      if (sessionStorage.getItem('e2e-seeded')) return;
      localStorage.setItem('kinetic:friends:active', me);
      localStorage.setItem(
        `kinetic:friends:state:${me}`,
        JSON.stringify({ visibility: 'stats', pendingPublish: [], pendingUnpublish: [] }),
      );
    }, ME);
    const errors = await openApp(page, be, '/');
    // Démarrage : le module des amis (chargé à la demande) publie les stats sans rien d'autre.
    await expect.poll(() => count(be, 'publish_shared_stats'), { timeout: 15_000 }).toBe(1);
    const payload = be.stats.get(ME)!;
    expect(Object.keys(payload).sort()).toEqual(
      [
        'month',
        'recentRecords',
        'sessionsThisMonth',
        'streak',
        'tonnageThisMonth',
        'updatedAt',
      ].sort(),
    );
    expect(count(be, 'publish_shared_session')).toBe(0);

    await visit(page, `${APP_ORIGIN}/profile`);
    const section = page.getByTestId('profile-friends');
    await expect(section.getByText('Alice · je partage : Mes stats')).toBeVisible();
    await section.getByRole('button', { name: 'Quitter', exact: true }).click();
    await section.getByRole('button', { name: 'Confirmer' }).click();
    await expect(
      toast(page, 'Tu as quitté les amis : tout ce qui était partagé est effacé.'),
    ).toBeVisible();
    expect(be.profiles.has(ME)).toBe(false);
    expect(be.stats.has(ME)).toBe(false);
    expect(be.areFriends(ME, BOB)).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('kinetic:friends:active'))).toBeNull();
    await expect(section.getByText('Inviter un ami avec un code, voir ses séances')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('fil des amis : séances et records mêlés par date, sans doublon ; 💪 inchangé', async ({
    page,
  }) => {
    const be = seed();
    // Un 2e record, plus ancien que la séance d'hier : rangé après elle.
    be.stats.set(BOB, {
      ...be.stats.get(BOB)!,
      recentRecords: [
        { exercise: 'Squat', date: today().slice(0, 10), weightKg: 120, reps: 5 },
        { exercise: 'Développé couché', date: daysAgo(3).slice(0, 10), weightKg: 95, reps: 3 },
      ],
    });
    const errors = await openApp(page, be, '/amis');
    const feed = page.getByTestId('friends-feed');
    await expect(feed.getByText('Push A')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Fil de tes amis' })).toBeVisible();
    const items = feed.locator('[data-feed-record], article');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText('🏆 Bob : record au squat 120 kg × 5');
    await expect(items.nth(1)).toContainText('Push A');
    await expect(items.nth(2)).toContainText('🏆 Bob : record au développé couché 95 kg × 3');
    // Le record mène à la fiche de l'ami ; les 💪 restent sur les séances seulement.
    await expect(items.nth(0)).toHaveAttribute('href', `/ami?id=${BOB}`);
    await expect(items.nth(0).getByRole('button')).toHaveCount(0);
    await expect(items.nth(1).getByRole('button', { name: 'Envoyer un 💪' })).toBeVisible();
    // Recharger ne duplique rien.
    await reload(page);
    await expect(feed.getByText('Push A')).toBeVisible();
    await expect(items).toHaveCount(3);
    expect(errors).toEqual([]);
  });

  test('accueil : carte « Fil des amis » (3 derniers, Tout voir) ; masquée sans ami, hors ligne', async ({
    page,
  }) => {
    const be = seed();
    const errors = await openApp(page, be, '/');
    const card = page.locator('[data-friends-card]');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByRole('heading', { name: 'Fil des amis' })).toBeVisible();
    const lines = card.locator('a[href^="/ami?id="]');
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toContainText('🏆 Bob : record au squat 120 kg × 5');
    await expect(lines.nth(1)).toContainText('💪 Bob : Push A');
    await expect(lines.nth(1)).toContainText('hier · 1 h 02');
    await card.getByRole('link', { name: 'Tout voir' }).click();
    await expect(page).toHaveURL(`${APP_ORIGIN}/amis`);
    await expect(page.getByTestId('friends-ready')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('accueil : carte masquée sans un mot sans ami, sans profil social ou hors ligne', async ({
    page,
  }) => {
    // Profil social sans ami.
    const be = seed({ friends: false });
    const errors = await openApp(page, be, '/');
    await expect.poll(() => count(be, 'list_friends'), { timeout: 15_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    await expect(page.locator('[data-friends-card]')).toBeHidden();
    // Titre de la carte (la feuille « Personnaliser l'accueil » cite aussi « Fil des amis »).
    await expect(page.locator('#ff-title')).toBeHidden();
    // Hors ligne (le serveur ne répond plus) : rien d'affiché, aucune erreur sur l'accueil.
    be.offline = true;
    await reload(page);
    await page.waitForTimeout(1_500);
    await expect(page.locator('[data-friends-card]')).toBeHidden();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  for (const width of [320, 360]) {
    test(`${width} px, « Très grand » : pseudo et code d’un ami lus en entier`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 740 });
      await page.addInitScript(() => localStorage.setItem('kinetic:text-size', 'xlarge'));
      const fits = async (id: string, text: string) => {
        const field = page.getByTestId(id);
        await expect(field).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect.poll(() => missingRoom(field, text), { message: id }).toBe(0);
      };
      const be = seed({ withMe: false });
      const errors = await openApp(page, be, '/amis');
      await fits('friends-handle', 'Alexandrine');
      await page.getByTestId('friends-handle').fill('Alexandrine');
      await page.getByTestId('friends-handle').press('Enter');
      // Mon pseudo se lisait « A… », serré par le bouton « Réglage ».
      const mine = page.getByTestId('friends-ready').getByText('Alexandrine', { exact: true });
      await expect(mine).toBeVisible();
      await expect.poll(() => mine.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);

      await page.getByTestId('friends-invite').click();
      const sheet = page.getByRole('dialog', { name: 'Inviter un ami' });
      // Des lettres larges : le code le plus long à lire. Il s'affichait « C-9DE2 » (320 px).
      await fits('friends-code-input', 'WMQX-MWQ8');
      for (const name of ['Partager', 'Copier le code', 'Envoyer', 'Fermer'])
        expect(await textSpill(sheet.getByRole('button', { name, exact: true })), name).toBe(0);
      const send = await sheet.getByRole('button', { name: 'Envoyer', exact: true }).boundingBox();
      expect(send?.height).toBeGreaterThanOrEqual(44);
      expect(errors).toEqual([]);
    });
  }

  test('chaque nom lu par les pages d’un compte connecté existe', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile-chrome', 'mêmes gabarits');
    const be = seed();
    be.befriend(CHLOE);
    be.requestFrom(DAN);
    await openApp(page, be, '/amis');
    await expect(page.getByTestId('friends-feed').getByText('Push A')).toBeVisible();
    await expect(page.locator('[data-feed-record]').first()).toBeVisible();
    await expect(page.getByTestId('friends-week')).toBeVisible();
    expect((await namesRead(page)).missing, '/amis').toEqual([]);
    await visit(page, `${APP_ORIGIN}/ami?id=${BOB}`);
    await expect(page.getByTestId('friend-ready')).toBeVisible();
    expect((await namesRead(page)).missing, '/ami').toEqual([]);
    await visit(page, `${APP_ORIGIN}/`);
    await expect(page.locator('[data-friends-card]')).toBeVisible({ timeout: 15_000 });
    expect((await namesRead(page)).missing, 'accueil').toEqual([]);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`accessibilité (${theme}) : Amis, feuille d’invitation, profil d’un ami`, async ({
      page,
    }) => {
      const be = seed();
      const errors = await openApp(page, be, '/amis', { theme });
      await expect(page.getByTestId('friends-feed').getByText('Push A')).toBeVisible();
      await expect(page.locator('[data-feed-record]').first()).toBeVisible();
      await expect(page.getByTestId('friends-week')).toBeVisible(); // défi audité aussi
      await expectNoSeriousA11y(page, `amis-${theme}`);
      await page.getByTestId('friends-invite').click();
      await expect(page.getByRole('dialog', { name: 'Inviter un ami' })).toBeVisible();
      await expectNoSeriousA11y(page, `invitation-${theme}`);
      await visit(page, `${APP_ORIGIN}/ami?id=${BOB}`);
      await expect(page.getByTestId('friend-ready')).toBeVisible();
      await expectNoSeriousA11y(page, `ami-${theme}`);
      // Accueil : carte « Fil des amis ».
      await visit(page, `${APP_ORIGIN}/`);
      await expect(page.locator('[data-friends-card]')).toBeVisible({ timeout: 15_000 });
      await expectNoSeriousA11y(page, `accueil-fil-${theme}`);
      expect(errors).toEqual([]);
    });
  }
});
