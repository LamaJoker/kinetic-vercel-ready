import { describe, it, expect } from 'vitest';
import { normalizeEmailCode, emailCodeError } from '../../apps/web/src/lib/email-code';

describe('normalizeEmailCode', () => {
  it('garde les chiffres, ignore espaces et tirets collés depuis le mail', () => {
    expect(normalizeEmailCode('123456')).toBe('123456');
    expect(normalizeEmailCode(' 123 456 ')).toBe('123456');
    expect(normalizeEmailCode('123-456')).toBe('123456');
    expect(normalizeEmailCode('12345678')).toBe('12345678');
  });
  it('refuse trop court, trop long ou non numérique', () => {
    expect(normalizeEmailCode('12345')).toBeNull();
    expect(normalizeEmailCode('12345678901')).toBeNull();
    expect(normalizeEmailCode('12a456')).toBeNull();
    expect(normalizeEmailCode('')).toBeNull();
  });
});

describe('emailCodeError', () => {
  it('traduit code expiré / invalide et trop de tentatives', () => {
    expect(emailCodeError('Token has expired or is invalid')).toMatch(/^Code incorrect ou expiré/);
    expect(emailCodeError('Email rate limit exceeded')).toBe(
      'Trop de tentatives. Attends un moment.',
    );
  });
  it('garde un autre message, ou un message par défaut', () => {
    expect(emailCodeError('Réseau indisponible')).toBe('Réseau indisponible');
    expect(emailCodeError('')).toBe('Connexion impossible. Réessaie.');
  });
});
