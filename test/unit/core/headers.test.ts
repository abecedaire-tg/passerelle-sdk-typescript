import { describe, expect, it } from 'vitest';
import { parseRateLimit, parseRetryAfter, parseWarnings } from '../../../src/core/headers';

const NOW = 1_700_000_000_000;

describe('parseRetryAfter', () => {
  it('lit Retry-After en secondes (forme observée sur un 429 : 60)', () => {
    expect(parseRetryAfter({ 'retry-after': '60' }, NOW)).toBe(60_000);
    expect(parseRetryAfter({ 'retry-after': '2' }, NOW)).toBe(2000);
  });

  it('lit Retry-After en date HTTP', () => {
    const date = new Date(NOW + 5000).toUTCString();
    expect(parseRetryAfter({ 'retry-after': date }, NOW)).toBe(5000);
  });

  it('Retry-After illisible : repli sur X-RateLimit-Reset', () => {
    expect(parseRetryAfter({ 'retry-after': 'bientôt', 'x-ratelimit-reset': '3' }, NOW)).toBe(3000);
  });

  it('X-RateLimit-Reset est un nombre de secondes restantes', () => {
    expect(parseRetryAfter({ 'x-ratelimit-reset': '10' }, NOW)).toBe(10_000);
  });

  it('plafonne à 60 s et ne descend jamais sous 0', () => {
    expect(parseRetryAfter({ 'retry-after': '3600' }, NOW)).toBe(60_000);
    expect(parseRetryAfter({ 'x-ratelimit-reset': '3600' }, NOW)).toBe(60_000);
    expect(parseRetryAfter({ 'retry-after': '-5' }, NOW)).toBe(0);
  });

  it('aucun en-tête exploitable : undefined', () => {
    expect(parseRetryAfter({}, NOW)).toBeUndefined();
    expect(parseRetryAfter({ 'x-ratelimit-reset': '  ' }, NOW)).toBeUndefined();
    expect(parseRetryAfter({ 'x-ratelimit-reset': 'abc' }, NOW)).toBeUndefined();
  });
});

describe('parseRateLimit', () => {
  it('lit les trois en-têtes, le reset étant en secondes restantes', () => {
    expect(
      parseRateLimit(
        { 'x-ratelimit-limit': '100', 'x-ratelimit-remaining': '7', 'x-ratelimit-reset': '30' },
        NOW,
      ),
    ).toEqual({ limit: 100, remaining: 7, resetAt: new Date(NOW + 30_000).toISOString() });
  });

  it('un 429 observé ne porte que Retry-After : tout reste indéfini', () => {
    expect(parseRateLimit({ 'retry-after': '60' }, NOW)).toEqual({
      limit: undefined,
      remaining: undefined,
      resetAt: undefined,
    });
  });

  it('valeur hors limites : resetAt indéfini', () => {
    expect(parseRateLimit({ 'x-ratelimit-reset': '1e20' }, NOW).resetAt).toBeUndefined();
  });
});

describe('parseWarnings', () => {
  it('garde le texte entier, virgules comprises', () => {
    expect(
      parseWarnings({ 'passerelle-warning': ' Utilisez la clé sandbox, pas sandbox: true ' }),
    ).toEqual(['Utilisez la clé sandbox, pas sandbox: true']);
  });

  it('absent ou vide : aucun avertissement', () => {
    expect(parseWarnings({})).toEqual([]);
    expect(parseWarnings({ 'passerelle-warning': '  ' })).toEqual([]);
  });
});
