import { describe, expect, it } from 'vitest';
import { PasserelleError } from '../../../src/core/error-base';
import {
  shouldApplyPaymentUpdate,
  shouldApplySubscriptionUpdate,
} from '../../../src/webhooks/index';
import type {
  PaymentUpdateReason,
  PaymentUpdateState,
  SubscriptionUpdateState,
} from '../../../src/webhooks/index';
import type { PaymentStatus } from '../../../src/types/payment';
import type { SubscriptionStatus } from '../../../src/types/subscription';

const BASE = Date.UTC(2026, 9, 1, 10, 0, 0);
const iso = (offsetMs: number): string => new Date(BASE + offsetMs).toISOString();

function pay(status: PaymentStatus, offsetMs: number, reference = 'pay_1'): PaymentUpdateState {
  return Object.freeze({
    reference,
    status,
    isFinal: status !== 'pending',
    updatedAt: iso(offsetMs),
  });
}

function sub(
  status: SubscriptionStatus,
  offsetMs: number,
  reference = 'sub_1',
): SubscriptionUpdateState {
  return Object.freeze({ reference, status, updatedAt: iso(offsetMs) });
}

const STATUSES: readonly PaymentStatus[] = ['pending', 'succeeded', 'failed', 'expired'];
const SUB_STATUSES: readonly SubscriptionStatus[] = ['pending', 'active', 'completed', 'cancelled'];
type Relation = 'older' | 'equal' | 'newer';
const RELATIONS: readonly Relation[] = ['older', 'equal', 'newer'];
const CURRENT_AT = 1000;
const OFFSETS: Record<Relation, number> = { older: 0, equal: 1000, newer: 2000 };

/** Table attendue, écrite à la main et indépendante de l'implémentation. */
function expectedPayment(
  current: PaymentStatus,
  incoming: PaymentStatus,
  relation: Relation,
): { apply: boolean; reason: PaymentUpdateReason } {
  const byTime =
    relation === 'newer'
      ? { apply: true, reason: 'newer' as const }
      : { apply: false, reason: 'stale' as const };
  switch (current) {
    case 'succeeded':
      return { apply: false, reason: 'terminal' };
    case 'failed':
    case 'expired':
      if (incoming === 'succeeded') return { apply: true, reason: 'late_success' };
      if (incoming === 'pending') return { apply: false, reason: 'regression' };
      return byTime;
    case 'pending':
      return incoming === 'pending' ? byTime : { apply: true, reason: 'newer' };
  }
}

describe('shouldApplyPaymentUpdate', () => {
  it('1. état connu absent : initial', () => {
    expect(shouldApplyPaymentUpdate(undefined, pay('pending', 0))).toEqual({
      apply: true,
      reason: 'initial',
    });
    expect(shouldApplyPaymentUpdate(null, pay('failed', 0))).toEqual({
      apply: true,
      reason: 'initial',
    });
  });

  it('2. références différentes : lève, même si current est absent des autres règles', () => {
    expect(() =>
      shouldApplyPaymentUpdate(pay('pending', 0, 'pay_a'), pay('failed', 5, 'pay_b')),
    ).toThrow(PasserelleError);
    expect(() =>
      shouldApplyPaymentUpdate(pay('succeeded', 0, 'pay_a'), pay('succeeded', 5, 'pay_b')),
    ).toThrow(/Références différentes/);
  });

  it('3. succeeded est terminal, même face à un updatedAt postérieur', () => {
    expect(shouldApplyPaymentUpdate(pay('succeeded', 0), pay('failed', 9000))).toEqual({
      apply: false,
      reason: 'terminal',
    });
  });

  it('4. succès tardif : appliqué même avec un updatedAt antérieur', () => {
    expect(shouldApplyPaymentUpdate(pay('failed', 5000), pay('succeeded', 1000))).toEqual({
      apply: true,
      reason: 'late_success',
    });
    expect(shouldApplyPaymentUpdate(pay('expired', 5000), pay('succeeded', 5000))).toEqual({
      apply: true,
      reason: 'late_success',
    });
  });

  it('5. un pending ne remplace jamais un état final', () => {
    expect(shouldApplyPaymentUpdate(pay('failed', 0), pay('pending', 9000))).toEqual({
      apply: false,
      reason: 'regression',
    });
  });

  it('6 et 7. départage par updatedAt', () => {
    expect(shouldApplyPaymentUpdate(pay('pending', 0), pay('pending', 1))).toEqual({
      apply: true,
      reason: 'newer',
    });
    expect(shouldApplyPaymentUpdate(pay('pending', 5), pay('pending', 5))).toEqual({
      apply: false,
      reason: 'stale',
    });
  });

  it('updatedAt illisible : lève, uniquement quand la date est nécessaire', () => {
    const broken: PaymentUpdateState = { ...pay('pending', 0), updatedAt: 'hier' };
    expect(() => shouldApplyPaymentUpdate(pay('pending', 0), broken)).toThrow(/ISO 8601/);
    expect(() => shouldApplyPaymentUpdate(broken, pay('pending', 5))).toThrow(/ISO 8601/);
    // Les règles 1 à 5 tranchent sans lire la date.
    expect(shouldApplyPaymentUpdate(undefined, broken).apply).toBe(true);
    expect(shouldApplyPaymentUpdate(pay('succeeded', 0), broken).reason).toBe('terminal');
  });

  it('updatedAt absent ou non textuel (appel JavaScript) : lève comme une date illisible', () => {
    const missing = { ...pay('pending', 0), updatedAt: undefined } as unknown as PaymentUpdateState;
    const numeric = {
      ...pay('pending', 0),
      updatedAt: 1_700_000_000_000,
    } as unknown as PaymentUpdateState;
    expect(() => shouldApplyPaymentUpdate(pay('pending', 0), missing)).toThrow(/ISO 8601/);
    expect(() => shouldApplyPaymentUpdate(numeric, pay('pending', 5))).toThrow(/ISO 8601/);
  });

  it('ne mute rien et renvoie une décision figée', () => {
    const current = pay('pending', 0);
    const incoming = pay('failed', 5);
    const result = shouldApplyPaymentUpdate(current, incoming);
    expect(Object.isFrozen(result)).toBe(true);
    expect(current).toEqual(pay('pending', 0));
    expect(incoming).toEqual(pay('failed', 5));
  });

  it('succeeded s applique sur pending même avec un updatedAt plus ancien', () => {
    expect(shouldApplyPaymentUpdate(pay('pending', 9000), pay('succeeded', 1000))).toEqual({
      apply: true,
      reason: 'newer',
    });
    expect(shouldApplyPaymentUpdate(pay('pending', 9000), pay('failed', 1000))).toEqual({
      apply: true,
      reason: 'newer',
    });
  });
});

describe('shouldApplyPaymentUpdate : matrice exhaustive (4 x 4 x 3)', () => {
  for (const current of STATUSES) {
    for (const incoming of STATUSES) {
      for (const relation of RELATIONS) {
        it(`current ${current}, incoming ${incoming}, updatedAt ${relation}`, () => {
          const result = shouldApplyPaymentUpdate(
            pay(current, CURRENT_AT),
            pay(incoming, OFFSETS[relation]),
          );
          expect(result).toEqual(expectedPayment(current, incoming, relation));
        });
      }
    }
  }
});

/* -------------------------------------------------------------------------- */
/* Test de propriété : permutations et doublons                               */
/* -------------------------------------------------------------------------- */

/** Générateur pseudo-aléatoire à graine fixe (mulberry32), sans dépendance. */
function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
}

/** Accès indexé sans assertion non-null : un index hors borne est un bug du test. */
function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Index ${index} hors borne (taille ${items.length}).`);
  return item;
}

/**
 * Chronologie réaliste : updatedAt croissant à chaque changement,
 * des pending d'abord, puis 0 à 2 états finals non réussis, puis éventuellement succeeded.
 */
function timeline(rand: () => number): {
  events: PaymentUpdateState[];
  expected: PaymentUpdateState;
} {
  let t = 0;
  const pendings: PaymentUpdateState[] = [];
  for (let i = 0, n = 1 + Math.floor(rand() * 3); i < n; i += 1) {
    t += 1000;
    pendings.push(pay('pending', t));
  }
  const finals: PaymentUpdateState[] = [];
  for (let i = 0, n = Math.floor(rand() * 3); i < n; i += 1) {
    t += 1000;
    finals.push(pay(rand() < 0.5 ? 'failed' : 'expired', t));
  }
  let success: PaymentUpdateState | undefined;
  if (rand() < 0.5) {
    t += 1000;
    success = pay('succeeded', t);
  }
  const events = [...pendings, ...finals, ...(success === undefined ? [] : [success])];
  const expected = at(events, events.length - 1);
  return { events, expected };
}

describe('shouldApplyPaymentUpdate : propriété sur les permutations', () => {
  it("toute permutation avec doublons converge, et succeeded n'est jamais quitté", () => {
    const rand = mulberry32(20261129);
    for (let run = 0; run < 1000; run += 1) {
      const { events, expected } = timeline(rand);
      const extras: PaymentUpdateState[] = [];
      for (let i = 0, n = Math.floor(rand() * 6); i < n; i += 1) {
        extras.push(at(events, Math.floor(rand() * events.length)));
      }
      const sequence = shuffle([...events, ...extras], rand);

      let state: PaymentUpdateState | undefined;
      let succeededSeen = false;
      for (const event of sequence) {
        if (shouldApplyPaymentUpdate(state, event).apply) state = event;
        if (state?.status === 'succeeded') succeededSeen = true;
        if (succeededSeen) expect(state?.status).toBe('succeeded');
      }
      expect(state).toEqual(expected);
    }
  });

  it('rejouer un événement déjà appliqué ne change rien', () => {
    const rand = mulberry32(7);
    for (let run = 0; run < 200; run += 1) {
      const { events } = timeline(rand);
      let state: PaymentUpdateState | undefined;
      for (const event of shuffle(events, rand)) {
        if (shouldApplyPaymentUpdate(state, event).apply) state = event;
      }
      for (const event of events) {
        expect(shouldApplyPaymentUpdate(state, event).apply).toBe(false);
      }
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Souscriptions                                                              */
/* -------------------------------------------------------------------------- */

describe('shouldApplySubscriptionUpdate', () => {
  it('état connu absent : initial', () => {
    expect(shouldApplySubscriptionUpdate(undefined, sub('pending', 0))).toEqual({
      apply: true,
      reason: 'initial',
    });
  });

  it('références différentes : lève', () => {
    expect(() =>
      shouldApplySubscriptionUpdate(sub('active', 0, 'sub_a'), sub('active', 5, 'sub_b')),
    ).toThrow(PasserelleError);
  });

  for (const current of SUB_STATUSES) {
    for (const incoming of SUB_STATUSES) {
      for (const relation of RELATIONS) {
        it(`matrice : current ${current}, incoming ${incoming}, updatedAt ${relation}`, () => {
          const result = shouldApplySubscriptionUpdate(
            sub(current, CURRENT_AT),
            sub(incoming, OFFSETS[relation]),
          );
          const rank = (s: SubscriptionStatus): number =>
            s === 'pending' ? 0 : s === 'active' ? 1 : 2;
          if (current === 'completed' || current === 'cancelled') {
            expect(result).toEqual({ apply: false, reason: 'terminal' });
          } else if (rank(incoming) < rank(current)) {
            expect(result).toEqual({ apply: false, reason: 'regression' });
          } else if (rank(incoming) > rank(current)) {
            expect(result).toEqual({ apply: true, reason: 'newer' });
          } else if (relation === 'newer') {
            expect(result).toEqual({ apply: true, reason: 'newer' });
          } else {
            expect(result).toEqual({ apply: false, reason: 'stale' });
          }
        });
      }
    }
  }

  it('updatedAt illisible : lève seulement pour deux statuts du même rang', () => {
    const broken: SubscriptionUpdateState = { ...sub('active', 0), updatedAt: 'bientôt' };
    expect(() => shouldApplySubscriptionUpdate(sub('active', 0), broken)).toThrow(/ISO 8601/);
    expect(shouldApplySubscriptionUpdate(sub('pending', 0), broken).reason).toBe('newer');
    expect(shouldApplySubscriptionUpdate(sub('completed', 0), broken).reason).toBe('terminal');
  });

  it('propriété : permutations avec doublons convergent, terminal jamais quitté', () => {
    const rand = mulberry32(42);
    for (let run = 0; run < 500; run += 1) {
      const events: SubscriptionUpdateState[] = [sub('pending', 1000), sub('active', 2000)];
      const end = rand();
      if (end < 0.4) events.push(sub('completed', 3000));
      else if (end < 0.7) events.push(sub('cancelled', 3000));
      const expected = at(events, events.length - 1);
      const extras = events.filter(() => rand() < 0.5);
      let state: SubscriptionUpdateState | undefined;
      let terminal = false;
      for (const event of shuffle([...events, ...extras], rand)) {
        if (shouldApplySubscriptionUpdate(state, event).apply) state = event;
        if (state?.status === 'completed' || state?.status === 'cancelled') terminal = true;
        if (terminal) expect(['completed', 'cancelled']).toContain(state?.status);
      }
      expect(state).toEqual(expected);
    }
  });
});
