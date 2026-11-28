import { describe, expect, it } from 'vitest';
import { detectKeyEnvironment, isValidApiKeyFormat } from '../../../src/core/key';

describe('detectKeyEnvironment', () => {
  it('sk_sandbox_ désigne la sandbox', () => {
    expect(detectKeyEnvironment('sk_sandbox_abc')).toBe('sandbox');
  });

  it('sk_test_ est une clé de PRODUCTION (piège documenté)', () => {
    expect(detectKeyEnvironment('sk_test_abc')).toBe('production');
  });

  it('sk_ désigne la production', () => {
    expect(detectKeyEnvironment('sk_abc')).toBe('production');
  });
});

describe('isValidApiKeyFormat', () => {
  it.each(['sk_abc', 'sk_sandbox_abc', 'sk_test_abc', 'sk_a-b+c='])('accepte %s', (key) => {
    expect(isValidApiKeyFormat(key)).toBe(true);
  });

  it.each(['', 'sk_', 'pk_abc', 'Bearer sk_abc', 'sk_ab c', ' sk_abc'])('refuse "%s"', (key) => {
    expect(isValidApiKeyFormat(key)).toBe(false);
  });
});
