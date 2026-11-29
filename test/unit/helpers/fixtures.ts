import { readFileSync } from 'node:fs';

/** Fixture JSON de test/fixtures, copiée à l'identique de la documentation. */
export function loadFixture(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../../fixtures/${name}.json`, import.meta.url), 'utf8'),
  ) as unknown;
}
