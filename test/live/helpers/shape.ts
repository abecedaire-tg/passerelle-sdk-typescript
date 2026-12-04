import { expect } from 'vitest';

/**
 * Descripteurs de forme sans dépendance. Un écart de champ, de type ou de valeur d'enum fait
 * échouer le test. Un champ inconnu n'échoue pas (l'API peut en ajouter) : il est signalé.
 * Les messages ne contiennent jamais de valeur reçue, sauf pour les enums.
 */

export interface Context {
  readonly problems: string[];
  readonly unknown: string[];
}

export interface Check {
  (value: unknown, path: string, ctx: Context): void;
  readonly optional?: boolean;
}

function kind(value: unknown): string {
  if (value === null) return 'null';
  return Array.isArray(value) ? 'tableau' : typeof value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function typed(expected: string, test: (value: unknown) => boolean): Check {
  return (value, path, ctx) => {
    if (!test(value)) ctx.problems.push(`${path} : ${expected} attendu, reçu ${kind(value)}`);
  };
}

export const str: Check = typed('chaîne', (v) => typeof v === 'string');
export const num: Check = typed('nombre', (v) => typeof v === 'number' && Number.isFinite(v));
export const bool: Check = typed('booléen', (v) => typeof v === 'boolean');
export const iso: Check = typed(
  'date ISO 8601',
  (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v)),
);
export const digits14: Check = typed(
  'code à 14 chiffres',
  (v) => typeof v === 'string' && /^\d{14}$/.test(v),
);
export const record: Check = typed('objet', isRecord);
export const anything: Check = () => undefined;

export function literal(expected: string | number | boolean | null): Check {
  return (value, path, ctx) => {
    if (value !== expected) ctx.problems.push(`${path} : valeur ${String(expected)} attendue`);
  };
}

export function oneOf(...allowed: readonly string[]): Check {
  return (value, path, ctx) => {
    if (typeof value !== 'string' || !allowed.includes(value)) {
      const received = typeof value === 'string' ? value : kind(value);
      ctx.problems.push(
        `${path} : une valeur parmi ${allowed.join(', ')} attendue, reçu ${received}`,
      );
    }
  };
}

export function nullable(check: Check): Check {
  return (value, path, ctx) => {
    if (value !== null) check(value, path, ctx);
  };
}

/** Le champ peut être absent. S'il est présent, il doit respecter `check`. */
export function optional(check: Check): Check {
  const wrapped = (value: unknown, path: string, ctx: Context): void => {
    if (value !== undefined) check(value, path, ctx);
  };
  return Object.assign(wrapped, { optional: true });
}

export function array(item: Check): Check {
  return (value, path, ctx) => {
    if (!Array.isArray(value)) {
      ctx.problems.push(`${path} : tableau attendu, reçu ${kind(value)}`);
      return;
    }
    (value as unknown[]).forEach((element, index) => {
      item(element, `${path}[${String(index)}]`, ctx);
    });
  };
}

export function object(fields: Readonly<Record<string, Check>>): Check {
  const known = Object.keys(fields);
  return (value, path, ctx) => {
    if (!isRecord(value)) {
      ctx.problems.push(`${path} : objet attendu, reçu ${kind(value)}`);
      return;
    }
    for (const [key, check] of Object.entries(fields)) {
      if (!(key in value)) {
        if (check.optional !== true) ctx.problems.push(`${path}.${key} : champ absent`);
        continue;
      }
      check(value[key], `${path}.${key}`, ctx);
    }
    for (const key of Object.keys(value)) {
      if (!known.includes(key)) ctx.unknown.push(`${path}.${key}`);
    }
  };
}

/** Vérifie `value` contre `check`. Échoue sur un écart, avertit sur un champ inconnu. */
export function report(name: string, value: unknown, check: Check): void {
  const ctx: Context = { problems: [], unknown: [] };
  check(value, name, ctx);
  expect(ctx.problems, `${name} : écarts avec les types du SDK`).toEqual([]);
  if (ctx.unknown.length > 0) {
    console.warn(`[dérive] champs inconnus du SDK : ${ctx.unknown.join(', ')}`);
  }
}
