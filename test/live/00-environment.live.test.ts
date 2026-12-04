import { describe, expect, it } from 'vitest';
import { hasProduction, hasSandbox } from './helpers/live';

describe('environnement de test:live', () => {
  it('une clé sandbox est définie', () => {
    expect(
      hasSandbox,
      'Définissez PASSERELLE_API_KEY (clé sk_sandbox_...) dans .env : test:live appelle la vraie API en sandbox.',
    ).toBe(true);
  });

  it.skipIf(hasProduction)('clé de production absente : les lectures seules sont ignorées', () => {
    console.warn(
      'PASSERELLE_PROD_KEY absente : transactions, règlements, profil et santé ne sont pas vérifiés.',
    );
  });
});
