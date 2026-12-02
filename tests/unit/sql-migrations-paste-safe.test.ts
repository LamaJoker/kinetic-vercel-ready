/**
 * Les migrations sont appliquées par copier-coller dans l'éditeur SQL de Supabase.
 * Un caractère invisible écrit tel quel (U+200B, U+2028, U+FEFF…) peut y être supprimé
 * ou transformé : la migration 012 a ainsi produit « invalid regular expression:
 * invalid character range » en production. Ces caractères doivent être écrits en
 * échappement (\u200B) dans le SQL.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(__dirname, '../../supabase/migrations');
// C1, formats invisibles, séparateurs de ligne/paragraphe Unicode, BOM.
const FRAGILE = /[\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/u;

describe('migrations SQL : sûres au copier-coller', () => {
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql'))) {
    it(`${name} ne contient aucun caractère invisible littéral`, () => {
      const lines = readFileSync(join(dir, name), 'utf8').split('\n');
      const bad = lines.flatMap((l, i) =>
        FRAGILE.test(l)
          ? [
              `ligne ${i + 1} : ${[...l]
                .filter((c) => FRAGILE.test(c))
                .map((c) => 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0'))
                .join(' ')}`,
            ]
          : [],
      );
      expect(bad).toEqual([]);
    });
  }
});
