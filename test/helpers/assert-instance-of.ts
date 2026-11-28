import { expect } from 'vitest';

/**
 * Vérifie l'instance au runtime et réduit le type pour la suite du test.
 */
export function assertInstanceOf<T>(
  value: unknown,
  ctor: abstract new (...args: never[]) => T,
): asserts value is T {
  expect(value).toBeInstanceOf(ctor);
}
