import { describe, expect, it } from 'vitest';
import {
  PasserelleValidationError,
  PaymentVerificationError,
  UntrustedRedirectError,
} from '../../src/core/errors';
import {
  assertLivePaid,
  assertPaid,
  getTrustedRedirectUrl,
  isLivePaid,
} from '../../src/helpers/payment-guards';
import type { PaymentExpectation } from '../../src/helpers/payment-guards';
import type { Payment } from '../../src/types/payment';
import { loadFixture } from './helpers/fixtures';

const PAID = loadFixture('payment-succeeded-xof') as Payment;
const GNF = loadFixture('payment-succeeded-gnf') as Payment;
const PENDING = loadFixture('payment-pending-xof') as Payment;

const EXPECTED: PaymentExpectation = {
  livemode: true,
  reference: PAID.reference,
  amount: 1000,
  currency: 'XOF',
};

const variant = (change: Record<string, unknown>): Payment => ({ ...PAID, ...change });

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('Une erreur devait être levée.');
}

function mismatchFields(run: () => unknown): string[] {
  const error = thrown(run);
  expect(error).toBeInstanceOf(PaymentVerificationError);
  return (error as PaymentVerificationError).mismatches.map((m) => m.field);
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

describe('isLivePaid', () => {
  it('succeeded et réel : vrai', () => {
    expect(isLivePaid(PAID)).toBe(true);
    expect(isLivePaid(GNF)).toBe(true);
  });

  it.each([
    ['pending', PENDING],
    ['succeeded simulé', variant({ livemode: false })],
    ['failed réel', variant({ status: 'failed' })],
    ['valeur nulle', null as unknown as Payment],
  ])('%s : faux', (_name, payment) => {
    expect(isLivePaid(payment)).toBe(false);
  });
});

describe('assertPaid', () => {
  it('paiement conforme : rien n est levé, le type se rétrécit', () => {
    assertPaid(PAID, EXPECTED);
    expect(typeof PAID.paidAt).toBe('string');
  });

  it('paiement GNF : montant et devise de la demande', () => {
    assertPaid(GNF, { livemode: true, reference: GNF.reference, amount: 100000, currency: 'GNF' });
    expect(
      mismatchFields(() => {
        assertPaid(GNF, { ...EXPECTED, reference: GNF.reference });
      }),
    ).toEqual(['amount', 'currency']);
  });

  it.each([
    ['statut', { status: 'failed' }, 'status'],
    ['isFinal', { isFinal: false }, 'isFinal'],
    ['livemode', { livemode: false }, 'livemode'],
    ['référence', { reference: 'pay_autre' }, 'reference'],
    ['montant', { amount: 999 }, 'amount'],
    ['montant textuel', { amount: '1000' }, 'amount'],
    ['montant décimal', { amount: 1000.01 }, 'amount'],
    ['devise', { currency: 'GNF' }, 'currency'],
  ])('écart isolé : %s', (_name, change, field) => {
    expect(
      mismatchFields(() => {
        assertPaid(variant(change), EXPECTED);
      }),
    ).toEqual([field]);
  });

  it('liste tous les écarts, dans un ordre stable', () => {
    const fields = mismatchFields(() => {
      assertPaid(
        variant({ status: 'pending', isFinal: false, livemode: false, amount: 1 }),
        EXPECTED,
      );
    });
    expect(fields).toEqual(['status', 'isFinal', 'livemode', 'amount']);
  });

  it('valeur nulle : tous les champs sont en écart', () => {
    expect(
      mismatchFields(() => {
        assertPaid(null as unknown as Payment, EXPECTED);
      }),
    ).toEqual(['status', 'isFinal', 'livemode', 'reference', 'amount', 'currency']);
  });

  it('le message dit de ne pas livrer', () => {
    const error = thrown(() => {
      assertPaid(PENDING, EXPECTED);
    });
    expect((error as Error).message).toContain('ne pas livrer');
  });

  it.each([
    ['absente', undefined, 'expected'],
    ['livemode manquant', { ...EXPECTED, livemode: undefined }, 'expected.livemode'],
    ['référence vide', { ...EXPECTED, reference: '' }, 'expected.reference'],
    ['montant NaN', { ...EXPECTED, amount: Number.NaN }, 'expected.amount'],
    ['montant textuel', { ...EXPECTED, amount: '1000' }, 'expected.amount'],
    ['devise inconnue', { ...EXPECTED, currency: 'USD' }, 'expected.currency'],
    ['devise absente', { ...EXPECTED, currency: undefined }, 'expected.currency'],
  ])('attentes invalides (%s) : refusées', (_name, expected, field) => {
    const error = thrown(() => {
      assertPaid(PAID, expected as unknown as PaymentExpectation);
    });
    expect(error).toBeInstanceOf(PasserelleValidationError);
    expect((error as PasserelleValidationError).issues.map((i) => i.field)).toContain(field);
  });

  it('ne mute pas le paiement', () => {
    const frozen = deepFreeze(JSON.parse(JSON.stringify(PAID)) as Payment);
    assertPaid(frozen, EXPECTED);
    expect(frozen).toEqual(PAID);
  });
});

describe('assertLivePaid', () => {
  const LIVE: Omit<PaymentExpectation, 'livemode'> = {
    reference: EXPECTED.reference,
    amount: EXPECTED.amount,
    currency: EXPECTED.currency,
  };

  it('paiement réel conforme', () => {
    assertLivePaid(PAID, LIVE);
  });

  it('paiement simulé ou montant différent : écarts listés', () => {
    expect(
      mismatchFields(() => {
        assertLivePaid(variant({ livemode: false }), LIVE);
      }),
    ).toEqual(['livemode']);
    expect(
      mismatchFields(() => {
        assertLivePaid(PAID, { ...LIVE, amount: 5 });
      }),
    ).toEqual(['amount']);
  });

  it('ignore un livemode: false glissé dans les attentes', () => {
    const sneaky = { ...LIVE, livemode: false } as unknown as typeof LIVE;
    expect(
      mismatchFields(() => {
        assertLivePaid(variant({ livemode: false }), sneaky);
      }),
    ).toEqual(['livemode']);
  });
});

describe('getTrustedRedirectUrl', () => {
  const REDIRECT = 'https://passerelle.abecedaire.tg/pay/48213907561234';

  function reason(run: () => unknown): string {
    const error = thrown(run);
    expect(error).toBeInstanceOf(UntrustedRedirectError);
    return (error as UntrustedRedirectError).reason;
  }

  it('hôte autorisé : URL renvoyée telle quelle', () => {
    expect(getTrustedRedirectUrl(PENDING)).toBe(REDIRECT);
    expect(getTrustedRedirectUrl({ redirectUrl: REDIRECT.replace('tg/', 'tg:8443/') })).toContain(
      ':8443',
    );
    expect(
      getTrustedRedirectUrl({ redirectUrl: 'https://PASSERELLE.abecedaire.tg/pay/1' }),
    ).toContain('PASSERELLE');
  });

  it('liste personnalisée, normalisée', () => {
    const options = { trustedRedirectHosts: [' Pay.Example.TG '] };
    expect(getTrustedRedirectUrl({ redirectUrl: 'https://pay.example.tg/x' }, options)).toBe(
      'https://pay.example.tg/x',
    );
    expect(reason(() => getTrustedRedirectUrl(PENDING, options))).toBe('untrusted_host');
  });

  it('refuse le sous-domaine piège et l hôte caché derrière des identifiants', () => {
    const trap = { redirectUrl: 'https://passerelle.abecedaire.tg.evil.com/pay/1' };
    expect(reason(() => getTrustedRedirectUrl(trap))).toBe('untrusted_host');
    expect((thrown(() => getTrustedRedirectUrl(trap)) as UntrustedRedirectError).host).toBe(
      'passerelle.abecedaire.tg.evil.com',
    );
    const userinfo = { redirectUrl: 'https://passerelle.abecedaire.tg@evil.example/pay/1' };
    expect(reason(() => getTrustedRedirectUrl(userinfo))).toBe('untrusted_host');
    const sub = { redirectUrl: 'https://pay.passerelle.abecedaire.tg/x' };
    expect(reason(() => getTrustedRedirectUrl(sub))).toBe('untrusted_host');
  });

  it('refuse http, URL invalide, URL nulle ou absente', () => {
    expect(
      reason(() => getTrustedRedirectUrl({ redirectUrl: REDIRECT.replace('https', 'http') })),
    ).toBe('insecure_protocol');
    expect(reason(() => getTrustedRedirectUrl({ redirectUrl: 'pas une url' }))).toBe('invalid_url');
    expect(reason(() => getTrustedRedirectUrl(PAID))).toBe('missing_url');
    expect(reason(() => getTrustedRedirectUrl({ redirectUrl: '  ' }))).toBe('missing_url');
    expect(reason(() => getTrustedRedirectUrl(null as unknown as Payment))).toBe('missing_url');
  });

  it('liste vide : tout est refusé', () => {
    expect(reason(() => getTrustedRedirectUrl(PENDING, { trustedRedirectHosts: [] }))).toBe(
      'untrusted_host',
    );
  });

  it('ne mute pas le paiement', () => {
    const frozen = deepFreeze(JSON.parse(JSON.stringify(PENDING)) as Payment);
    getTrustedRedirectUrl(frozen);
    expect(frozen).toEqual(PENDING);
  });
});
