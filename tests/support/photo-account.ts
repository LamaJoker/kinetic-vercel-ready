/**
 * Compte de l'appareil réduit à sa photo de profil, pour les tests des pages Amis : même contrat
 * que stores/auth.ts (`photo`, `photoShared`, `setPhoto`), testé avec le vrai store par
 * tests/unit/friends-photo.test.ts. `record` est ce que lirait le stockage (STORAGE_KEYS.AVATAR).
 */
export class PhotoAccount {
  photo = '';
  photoShared = false;
  record: { src: string; at: string; shared: boolean } | null = null;
  private last = 0;

  async loadProfile(): Promise<void> {
    this.photo = this.record?.src ?? '';
    this.photoShared = this.record?.shared ?? false;
  }

  async setPhoto(change: { src?: string; shared?: boolean }): Promise<void> {
    this.last = Math.max(Date.now(), this.last + 1);
    const at = new Date(this.last).toISOString();
    this.record = { src: this.photo, shared: this.photoShared, ...change, at };
    await this.loadProfile();
  }

  reset(): void {
    Object.assign(this, { photo: '', photoShared: false, record: null });
  }
}

/** Petit JPEG (256 × 256) : le début suffit, seul l'en-tête est lu. */
export const SMALL_JPEG = `data:image/jpeg;base64,${Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0, 3,
]).toString('base64')}`;
