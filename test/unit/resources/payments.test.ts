import { describe, expect, it } from 'vitest';
import {
  BadRequestError,
  InternalServerError,
  PasserelleValidationError,
  NotFoundError,
} from '../../../src/core/errors';
import type { RequestContext } from '../../../src/core/request';
import { Payments } from '../../../src/resources/payments';
import type { PaymentCreateParams } from '../../../src/types/payment';
import { loadFixture } from '../helpers/fixtures';
import { rejectionOf } from '../helpers/signal';
import { PROD_KEY, createTestContext, fakeTransport } from '../helpers/transport';
import type { FakeStep } from '../helpers/transport';

const PENDING = loadFixture('payment-pending-xof');
const SUCCEEDED_GNF = loadFixture('payment-succeeded-gnf');
const SUCCEEDED_XOF = loadFixture('payment-succeeded-xof');
const SIMULATION = loadFixture('simulation-succeeded');

const VALID: PaymentCreateParams = {
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
  returnUrl: 'https://votre-site.example/retour',
};

function setup(steps: FakeStep[], overrides: Partial<RequestContext> = {}) {
  const transport = fakeTransport(steps);
  const test = createTestContext(transport, overrides);
  return { transport, payments: new Payments(test.ctx), ...test };
}

const asParams = (value: Record<string, unknown>): PaymentCreateParams =>
  value as unknown as PaymentCreateParams;

describe('payments.create', () => {
  it('POST /payments : corps envoyé tel quel, réponse rendue telle quelle', async () => {
    const { payments, transport } = setup([{ status: 201, body: PENDING }]);
    const payment = await payments.create(VALID);

    const sent = transport.requests[0];
    expect(sent?.method).toBe('POST');
    expect(sent?.url).toBe('https://api.passerelle.abecedaire.tg/payments');
    expect(sent?.body).toBe(JSON.stringify(VALID));
    expect(sent?.headers['idempotency-key']).toMatch(/^sdk_/);
    expect(JSON.stringify(payment)).toBe(JSON.stringify(PENDING));
  });

  it('transmet les champs inconnus sans les retirer (appel JavaScript)', async () => {
    const { payments, transport } = setup([{ status: 201, body: PENDING }]);
    await payments.create(asParams({ ...VALID, futurChamp: 'x' }));
    expect(transport.requests[0]?.body).toContain('"futurChamp":"x"');
  });

  it('utilise la clé d idempotence fournie', async () => {
    const { payments, transport } = setup([{ status: 201, body: PENDING }]);
    const { meta } = await payments
      .create(VALID, { idempotencyKey: 'order-42-attempt-1' })
      .withResponse();
    expect(transport.requests[0]?.headers['idempotency-key']).toBe('order-42-attempt-1');
    expect(meta.idempotencyKey).toBe('order-42-attempt-1');
  });

  it('relance une création sur 503 avec la même clé', async () => {
    const { payments, transport } = setup([{ status: 503 }, { status: 201, body: PENDING }]);
    await payments.create(VALID);
    expect(transport.requests).toHaveLength(2);
    expect(transport.requests[0]?.headers['idempotency-key']).toBe(
      transport.requests[1]?.headers['idempotency-key'],
    );
  });
});

describe('payments.create : validations documentées', () => {
  const invalid: readonly (readonly [string, Record<string, unknown>, string])[] = [
    ['montant nul', { amount: 0 }, 'amount'],
    ['montant négatif', { amount: -5 }, 'amount'],
    ['montant NaN', { amount: Number.NaN }, 'amount'],
    ['montant infini', { amount: Number.POSITIVE_INFINITY }, 'amount'],
    ['montant textuel', { amount: '1000' }, 'amount'],
    ['3 décimales', { amount: 1000.005 }, 'amount'],
    ['montant à 1e12 (l API répond 500)', { amount: 1e12 }, 'amount'],
    ['notation exponentielle', { amount: 1e-7 }, 'amount'],
    ['nom absent', { customerName: undefined }, 'customerName'],
    ['téléphone sans indicatif ni pays', { customerPhone: '90123456' }, 'customerPhone'],
    ['pays inconnu', { country: 'FR' }, 'country'],
    ['devise inconnue', { currency: 'USD' }, 'currency'],
    ['GNF hors Guinée', { currency: 'GNF', country: 'TG' }, 'currency'],
    ['moyen inconnu', { paymentMethod: 'CASH' }, 'paymentMethod'],
    ['type inconnu', { transactionType: 'SMS' }, 'transactionType'],
    ['USSD par carte', { transactionType: 'USSD_PROMPT', paymentMethod: 'CARD' }, 'paymentMethod'],
    ['USSD avec ALL', { transactionType: 'USSD_PROMPT', paymentMethod: 'ALL' }, 'paymentMethod'],
    ['metadata tableau', { metadata: ['x'] }, 'metadata'],
    ['description numérique', { description: 42 }, 'description'],
    ['sandbox textuel', { sandbox: 'oui' }, 'sandbox'],
  ];

  for (const [name, change, field] of invalid) {
    it(`${name} : refusé avant envoi (${field})`, async () => {
      const { payments, transport } = setup([{ status: 201, body: PENDING }]);
      const error = await rejectionOf(payments.create(asParams({ ...VALID, ...change })));
      expect(error).toBeInstanceOf(PasserelleValidationError);
      expect((error as PasserelleValidationError).issues.map((i) => i.field)).toContain(field);
      expect(transport.requests).toHaveLength(0);
    });
  }

  const valid: readonly (readonly [string, Record<string, unknown>])[] = [
    ['numéro local avec pays explicite', { customerPhone: '90123456', country: 'TG' }],
    ['USSD au Togo sans opérateur (déduit par l API)', { transactionType: 'USSD_PROMPT' }],
    [
      'USSD hors Togo avec opérateur',
      {
        transactionType: 'USSD_PROMPT',
        country: 'BJ',
        operator: 'MTN',
        customerPhone: '+22997000000',
      },
    ],
    ['GNF en Guinée', { currency: 'GNF', country: 'GN', customerPhone: '+224621234567' }],
    ['GNF sans pays (déduit par l API)', { currency: 'GNF', customerPhone: '+224621234567' }],
    ['montant à 2 décimales', { amount: 1000.5 }],
    ['montant minimal', { amount: 0.01 }],
    ['montant juste sous la borne', { amount: 999999999999.99 }],
    [
      'USSD hors Togo sans opérateur (l API le déduit)',
      { transactionType: 'USSD_PROMPT', country: 'BJ', customerPhone: '+22997000000' },
    ],
    ['nom vide (le serveur tranche)', { customerName: '' }],
    ['ALL en lien de paiement', { paymentMethod: 'ALL' }],
  ];

  for (const [name, change] of valid) {
    it(`${name} : accepté`, async () => {
      const { payments, transport } = setup([{ status: 201, body: PENDING }]);
      await payments.create(asParams({ ...VALID, ...change }));
      expect(transport.requests).toHaveLength(1);
    });
  }

  it('liste tous les problèmes à la fois', async () => {
    const { payments } = setup([]);
    const error = await rejectionOf(
      payments.create(asParams({ amount: -1, customerPhone: '901', currency: 'EUR' })),
    );
    expect((error as PasserelleValidationError).issues.map((i) => i.field)).toEqual([
      'amount',
      'customerName',
      'currency',
      'customerPhone',
    ]);
  });

  it('params non objet', async () => {
    const { payments } = setup([]);
    const error = await rejectionOf(payments.create(null as unknown as PaymentCreateParams));
    expect((error as PasserelleValidationError).issues[0]?.field).toBe('params');
  });

  it('validation: false par appel : le serveur tranche', async () => {
    const { payments, transport } = setup([
      { status: 400, body: { message: 'amount must be a positive number', error: 'Bad Request' } },
    ]);
    const error = await rejectionOf(
      payments.create({ ...VALID, amount: -1 }, { validation: false }),
    );
    expect(error).toBeInstanceOf(BadRequestError);
    expect(transport.requests).toHaveLength(1);
  });

  it('validation: false sur le client', async () => {
    const { payments, transport } = setup([{ status: 201, body: PENDING }], { validation: false });
    await payments.create({ ...VALID, amount: 1000.005 });
    expect(transport.requests).toHaveLength(1);
  });
});

describe('payments.create : avertissements', () => {
  it.each([
    ['http://votre-site.example/retour', 'http://'],
    ['/retour', "n'est pas une URL absolue"],
  ])('returnUrl %s : avertissement, envoi maintenu', async (returnUrl, fragment) => {
    const { payments, transport, sdkWarnings } = setup([{ status: 201, body: PENDING }]);
    await payments.create({ ...VALID, returnUrl });
    expect(sdkWarnings.join('\n')).toContain(fragment);
    expect(transport.requests).toHaveLength(1);
  });

  it('webhookUrl en http : avertissement', async () => {
    const { payments, sdkWarnings } = setup([{ status: 201, body: PENDING }]);
    await payments.create({ ...VALID, webhookUrl: 'http://votre-site.example/hook' });
    expect(sdkWarnings[0]).toContain('webhookUrl');
  });

  it('URLs https : aucun avertissement', async () => {
    const { payments, sdkWarnings } = setup([{ status: 201, body: PENDING }]);
    await payments.create({ ...VALID, webhookUrl: 'https://votre-site.example/hook' });
    expect(sdkWarnings).toEqual([]);
  });

  it('clé de production et paiement simulé : avertissement', async () => {
    const { payments, sdkWarnings } = setup([{ status: 201, body: PENDING }], {
      apiKey: PROD_KEY,
      keyEnvironment: 'production',
    });
    await payments.create(VALID);
    expect(sdkWarnings[0]).toContain('livemode: false');
  });

  it('clé sandbox et paiement réel : avertissement', async () => {
    const { payments, sdkWarnings } = setup([{ status: 201, body: SUCCEEDED_XOF }]);
    await payments.create(VALID);
    expect(sdkWarnings[0]).toContain('livemode: true');
  });

  it('clé sandbox et paiement simulé : rien à signaler', async () => {
    const { payments, sdkWarnings } = setup([{ status: 201, body: PENDING }]);
    await payments.create(VALID);
    expect(sdkWarnings).toEqual([]);
  });

  it('params non objet avec validation: false : envoyé tel quel, sans avertissement', async () => {
    const { payments, transport, sdkWarnings } = setup([{ status: 400 }]);
    await rejectionOf(
      payments.create(null as unknown as PaymentCreateParams, { validation: false }),
    );
    expect(transport.requests[0]?.body).toBe('null');
    expect(sdkWarnings).toEqual([]);
  });

  it('réponse 2xx sans corps : aucun avertissement de mode', async () => {
    const { payments, sdkWarnings } = setup([{ status: 200 }], {
      apiKey: PROD_KEY,
      keyEnvironment: 'production',
    });
    expect(await payments.retrieve('pay_1')).toBeUndefined();
    expect(sdkWarnings).toEqual([]);
  });
});

describe('payments.retrieve', () => {
  it('GET /payments/:reference encodé, réponse rendue telle quelle', async () => {
    const { payments, transport } = setup([{ status: 200, body: SUCCEEDED_GNF }], {
      apiKey: PROD_KEY,
      keyEnvironment: 'production',
    });
    const payment = await payments.retrieve('pay_0d9ace5b 62eb');
    expect(transport.requests[0]?.method).toBe('GET');
    expect(transport.requests[0]?.url).toBe(
      'https://api.passerelle.abecedaire.tg/payments/pay_0d9ace5b%2062eb',
    );
    expect(JSON.stringify(payment)).toBe(JSON.stringify(SUCCEEDED_GNF));
  });

  it('référence invalide : refusée avant envoi', async () => {
    const { payments, transport } = setup([]);
    const error = await rejectionOf(payments.retrieve('../admin'));
    expect(error).toBeInstanceOf(PasserelleValidationError);
    expect(transport.requests).toHaveLength(0);
  });

  it('GET relancé sur 503', async () => {
    const { payments, transport } = setup([{ status: 503 }, { status: 200, body: PENDING }]);
    await payments.retrieve('pay_1');
    expect(transport.requests).toHaveLength(2);
  });

  it('avertit d une incohérence de mode', async () => {
    const { payments, sdkWarnings } = setup([{ status: 200, body: PENDING }], {
      apiKey: PROD_KEY,
      keyEnvironment: 'production',
    });
    await payments.retrieve('pay_1');
    expect(sdkWarnings).toHaveLength(1);
  });
});

describe('payments.simulate', () => {
  // Contrat observé le 2026-11-30 : la route attend le code à 14 chiffres et ne demande aucune clé.
  const CODE = '99000000000028';

  it('POST /payments/:code/simulate sans clé API, réponse rendue telle quelle', async () => {
    const { payments, transport } = setup([{ status: 201, body: SIMULATION }]);
    const result = await payments.simulate(CODE, { outcome: 'succeeded' });
    expect(transport.requests[0]?.method).toBe('POST');
    expect(transport.requests[0]?.url).toBe(
      `https://api.passerelle.abecedaire.tg/payments/${CODE}/simulate`,
    );
    expect(transport.requests[0]?.body).toBe('{"outcome":"succeeded"}');
    expect(transport.requests[0]?.headers['authorization']).toBeUndefined();
    expect(JSON.stringify(result)).toBe(JSON.stringify(SIMULATION));
  });

  it('accepte le paiement lui-même et lit son code', async () => {
    const { payments, transport } = setup([{ status: 201, body: SIMULATION }]);
    await payments.simulate({ code: '48213907561234' }, { outcome: 'failed' });
    expect(transport.requests[0]?.url).toContain('/payments/48213907561234/simulate');
  });

  it('clé de production : aucune clé envoyée non plus, aucune dérogation à passer', async () => {
    const { payments, transport } = setup([{ status: 201, body: SIMULATION }], {
      apiKey: PROD_KEY,
      keyEnvironment: 'production',
    });
    await payments.simulate(CODE, { outcome: 'expired' });
    expect(transport.requests[0]?.headers['authorization']).toBeUndefined();
  });

  it('refuse une référence pay_... avant envoi et explique pourquoi', async () => {
    const { payments, transport } = setup([]);
    const error = await rejectionOf(
      payments.simulate('pay_0d9ace5b-62eb-4a5b-8869-b66c9b62eb6c', { outcome: 'succeeded' }),
    );
    expect(error).toBeInstanceOf(PasserelleValidationError);
    expect((error as Error).message).toContain('payment.code');
    expect(transport.requests).toHaveLength(0);
  });

  it.each([undefined, '', '  ', 42])('cible %j : refusée', async (target) => {
    const { payments, transport } = setup([]);
    const error = await rejectionOf(
      payments.simulate(target as unknown as string, { outcome: 'succeeded' }),
    );
    expect((error as PasserelleValidationError).issues[0]?.field).toBe('target');
    expect(transport.requests).toHaveLength(0);
  });

  it('outcome invalide ou params non objet : refusé avant envoi', async () => {
    const { payments, transport } = setup([]);
    const invalid = await rejectionOf(
      payments.simulate(CODE, { outcome: 'paid' } as unknown as { outcome: 'succeeded' }),
    );
    expect((invalid as PasserelleValidationError).issues[0]?.field).toBe('outcome');
    const nul = await rejectionOf(
      payments.simulate(CODE, null as unknown as { outcome: 'succeeded' }),
    );
    expect(nul).toBeInstanceOf(PasserelleValidationError);
    expect(transport.requests).toHaveLength(0);
  });

  it('transaction déjà résolue : BadRequestError avec le message de l API, jamais relancé', async () => {
    const message = 'Cette transaction est déjà résolue, elle ne peut plus être simulée';
    const { payments, transport } = setup([
      { status: 400, body: { message, error: 'Bad Request', statusCode: 400 } },
      { status: 201, body: SIMULATION },
    ]);
    const error = await rejectionOf(payments.simulate(CODE, { outcome: 'expired' }));
    expect(error).toBeInstanceOf(BadRequestError);
    expect((error as BadRequestError).messages).toEqual([message]);
    expect(transport.requests).toHaveLength(1);
  });

  it('code inconnu : NotFoundError', async () => {
    const { payments } = setup([
      { status: 404, body: { message: 'Transaction introuvable', error: 'Not Found' } },
    ]);
    expect(await rejectionOf(payments.simulate(CODE, { outcome: 'succeeded' }))).toBeInstanceOf(
      NotFoundError,
    );
  });

  it('jamais relancé automatiquement', async () => {
    const { payments, transport } = setup([{ status: 503 }, { status: 201, body: SIMULATION }]);
    const error = await rejectionOf(payments.simulate(CODE, { outcome: 'succeeded' }));
    expect(error).toBeInstanceOf(InternalServerError);
    expect(transport.requests).toHaveLength(1);
  });
});
