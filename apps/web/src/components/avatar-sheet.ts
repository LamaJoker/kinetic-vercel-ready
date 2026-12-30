/**
 * Profil › photo de profil : la choisir ou la prendre, la cadrer dans le rond, la changer, la
 * retirer. Ouverte en touchant l'avatar (événement `avatar-open`). La photo cadrée est gardée avec
 * les autres données (STORAGE_KEYS.AVATAR) : sauvegardes, synchro du compte, « Effacer mes données ».
 */
import Alpine from 'alpinejs';
import { STORAGE_KEYS } from '@kinetic/core';
import { getDeps } from '../deps';
import { asAvatarPhoto, type AvatarPhoto } from '../lib/avatar';
import type { Crop } from '../lib/avatar-crop';
import { hapticSuccess } from '../lib/haptics';
import { notify } from '../lib/notify';
import { notifyWriteFailed } from '../lib/write-errors';

type Tools = typeof import('../lib/avatar-crop');

export function avatarSheet() {
  let tools: Tools | null = null;
  let image: HTMLImageElement | null = null;
  /** Doigts posés sur la photo, et leur dernière place dans le cadre (−0,5 à 0,5). */
  const fingers = new Map<number, [number, number]>();

  const at = (e: { clientX: number; clientY: number; currentTarget: EventTarget | null }) => {
    const box = (e.currentTarget as Element).getBoundingClientRect();
    return [(e.clientX - box.left) / box.width - 0.5, (e.clientY - box.top) / box.height - 0.5] as [
      number,
      number,
    ];
  };
  const natural = () => ({ width: image!.naturalWidth, height: image!.naturalHeight });

  return {
    open: false,
    /** Photo en cours de lecture ou d'enregistrement. */
    busy: false,
    error: '',
    /** Photo à cadrer ; '' : choix de la photo. */
    picture: '',
    crop: { x: 0.5, y: 0.5, zoom: 1 } as Crop,
    /** Place de la photo dans le cadre. */
    place: '',

    show(): void {
      this.error = '';
      this.open = true;
    },
    close(): void {
      this.open = false;
      this._drop();
    },

    async pick(e: Event): Promise<void> {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      if (!file || this.busy) return;
      this.busy = true;
      this.error = '';
      try {
        tools = await import('../lib/avatar-crop');
        const next = await tools.openPicture(file);
        this._drop();
        image = next;
        this._set({ x: 0.5, y: 0.5, zoom: 1 });
        this.picture = next.src;
      } catch {
        this.error =
          'Photo illisible ici. Essaie une autre photo, ou enregistre celle-ci en JPEG dans ta galerie.';
      } finally {
        this.busy = false;
        input.value = ''; // la même photo peut être choisie de nouveau
      }
    },

    // ── Cadrer ──
    _set(crop: Crop): void {
      this.crop = tools!.clampCrop(crop, natural());
      this.place = tools!.cropStyle(this.crop, natural());
    },
    grab(e: PointerEvent): void {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, at(e));
    },
    drag(e: PointerEvent): void {
      const before = fingers.get(e.pointerId);
      if (!before) return;
      const now = at(e);
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      fingers.set(e.pointerId, now);
      const [dx, dy] = [now[0] - before[0], now[1] - before[1]];
      // Deux doigts : chacun déplace pour moitié, leur écart zoome autour de leur milieu.
      let crop = tools!.panCrop(this.crop, natural(), other ? dx / 2 : dx, other ? dy / 2 : dy);
      if (other) {
        const gap = (p: [number, number]) => Math.hypot(p[0] - other[0], p[1] - other[1]);
        const [px, py] = [(now[0] + other[0]) / 2, (now[1] + other[1]) / 2];
        const zoom = (crop.zoom * gap(now)) / Math.max(gap(before), 0.05);
        crop = tools!.zoomCrop(crop, natural(), zoom, px, py);
      }
      this._set(crop);
    },
    release(e: PointerEvent): void {
      fingers.delete(e.pointerId);
    },
    wheel(e: WheelEvent): void {
      const [px, py] = at(e);
      this._set(
        tools!.zoomCrop(this.crop, natural(), this.crop.zoom * Math.exp(-e.deltaY / 400), px, py),
      );
    },
    zoomTo(e: Event): void {
      const zoom = Number((e.target as HTMLInputElement).value);
      this._set(tools!.zoomCrop(this.crop, natural(), zoom));
    },
    /** Clavier : les flèches déplacent la photo. */
    nudge(e: KeyboardEvent): void {
      const [dx, dy] =
        { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ??
        [];
      if (dx === undefined || dy === undefined) return;
      e.preventDefault();
      this._set(tools!.panCrop(this.crop, natural(), dx * 0.05, dy * 0.05));
    },
    /** Retour au choix de la photo. */
    back(): void {
      this._drop();
    },
    _drop(): void {
      if (image) URL.revokeObjectURL(image.src);
      image = null;
      this.picture = '';
      fingers.clear();
    },

    // ── Enregistrer ──
    async save(): Promise<void> {
      if (!image || !tools) return;
      if (await this._write({ src: tools.cropPicture(image, this.crop) })) {
        hapticSuccess();
        notify('success', 'Photo de profil enregistrée.');
        this.close();
      }
    },
    async remove(): Promise<void> {
      if (await this._write({ src: '' })) {
        notify('success', 'Photo de profil retirée.');
        this.close();
      }
    },
    async _write(change: Partial<AvatarPhoto>): Promise<boolean> {
      if (this.busy) return false;
      this.busy = true;
      try {
        const { storage } = await getDeps();
        const now = asAvatarPhoto(await storage.get<unknown>(STORAGE_KEYS.AVATAR));
        await storage.set<AvatarPhoto>(STORAGE_KEYS.AVATAR, {
          src: now?.src ?? '',
          shared: now?.shared ?? false,
          ...change,
          at: new Date().toISOString(),
        });
        await (Alpine.store('auth') as { loadProfile(): Promise<void> }).loadProfile();
        return true;
      } catch (err) {
        notifyWriteFailed('ta photo', err);
        return false;
      } finally {
        this.busy = false;
      }
    },

    destroy(): void {
      this._drop();
    },
  };
}
