import {
  PHOTO_POSES,
  STORAGE_KEYS,
  bodyweightIssue,
  byTakenAt,
  defaultComparePair,
  defaultComparePose,
  nearestWeight,
  photoDay,
  photoDayIssue,
  photoGapLabel,
  photoTakenAtSource,
  photosOfPose,
  poseKey,
  poseLabel,
  posesWithPhotos,
  splitPercent,
  suggestPoses,
  takenAtForDay,
  NO_POSE,
  type BodyWeightPoint,
} from '@kinetic/core';
import { newId } from '../ids';
import { getDeps } from '../deps';
import {
  loadPhotos,
  loadLegacyPhotos,
  deletePhoto as deletePhotoLib,
  deleteLegacyPhoto,
  compressImageFile,
  makePhotoPreview,
  addPhoto,
  updatePhoto,
  updateLegacyPhoto,
  getPhotoObjectUrl,
  isHeic,
  isImageFile,
  readPhotoExifDate,
  type PhotoEntry,
  type PhotoPatch,
} from '../lib/photos';
import { hapticLight, hapticSuccess, hapticTap } from '../lib/haptics';
import { notifyWriteFailed } from '../lib/write-errors';
import { notify } from '../lib/notify';
// Stockage plein : inutile de compresser les photos suivantes.
import { isQuotaError } from '../lib/storage-space';

type PhotoUrlState = 'pending' | 'resolved' | 'failed';

/** Au plus 20 photos par ajout depuis la galerie (compressées une à une). */
export const MAX_PHOTOS_PER_ADD = 20;
/** Pesée reprise pour préremplir le poids d'une photo : au plus 7 jours d'écart. */
const WEIGHT_PREFILL_DAYS = 7;

/** Photo choisie, en attente de validation (feuille « Ajouter N photos »). */
export interface PhotoDraft {
  id: string;
  /** Aperçu réduit (URL objet d'un petit JPEG) ; '' tant qu'il est en préparation. */
  previewUrl: string;
  /** Instant de prise de vue détecté (EXIF, sinon date du fichier, sinon maintenant). */
  takenAt: string;
  /** Jour choisi (AAAA-MM-JJ), prérempli avec celui de `takenAt`. */
  day: string;
  label: string;
  weightText: string;
  /** Poids saisi à la main : n'est plus remplacé par la pesée du jour choisi. */
  weightTouched: boolean;
  /** Image illisible (HEIC hors Safari, fichier abîmé) : ignorée à l'ajout. */
  error: string;
}

/** Modification d'une photo enregistrée (feuille « Modifier la photo »). */
export interface PhotoEdit {
  id: string;
  legacy: boolean;
  takenAt: string;
  day: string;
  label: string;
  weightText: string;
  /** Poids gardé tel quel (déjà connu ou saisi) : sinon la pesée du jour choisi le préremplit. */
  weightTouched: boolean;
  /** « Supprimer la photo » touché une fois : la seconde touche supprime. */
  confirmDelete: boolean;
}

// Ne se voit que là où le navigateur ne décode pas le HEIC (WebView Android, Chrome) :
// iOS convertit en JPEG à l'envoi. Texte neutre, valable pour tous les téléphones.
const HEIC_MESSAGE =
  'Format HEIC illisible ici : exporte la photo en JPEG, ou désactive le format « haute efficacité » de l’appareil photo.';
const UNREADABLE_MESSAGE = 'Image illisible : elle ne sera pas ajoutée.';

function weightValue(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

function weightText(kg: number | null | undefined): string {
  return typeof kg === 'number' && kg > 0 ? String(Math.round(kg * 10) / 10) : '';
}

function inputValue(ev: Event): string {
  const t = ev.target as HTMLInputElement | null;
  return t && typeof t.value === 'string' ? t.value : '';
}

export function photosPage() {
  /** Fichiers choisis, hors de l'état réactif d'Alpine (un File dans un Proxy casse ses méthodes). */
  const files = new Map<string, File>();
  return {
    photos: [] as PhotoEntry[],
    adding: false,
    /**
     * Type de la prochaine photo (rangée de pastilles au-dessus des boutons d'ajout) :
     * celui que l'utilisateur a choisi, jamais avancé tout seul après un ajout.
     */
    newLabel: 'front' as string,
    /** Photos choisies en attente de validation (feuille ouverte s'il y en a). */
    drafts: [] as PhotoDraft[],
    saving: false,
    savingText: '',
    editing: null as PhotoEdit | null,
    /** Pose comparée (une pose à la fois) et filtre de la galerie ('all' = toutes). */
    comparePose: '' as string,
    galleryPose: 'all' as string,
    showCompare: true,
    compareBeforeId: '' as string,
    compareAfterId: '' as string,
    /** Comparateur : superposé (curseur à glisser) ou côte à côte. */
    compareMode: 'overlay' as 'overlay' | 'side',
    /** Position du curseur, en % de la largeur (partie gauche = avant). */
    split: 50,
    dragging: false,
    fullscreen: false,
    sharing: false,
    weights: [] as BodyWeightPoint[],
    _urlCache: new Map<string, { url: string; state: PhotoUrlState }>(),

    async init(): Promise<void> {
      try {
        const deps = await getDeps();
        const [photos, legacy, weights] = await Promise.all([
          loadPhotos(deps.storage),
          loadLegacyPhotos(deps.storage).catch(() => []),
          deps.storage.get<BodyWeightPoint[]>(STORAGE_KEYS.BODYWEIGHT_ENTRIES),
        ]);
        // Anciennes photos de Mensurations : image déjà en mémoire (data URL synchronisée).
        for (const { entry, url } of legacy) {
          this._urlCache.set(
            entry.id,
            url ? { url, state: 'resolved' } : { url: '', state: 'failed' },
          );
        }
        this.photos = [...photos, ...legacy.map((l) => l.entry)];
        this.weights = Array.isArray(weights) ? weights : [];
        this._resetPair();
        for (const p of this.photos) void this._ensureUrl(p);
      } catch (err) {
        console.error('[photos] init failed:', err);
      }
    },

    /**
     * Paire par défaut : plus ancienne et plus récente de la pose comparée (gardée si elle
     * a encore des photos, sinon la pose par défaut : celle de la dernière photo…).
     */
    _resetPair(): void {
      const poses = posesWithPhotos(this.photos);
      if (!poses.includes(this.comparePose)) {
        this.comparePose = defaultComparePose(this.photos) ?? poses[0] ?? '';
      }
      const pair = this.comparePose ? defaultComparePair(this.photos, this.comparePose) : null;
      this.compareBeforeId = pair?.beforeId ?? '';
      this.compareAfterId = pair?.afterId ?? '';
    },

    // ── Poses ──────────────────────────────────────────────────

    poseName(key: string): string {
      return poseLabel(key);
    },

    setNewPose(key: string): void {
      this.newLabel = key;
      hapticTap();
    },

    /**
     * Poses proposées à l'ajout : + « Profil » (ancienne valeur, sans côté) tant que le
     * compte a des photos « Profil », pour continuer cette série et la comparer.
     */
    get poseOptions(): ReadonlyArray<{ key: string; label: string }> {
      return this.photos.some((p) => poseKey(p.label) === 'side')
        ? [...PHOTO_POSES, { key: 'side', label: poseLabel('side') }]
        : PHOTO_POSES;
    },

    /** Poses qui ont au moins une photo (pastilles de la comparaison et de la galerie). */
    get poses(): string[] {
      return posesWithPhotos(this.photos);
    },

    setComparePose(key: string): void {
      this.comparePose = key;
      this._resetPair();
      hapticTap();
    },

    /** L'image des anciennes photos de Mensurations fait partie des données du compte. */
    get privacyNote(): string {
      return this.photos.some((p) => p.legacy)
        ? 'Tes photos restent sur ton appareil. Seules les anciennes photos de Mensurations suivent ton compte, si tu en as un.'
        : 'Tes photos restent sur ton appareil : aucune n’est envoyée à un serveur.';
    },

    /** Photos de la pose comparée, la plus récente en tête (menus Avant / Après). */
    get compareList(): PhotoEntry[] {
      return photosOfPose(this.photos, this.comparePose).reverse();
    },

    get canCompare(): boolean {
      return this.compareList.length >= 2;
    },

    /** « Ajoute une 2e photo « Profil gauche » pour la comparer. » */
    get compareHint(): string {
      if (this.comparePose === NO_POSE) {
        return 'Donne un type à tes photos « Sans type » pour les comparer.';
      }
      return `Ajoute une 2e photo « ${poseLabel(this.comparePose)} » pour comparer.`;
    },

    setGalleryPose(key: string): void {
      this.galleryPose = key;
      hapticTap();
    },

    /** Galerie : par date de prise de vue, la plus récente en tête, filtrée par pose. */
    get galleryPhotos(): PhotoEntry[] {
      const pose = this.poses.includes(this.galleryPose) ? this.galleryPose : 'all';
      const list =
        pose === 'all' ? this.photos : this.photos.filter((p) => poseKey(p.label) === pose);
      return byTakenAt(list).reverse();
    },

    get galleryAll(): boolean {
      return !this.poses.includes(this.galleryPose);
    },

    isUntyped(p: PhotoEntry): boolean {
      return poseKey(p.label) === NO_POSE;
    },

    /** Légende d'une vignette : « Face · 80,4 kg ». */
    photoCaption(p: PhotoEntry): string {
      const kg = typeof p.bodyweightKg === 'number' && p.bodyweightKg > 0;
      return (
        poseLabel(p.label) + (kg ? ' · ' + String(p.bodyweightKg).replace('.', ',') + ' kg' : '')
      );
    },

    /** Nom accessible du bouton d'une vignette. */
    photoEditLabel(p: PhotoEntry): string {
      return `Modifier la photo du ${this.photoDateLabel(p)} (${poseLabel(p.label)})`;
    },

    destroy(): void {
      for (const entry of this._urlCache.values()) {
        if (entry.state === 'resolved' && entry.url.startsWith('blob:')) {
          URL.revokeObjectURL(entry.url);
        }
      }
      this._urlCache.clear();
      this._clearDrafts();
    },

    photoUrl(p: PhotoEntry): string {
      const cached = this._urlCache.get(p.id);
      if (cached?.state === 'resolved') return cached.url;
      void this._ensureUrl(p);
      return '';
    },

    async _ensureUrl(p: PhotoEntry): Promise<void> {
      if (this._urlCache.has(p.id)) return;
      this._urlCache.set(p.id, { url: '', state: 'pending' });
      try {
        const deps = await getDeps();
        const url = await getPhotoObjectUrl(deps.storage, p);
        if (url) {
          this._urlCache.set(p.id, { url, state: 'resolved' });
        } else {
          this._urlCache.set(p.id, { url: '', state: 'failed' });
        }
        this.photos = [...this.photos];
      } catch (err) {
        console.warn('[photos] ensureUrl failed:', err);
        this._urlCache.set(p.id, { url: '', state: 'failed' });
      }
    },

    photoDateLabel(p: PhotoEntry): string {
      try {
        return new Date(p.takenAt).toLocaleDateString('fr-FR', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        });
      } catch {
        return p.takenAt;
      }
    },

    /**
     * Option des menus (une seule pose à la fois) : « 12 sept. 2026 », avec l'heure
     * quand une autre photo de cette pose est du même jour (« 12 sept. 2026 · 08:15 »).
     */
    photoOptionLabel(p: PhotoEntry): string {
      const day = photoDay(p.takenAt);
      const twin = this.compareList.some((o) => o.id !== p.id && photoDay(o.takenAt) === day);
      if (!twin) return this.photoDateLabel(p);
      const time = new Date(p.takenAt).toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      return `${this.photoDateLabel(p)} · ${time}`;
    },

    comparePhoto(id: string): PhotoEntry | null {
      return this.photos.find((p) => p.id === id) ?? null;
    },

    get beforePhoto(): PhotoEntry | null {
      return this.comparePhoto(this.compareBeforeId);
    },

    get afterPhoto(): PhotoEntry | null {
      return this.comparePhoto(this.compareAfterId);
    },

    get beforeUrl(): string {
      return this.beforePhoto ? this.photoUrl(this.beforePhoto) : '';
    },

    get afterUrl(): string {
      return this.afterPhoto ? this.photoUrl(this.afterPhoto) : '';
    },

    get beforeDate(): string {
      return this.beforePhoto ? this.photoDateLabel(this.beforePhoto) : '';
    },

    get afterDate(): string {
      return this.afterPhoto ? this.photoDateLabel(this.afterPhoto) : '';
    },

    /** « 12 semaines · −3,2 kg » (poids de la photo, sinon pesée proche). */
    get gapLabel(): string {
      const a = this.beforePhoto;
      const b = this.afterPhoto;
      if (!a || !b) return '';
      // Ordre chronologique, quel que soit le choix des menus.
      return a.takenAt <= b.takenAt
        ? photoGapLabel(a, b, this.weights)
        : photoGapLabel(b, a, this.weights);
    },

    get isOverlay(): boolean {
      return this.compareMode === 'overlay';
    },

    setOverlay(): void {
      this.compareMode = 'overlay';
    },

    setSide(): void {
      this.compareMode = 'side';
    },

    /** Photo « avant » rognée à gauche du curseur. */
    get beforeClipStyle(): string {
      return `clip-path: inset(0 ${100 - this.split}% 0 0)`;
    },

    get handleStyle(): string {
      return `left: ${this.split}%`;
    },

    get splitText(): string {
      return `${Math.round(this.split)} % avant`;
    },

    _moveSplit(ev: PointerEvent): void {
      const el = ev.currentTarget as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const next = splitPercent(ev.clientX, r.left, r.width);
      // Petit cran au passage du milieu.
      if ((this.split - 50) * (next - 50) < 0) hapticTap();
      this.split = next;
    },

    splitDown(ev: PointerEvent): void {
      if (ev.button > 0) return;
      this.dragging = true;
      try {
        (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
      } catch {
        /* capture indisponible */
      }
      this._moveSplit(ev);
    },

    splitMove(ev: PointerEvent): void {
      if (this.dragging) this._moveSplit(ev);
    },

    splitUp(): void {
      this.dragging = false;
    },

    /** Clavier (curseur ARIA) : flèches ±5 %, Début / Fin. */
    splitKey(ev: KeyboardEvent): void {
      const steps: Record<string, number> = {
        ArrowLeft: -5,
        ArrowDown: -5,
        ArrowRight: 5,
        ArrowUp: 5,
      };
      if (ev.key in steps) this.split = Math.max(0, Math.min(100, this.split + steps[ev.key]!));
      else if (ev.key === 'Home') this.split = 0;
      else if (ev.key === 'End') this.split = 100;
      else return;
      ev.preventDefault();
    },

    openFullscreen(): void {
      this.fullscreen = true;
      hapticLight();
    },

    closeFullscreen(): void {
      this.fullscreen = false;
    },

    /** Inverse avant et après. */
    swapPair(): void {
      const a = this.compareBeforeId;
      this.compareBeforeId = this.compareAfterId;
      this.compareAfterId = a;
    },

    /** Partage en image (côte à côte, dates et écart) — module chargé au premier partage. */
    async shareCompare(): Promise<void> {
      if (this.sharing || !this.beforeUrl || !this.afterUrl) return;
      this.sharing = true;
      try {
        const { shareCompareImage } = await import('../lib/photo-compare-image');
        const outcome = await shareCompareImage(
          { url: this.beforeUrl, date: this.beforeDate },
          { url: this.afterUrl, date: this.afterDate },
          this.gapLabel,
        );
        if (outcome === 'downloaded') {
          notify('success', 'Image enregistrée ✓');
        }
      } catch (err) {
        console.error('[photos] shareCompare failed:', err);
        notify('error', "Impossible de créer l'image.");
      } finally {
        this.sharing = false;
      }
    },

    // ── Ajout (appareil photo ou galerie) ─────────────────────

    get today(): string {
      return photoDay(new Date().toISOString());
    },

    /** Fichiers choisis (appareil photo : un ; galerie : un ou plusieurs) → feuille de validation. */
    async onPickFiles(ev: Event): Promise<void> {
      const input = ev.target as HTMLInputElement;
      const list = Array.from(input.files ?? []);
      input.value = ''; // même fichier choisissable à nouveau
      await this.prepareDrafts(list);
    },

    async prepareDrafts(list: File[]): Promise<void> {
      if (list.length === 0 || this.adding) return;
      const images = list.filter((f) => isImageFile(f));
      if (images.length < list.length) {
        notify('warning', 'Fichier non reconnu comme image.');
      }
      if (images.length > MAX_PHOTOS_PER_ADD) {
        notify(
          'info',
          `${MAX_PHOTOS_PER_ADD} photos au plus à la fois : les premières sont gardées.`,
        );
      }
      const picked = images.slice(0, MAX_PHOTOS_PER_ADD);
      if (picked.length === 0) return;
      this.adding = true;
      try {
        const now = new Date();
        const found: Array<{ file: File; takenAt: string; exif: boolean }> = [];
        for (const file of picked) {
          const exif = await readPhotoExifDate(file);
          found.push({ file, ...photoTakenAtSource(exif, file.lastModified, now) });
        }
        const sorted = byTakenAt(found);
        const days = sorted.map((f) => photoDay(f.takenAt));
        const labels = suggestPoses(
          this.newLabel,
          days,
          sorted.map((f) => f.exif),
        );
        this._clearDrafts();
        this.drafts = sorted.map(({ file, takenAt }, i) => {
          const id = newId();
          files.set(id, file);
          return {
            id,
            previewUrl: '',
            takenAt,
            day: days[i]!,
            label: labels[i]!,
            weightText: weightText(nearestWeight(this.weights, days[i]!, WEIGHT_PREFILL_DAYS)),
            weightTouched: false,
            error: '',
          };
        });
        hapticLight();
        await this._makePreviews();
      } catch (err) {
        console.error('[photos] prepareDrafts failed:', err);
        notify('error', 'Impossible de lire ces photos.');
      } finally {
        this.adding = false;
      }
    },

    /**
     * Aperçus réduits, un à la fois (une seule grande image décodée en mémoire) ; la
     * feuille est déjà ouverte. Une image illisible est signalée et laissée de côté.
     */
    async _makePreviews(): Promise<void> {
      for (const id of this.drafts.map((d) => d.id)) {
        const file = files.get(id);
        if (!file) continue;
        let url = '';
        let error = '';
        try {
          url = URL.createObjectURL(await makePhotoPreview(file));
        } catch {
          error = isHeic(file) ? HEIC_MESSAGE : UNREADABLE_MESSAGE;
        }
        const d = this._draft(id);
        if (!d) {
          // Photo retirée ou feuille annulée pendant la préparation
          if (url) URL.revokeObjectURL(url);
          continue;
        }
        d.previewUrl = url;
        d.error = error;
      }
    },

    get addSheetOpen(): boolean {
      return this.drafts.length > 0;
    },

    _draft(id: string): PhotoDraft | undefined {
      return this.drafts.find((d) => d.id === id);
    },

    setDraftPose(id: string, key: string): void {
      const d = this._draft(id);
      if (d) d.label = key;
      hapticTap();
    },

    /** Raccourci « Type pour toutes » (import d'anciennes photos d'une même pose). */
    setAllDraftPoses(key: string): void {
      for (const d of this.drafts) d.label = key;
      hapticTap();
    },

    allDraftsAre(key: string): boolean {
      return this.drafts.length > 0 && this.drafts.every((d) => d.label === key);
    },

    setDraftDay(id: string, ev: Event): void {
      const d = this._draft(id);
      if (!d) return;
      d.day = inputValue(ev);
      if (!d.weightTouched && !photoDayIssue(d.day, this.today)) {
        d.weightText = weightText(nearestWeight(this.weights, d.day, WEIGHT_PREFILL_DAYS));
      }
    },

    setDraftWeight(id: string, ev: Event): void {
      const d = this._draft(id);
      if (!d) return;
      d.weightText = inputValue(ev);
      d.weightTouched = true;
    },

    /** Aperçu illisible : HEIC (iPhone) hors Safari, ou fichier abîmé. */
    previewFailed(id: string): void {
      const d = this._draft(id);
      const file = files.get(id);
      if (!d) return;
      d.error = file && isHeic(file) ? HEIC_MESSAGE : UNREADABLE_MESSAGE;
      if (d.previewUrl) URL.revokeObjectURL(d.previewUrl);
      d.previewUrl = '';
    },

    removeDraft(id: string): void {
      const d = this._draft(id);
      if (!d) return;
      if (d.previewUrl) URL.revokeObjectURL(d.previewUrl);
      files.delete(id);
      this.drafts = this.drafts.filter((x) => x.id !== id);
    },

    draftIssue(d: PhotoDraft): string {
      if (d.error) return d.error;
      const dayIssue = photoDayIssue(d.day, this.today);
      if (dayIssue) return dayIssue;
      const kg = weightValue(d.weightText);
      return kg === null ? '' : (bodyweightIssue(kg) ?? '');
    },

    draftTitle(i: number): string {
      return `Photo ${i + 1} sur ${this.drafts.length}`;
    },

    /** Photos qui seront ajoutées (les illisibles sont laissées de côté). */
    get readyDrafts(): PhotoDraft[] {
      return this.drafts.filter((d) => !d.error);
    },

    get canAddDrafts(): boolean {
      return (
        !this.saving &&
        this.readyDrafts.length > 0 &&
        this.readyDrafts.every((d) => !this.draftIssue(d))
      );
    },

    /** « Ajouter 3 photos » */
    get addDraftsLabel(): string {
      if (this.saving) return this.savingText;
      const n = this.readyDrafts.length;
      return n > 1 ? `Ajouter ${n} photos` : 'Ajouter la photo';
    },

    _clearDrafts(): void {
      for (const d of this.drafts) if (d.previewUrl) URL.revokeObjectURL(d.previewUrl);
      files.clear();
      this.drafts = [];
    },

    /** Annuler : rien n'est enregistré. */
    cancelDrafts(): void {
      if (this.saving) return;
      this._clearDrafts();
    },

    /** Compresse et enregistre les photos une à une (une seule image décodée à la fois). */
    async confirmDrafts(): Promise<void> {
      if (!this.canAddDrafts) return;
      const ready = [...this.readyDrafts];
      this.saving = true;
      let added = 0;
      let failed = 0;
      let quota: unknown = null;
      let lastLabel = '';
      try {
        const deps = await getDeps();
        for (const [i, d] of ready.entries()) {
          this.savingText = ready.length > 1 ? `Ajout ${i + 1} / ${ready.length}…` : 'Ajout…';
          const file = files.get(d.id);
          if (!file) continue;
          try {
            const blob = await compressImageFile(file);
            const kg = weightValue(d.weightText);
            const next = await addPhoto(deps.storage, blob, {
              id: d.id,
              takenAt: takenAtForDay(d.day, d.takenAt),
              label: d.label,
              ...(kg !== null && kg > 0 ? { bodyweightKg: kg } : {}),
            });
            this.photos = [...next, ...this.photos.filter((p) => p.legacy)];
            await this._ensureUrl(next.find((p) => p.id === d.id)!);
            added++;
            lastLabel = d.label;
          } catch (err) {
            if (isQuotaError(err)) {
              // Stockage plein : les suivantes échoueraient aussi (inutile de les décoder).
              quota = err;
              break;
            }
            console.error('[photos] ajout impossible :', err);
            failed++;
          }
        }
      } catch (err) {
        console.error('[photos] confirmDrafts failed:', err);
        failed = ready.length - added;
      } finally {
        this.saving = false;
        this.savingText = '';
        this._clearDrafts();
      }
      if (added > 0) {
        // Comparaison sur la pose ajoutée dès qu'elle a de quoi comparer (2 photos).
        if (photosOfPose(this.photos, poseKey(lastLabel)).length >= 2) {
          this.comparePose = poseKey(lastLabel);
        }
        this._resetPair();
        hapticSuccess();
        notify('success', added > 1 ? `${added} photos ajoutées ✓` : 'Photo ajoutée ✓');
      }
      if (quota) {
        notifyWriteFailed(ready.length - added > 1 ? 'tes photos' : 'ta photo', quota);
      } else if (failed > 0) {
        notify(
          'error',
          failed > 1
            ? `Impossible d'ajouter ${failed} photos.`
            : "Impossible d'ajouter cette photo.",
        );
      }
    },

    // ── Modification d'une photo enregistrée ──────────────────

    openEdit(p: PhotoEntry): void {
      const key = poseKey(p.label);
      this.editing = {
        id: p.id,
        legacy: p.legacy === true,
        takenAt: p.takenAt,
        day: photoDay(p.takenAt),
        label: key === NO_POSE ? '' : key,
        weightText: weightText(p.bodyweightKg),
        weightTouched: weightText(p.bodyweightKg) !== '',
        confirmDelete: false,
      };
      hapticLight();
    },

    closeEdit(): void {
      this.editing = null;
    },

    get editPhoto(): PhotoEntry | null {
      return this.editing ? this.comparePhoto(this.editing.id) : null;
    },

    get editUrl(): string {
      return this.editPhoto ? this.photoUrl(this.editPhoto) : '';
    },

    /**
     * Poses proposées à la modification : + « Profil » si la photo l'était à l'ouverture
     * (on peut y revenir après une fausse touche) ou si le compte garde cette série.
     */
    get editPoseOptions(): ReadonlyArray<{ key: string; label: string }> {
      if (poseKey(this.editPhoto?.label) === 'side' || this.editing?.label === 'side') {
        return this.poseOptions.some((o) => o.key === 'side')
          ? this.poseOptions
          : [...PHOTO_POSES, { key: 'side', label: poseLabel('side') }];
      }
      return this.poseOptions;
    },

    setEditPose(key: string): void {
      if (this.editing) this.editing.label = key;
      hapticTap();
    },

    /** Nouveau jour : la pesée la plus proche préremplit le poids s'il n'était pas connu. */
    setEditDay(ev: Event): void {
      const e = this.editing;
      if (!e) return;
      e.day = inputValue(ev);
      if (!e.weightTouched && !photoDayIssue(e.day, this.today)) {
        e.weightText = weightText(nearestWeight(this.weights, e.day, WEIGHT_PREFILL_DAYS));
      }
    },

    setEditWeight(ev: Event): void {
      if (!this.editing) return;
      this.editing.weightText = inputValue(ev);
      this.editing.weightTouched = true;
    },

    /** Photo « Sans type » : une consigne (pas une erreur annoncée dès l'ouverture). */
    get editNeedsPose(): boolean {
      return !!this.editing && !this.editing.label;
    },

    get canSaveEdit(): boolean {
      return !!this.editing && !this.editNeedsPose && this.editIssue === '';
    },

    /** Erreur de saisie (date, poids) ; le type manquant est une consigne à part. */
    get editIssue(): string {
      const e = this.editing;
      if (!e) return '';
      const dayIssue = photoDayIssue(e.day, this.today);
      if (dayIssue) return dayIssue;
      const kg = weightValue(e.weightText);
      return kg === null ? '' : (bodyweightIssue(kg) ?? '');
    },

    async saveEdit(): Promise<void> {
      const e = this.editing;
      if (!e || !this.canSaveEdit) return;
      const patch: PhotoPatch = {
        label: e.label,
        takenAt: takenAtForDay(e.day, e.takenAt),
        bodyweightKg: weightValue(e.weightText),
      };
      try {
        const deps = await getDeps();
        const nowIso = new Date().toISOString();
        if (e.legacy) {
          if (!(await updateLegacyPhoto(deps.storage, e.id, patch, nowIso))) {
            this._photoGone(e.id);
            return;
          }
          this.photos = this.photos.map((p) => {
            if (p.id !== e.id) return p;
            const { bodyweightKg: _w, ...rest } = p;
            void _w;
            return {
              ...rest,
              label: patch.label,
              takenAt: patch.takenAt,
              ...(patch.bodyweightKg != null && patch.bodyweightKg > 0
                ? { bodyweightKg: patch.bodyweightKg }
                : {}),
            };
          });
        } else {
          const next = await updatePhoto(deps.storage, e.id, patch, nowIso);
          if (!next) {
            this._photoGone(e.id);
            return;
          }
          this.photos = [...next, ...this.photos.filter((p) => p.legacy)];
        }
        this.editing = null;
        if (photosOfPose(this.photos, poseKey(patch.label)).length >= 2) {
          this.comparePose = poseKey(patch.label);
        }
        this._resetPair();
        hapticSuccess();
        notify('success', 'Photo modifiée ✓');
      } catch (err) {
        notifyWriteFailed('la modification de la photo', err);
      }
    },

    /** Photo supprimée entre-temps (autre appareil) : rien n'est écrit, on le dit. */
    _photoGone(id: string): void {
      this.editing = null;
      this.photos = this.photos.filter((p) => p.id !== id);
      this._resetPair();
      notify('error', 'Cette photo n’existe plus (supprimée sur un autre appareil ?).');
    },

    /** Deux touches : « Supprimer la photo », puis « Confirmer la suppression ». */
    async deleteEditing(): Promise<void> {
      const e = this.editing;
      if (!e) return;
      if (!e.confirmDelete) {
        e.confirmDelete = true;
        hapticTap();
        return;
      }
      this.editing = null;
      await this.removePhoto(e.id);
    },

    get deleteLabel(): string {
      return this.editing?.confirmDelete ? 'Confirmer la suppression' : 'Supprimer la photo';
    },

    async removePhoto(id: string): Promise<void> {
      const legacy = this.photos.some((p) => p.id === id && p.legacy);
      try {
        const deps = await getDeps();
        if (legacy) {
          await deleteLegacyPhoto(deps.storage, id);
          this.photos = this.photos.filter((p) => p.id !== id);
        } else {
          const next = await deletePhotoLib(deps.storage, id);
          this.photos = [...next, ...this.photos.filter((p) => p.legacy)];
        }
        const cached = this._urlCache.get(id);
        if (cached?.state === 'resolved' && cached.url.startsWith('blob:')) {
          URL.revokeObjectURL(cached.url);
        }
        this._urlCache.delete(id);
        // Paire choisie à la main gardée, sauf si la photo supprimée en faisait partie
        // (ou si sa pose n'a plus de photo).
        if (
          id === this.compareBeforeId ||
          id === this.compareAfterId ||
          !this.poses.includes(this.comparePose)
        ) {
          this._resetPair();
        }
        hapticLight();
      } catch (err) {
        notifyWriteFailed('la suppression de la photo', err);
      }
    },
  };
}
