import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatUuidV4,
  generateIdempotencyKey,
  isValidIdempotencyKey,
} from '../../../src/core/idempotency';

const SDK_KEY = /^sdk_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isValidIdempotencyKey', () => {
  it.each(['commande-1234', 'order-42-attempt-1', 'a', 'x'.repeat(255), 'k_~!#$%&*+.'])(
    'accepte %s',
    (key) => {
      expect(isValidIdempotencyKey(key)).toBe(true);
    },
  );

  it.each(['', 'avec espace', 'x'.repeat(256), 'tab\tulation', 'accentué', 42, undefined])(
    'refuse %s',
    (key) => {
      expect(isValidIdempotencyKey(key)).toBe(false);
    },
  );
});

describe('formatUuidV4', () => {
  it('pose la version 4 et la variante RFC 4122', () => {
    expect(formatUuidV4(new Uint8Array(16).fill(0xff))).toBe(
      'ffffffff-ffff-4fff-bfff-ffffffffffff',
    );
    expect(formatUuidV4(new Uint8Array(16))).toBe('00000000-0000-4000-8000-000000000000');
  });
});

describe('generateIdempotencyKey', () => {
  it('produit des clés sdk_<uuid v4> distinctes et valides', async () => {
    const first = await generateIdempotencyKey();
    const second = await generateIdempotencyKey();
    expect(first).toMatch(SDK_KEY);
    expect(second).not.toBe(first);
    expect(isValidIdempotencyKey(first)).toBe(true);
  });

  it('utilise Web Crypto quand il est présent', async () => {
    const getRandomValues = vi.fn((array: Uint8Array) => array.fill(0xab));
    vi.stubGlobal('crypto', { getRandomValues });
    expect(await generateIdempotencyKey()).toBe('sdk_abababab-abab-4bab-abab-abababababab');
    expect(getRandomValues).toHaveBeenCalledOnce();
  });

  it('se rabat sur node:crypto sans Web Crypto (Node 14 à 18)', async () => {
    vi.stubGlobal('crypto', undefined);
    expect(await generateIdempotencyKey()).toMatch(SDK_KEY);
  });
});
