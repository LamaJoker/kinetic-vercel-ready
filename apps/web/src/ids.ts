/**
 * Générateur d'identifiants de l'app (racine de composition, comme deps.ts).
 *
 * Une seule instance, partagée par `getDeps().idGen` et par les pages qui ont besoin d'un
 * identifiant de façon synchrone (saisie d'une série, brouillons de photos) : les pages
 * n'instancient plus d'adaptateur elles-mêmes (audit QA-12).
 */
import type { IdGeneratorPort } from '@kinetic/core';
import { UuidGenerator } from '@kinetic/adapters-web';

export const appIdGen: IdGeneratorPort = new UuidGenerator();

export function newId(): string {
  return appIdGen.newId();
}
