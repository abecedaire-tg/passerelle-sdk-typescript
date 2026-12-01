import { describe, expect, it } from 'vitest';
import {
  checkMaxAmount,
  countDecimals,
  isPlainObject,
  shouldValidate,
} from '../../../src/core/validation';

describe('countDecimals', () => {
  it.each([
    [1000, 0],
    [1000.5, 1],
    [0.01, 2],
    [1000.005, 3],
    [1e-7, 7],
    [1.5e-7, 8],
    [1e21, 0],
    [0.1 + 0.2, 17],
  ])('%d : %i décimale(s)', (value, expected) => {
    expect(countDecimals(value)).toBe(expected);
  });
});

describe('isPlainObject', () => {
  it('objet simple uniquement', () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject('x')).toBe(false);
  });
});

describe('shouldValidate', () => {
  it('option d appel prioritaire sur le client', () => {
    expect(shouldValidate({ validation: true }, undefined)).toBe(true);
    expect(shouldValidate({ validation: true }, { validation: false })).toBe(false);
    expect(shouldValidate({ validation: false }, {})).toBe(false);
    expect(shouldValidate({ validation: false }, { validation: true })).toBe(true);
  });
});

describe('checkMaxAmount', () => {
  it('1e12 refusé (l API répond 500), juste en dessous accepté', () => {
    const refused: { field: string; message: string }[] = [];
    checkMaxAmount(refused, 'amount', 1e12);
    expect(refused.map((i) => i.field)).toEqual(['amount']);

    const accepted: { field: string; message: string }[] = [];
    checkMaxAmount(accepted, 'amount', 999999999999.99);
    checkMaxAmount(accepted, 'amount', 'texte');
    expect(accepted).toEqual([]);
  });
});
