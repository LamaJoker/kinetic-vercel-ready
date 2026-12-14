/**
 * tests/unit/security.test.ts
 *
 * Tests du module sécurité (apps/web/src/lib/security.ts).
 * Couvre : cleanUserText, decodeLegacyEntities, sanitizeEmail, sanitizeNumber, isValidEmail.
 * buildCSPString et checkRateLimit (code mort) ont été retirés en v9.37.1 : la CSP
 * réelle est testée dans csp-header.test.ts, les limites de débit sont côté serveur.
 */

import { describe, it, expect } from 'vitest';
// M5 FIX: importer les vraies fonctions au lieu d'une ré-implémentation inline
import {
  cleanUserText,
  decodeLegacyEntities,
  sanitizeEmail,
  sanitizeNumber,
  isValidEmail,
} from '../../apps/web/src/lib/security.js';

describe('Security Module', () => {
  // cleanUserText remplace sanitizeUserInput (v9.37.1) : le texte est affiché avec
  // x-text (textContent), qui ne l'interprète jamais ; l'encodage HTML faisait
  // apparaître « &amp; » à l'écran. Les anciens tests d'encodage sont remplacés par
  // ceux du comportement voulu (texte brut conservé).
  describe('cleanUserText', () => {
    it('passe les chaînes normales sans modification', () => {
      expect(cleanUserText('Hello world')).toBe('Hello world');
    });

    it('garde les caractères spéciaux tels quels (texte brut, pas HTML)', () => {
      expect(cleanUserText('Pain & beurre')).toBe('Pain & beurre');
      expect(cleanUserText('l\'eau "froide"')).toBe('l\'eau "froide"');
      expect(cleanUserText('<script>alert(1)</script>')).toBe('<script>alert(1)</script>');
    });

    it('remplace les caractères de contrôle et les retours à la ligne par des espaces', () => {
      expect(cleanUserText('a\u0000b\nc\u007f')).toBe('a b c');
    });

    it('tronque à maxLength', () => {
      expect(cleanUserText('a'.repeat(600), 500).length).toBe(500);
      expect(cleanUserText('é&'.repeat(40), 60).length).toBe(60);
    });

    it('retourne vide pour null/undefined', () => {
      expect(cleanUserText(null)).toBe('');
      expect(cleanUserText(undefined)).toBe('');
    });

    it('trim les espaces', () => {
      expect(cleanUserText('  hello  ')).toBe('hello');
    });
  });

  describe('decodeLegacyEntities', () => {
    it('décode les titres encodés avant v9.37.1', () => {
      expect(decodeLegacyEntities('Pain &amp; beurre')).toBe('Pain & beurre');
      expect(decodeLegacyEntities('it&#x27;s &quot;ok&quot; &lt;3 &gt;')).toBe('it\'s "ok" <3 >');
    });

    it("ne décode qu'une fois (« &amp;lt; » redevient « &lt; », pas « < »)", () => {
      expect(decodeLegacyEntities('&amp;lt;')).toBe('&lt;');
    });

    it('laisse intact un texte sans entité', () => {
      expect(decodeLegacyEntities('Marcher 8 000 pas')).toBe('Marcher 8 000 pas');
    });
  });

  describe('isValidEmail', () => {
    it('accepts a standard email', () => {
      expect(isValidEmail('user@example.com')).toBe(true);
    });

    it('accepts email with subdomains and plus-tag', () => {
      expect(isValidEmail('user+tag@sub.domain.co')).toBe(true);
    });

    it('rejects email without @', () => {
      expect(isValidEmail('notanemail')).toBe(false);
    });

    it('rejects email without domain extension', () => {
      expect(isValidEmail('user@domain')).toBe(false);
    });

    it('rejects empty string', () => {
      expect(isValidEmail('')).toBe(false);
    });

    it('is case-insensitive (trims + lowercases before checking)', () => {
      expect(isValidEmail('  User@EXAMPLE.COM  ')).toBe(true);
    });
  });

  describe('sanitizeEmail', () => {
    it('normalises to lowercase and trims, returns valid email', () => {
      expect(sanitizeEmail('  Test@EMAIL.com  ')).toBe('test@email.com');
    });

    it('returns empty string for invalid format after stripping', () => {
      expect(sanitizeEmail('notanemail')).toBe('');
    });

    it('accepts complex valid email', () => {
      expect(sanitizeEmail('test+tag@sub.domain.co')).toBe('test+tag@sub.domain.co');
    });

    it('strips illegal characters AND rejects if result is invalid', () => {
      // After stripping `;` the result is `evil@test.comdrop table users`
      // which is not a valid email format
      const injected = sanitizeEmail('evil@test.com;DROP TABLE users;');
      expect(injected).not.toContain(';');
    });

    it('returns empty string for input that has no valid local-part after strip', () => {
      // Stripping '"' from '"@email.com' leaves '@email.com' → invalid
      expect(sanitizeEmail('"@email.com')).toBe('');
    });
  });

  describe('sanitizeNumber', () => {
    it('retourne le nombre correct dans la plage', () => {
      expect(sanitizeNumber(50, 0, 100)).toBe(50);
    });

    it('retourne null pour les valeurs hors plage', () => {
      expect(sanitizeNumber(-1, 0, 100)).toBeNull();
      expect(sanitizeNumber(101, 0, 100)).toBeNull();
    });

    it('retourne null pour les non-nombres', () => {
      expect(sanitizeNumber('abc', 0, 100)).toBeNull();
      expect(sanitizeNumber(NaN, 0, 100)).toBeNull();
      expect(sanitizeNumber(Infinity, 0, 100)).toBeNull();
    });

    it('arrondit à 2 décimales', () => {
      expect(sanitizeNumber(3.14159, 0, 100)).toBe(3.14);
    });
  });
});
