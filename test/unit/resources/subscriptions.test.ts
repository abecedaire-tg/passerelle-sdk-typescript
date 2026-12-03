import { describe, expect, it } from 'vitest';
import {
  ConflictError,
  IdempotencyConflictError,
  InternalServerError,
  PasserelleValidationError,
  PermissionDeniedError,
} from '../../../src/core/errors';
import type { RequestContext } from '../../../src/core/request';
import { Subscriptions } from '../../../src/resources/subscriptions';
import type {
  SubscriptionCreateParams,
  SubscriptionListParams,
  SubscriptionSettingsUpdateParams,
} from '../../../src/types/subscription';
import { loadFixture } from '../helpers/fixtures';
import { rejectionOf } from '../helpers/signal';
import { PROD_KEY, createTestContext, fakeTransport } from '../helpers/transport';
import type { FakeStep } from '../helpers/transport';

const SUBSCRIPTION = loadFixture('subscription-active') as Record<string, unknown>;
const PENDING_PAYMENT = loadFixture('payment-pending-xof');
const PENDING_SUBSCRIPTION = loadFixture('subscription-pending');
const SUMMARY = Object.fromEntries(
  Object.entries(SUBSCRIPTION).filter(([key]) => key !== 'installments'),
);
// Construit depuis le schéma de la Référence (la doc ne donne pas d'exemple JSON).
const SETTINGS = {
  enabled: true,
  webhookUrl: 'https://votre-site.example/webhooks/souscriptions',
  enabledAt: '2026-10-01T10:00:00.000Z',
};
const BASE = 'https://api.passerelle.abecedaire.tg';

const VALID: SubscriptionCreateParams = {
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
  customerEmail: 'jane.doe@example.com',
  description: 'Téléphone, paiement en 6 fois',
  installment: { amount: 5000, intervalDays: 30, count: 6 },
  reminders: { email: true },
  metadata: { orderId: 'cmd_42' },
};

const PROD: Partial<RequestContext> = { apiKey: PROD_KEY, keyEnvironment: 'production' };

function setup(steps: FakeStep[], overrides: Partial<RequestContext> = PROD) {
  const transport = fakeTransport(steps);
  const test = createTestContext(transport, overrides);
  return { transport, subscriptions: new Subscriptions(test.ctx), ...test };
}

const asCreate = (value: Record<string, unknown>): SubscriptionCreateParams =>
  value as unknown as SubscriptionCreateParams;

describe('réglages', () => {
  it('retrieveSettings : GET /subscriptions/settings', async () => {
    const { subscriptions, transport } = setup([{ status: 200, body: SETTINGS }]);
    expect(await subscriptions.retrieveSettings()).toEqual(SETTINGS);
    expect(transport.requests[0]?.method).toBe('GET');
    expect(transport.requests[0]?.url).toBe(`${BASE}/subscriptions/settings`);
  });

  it('updateSettings : PUT avec le corps tel quel, null conservé', async () => {
    const { subscriptions, transport } = setup([{ status: 200, body: SETTINGS }]);
    await subscriptions.updateSettings({ enabled: true, webhookUrl: null });
    expect(transport.requests[0]?.method).toBe('PUT');
    expect(transport.requests[0]?.body).toBe('{"enabled":true,"webhookUrl":null}');
  });

  it('updateSettings : objet vide accepté (champs inchangés)', async () => {
    const { subscriptions, transport } = setup([{ status: 200, body: SETTINGS }]);
    await subscriptions.updateSettings({});
    expect(transport.requests[0]?.body).toBe('{}');
  });

  it.each([
    [{ enabled: 'oui' }, 'enabled'],
    [{ webhookUrl: 42 }, 'webhookUrl'],
    [null, 'params'],
  ])('updateSettings %j : refusé avant envoi', async (params, field) => {
    const { subscriptions, transport } = setup([]);
    const error = await rejectionOf(
      subscriptions.updateSettings(params as unknown as SubscriptionSettingsUpdateParams),
    );
    expect((error as PasserelleValidationError).issues[0]?.field).toBe(field);
    expect(transport.requests).toHaveLength(0);
  });

  it('updateSettings : http avertit, jamais relancé', async () => {
    const { subscriptions, transport, sdkWarnings } = setup([{ status: 503 }]);
    const error = await rejectionOf(
      subscriptions.updateSettings({ webhookUrl: 'http://votre-site.example/hook' }),
    );
    expect(error).toBeInstanceOf(InternalServerError);
    expect(sdkWarnings[0]).toContain('webhookUrl');
    expect(transport.requests).toHaveLength(1);
  });
});

describe('subscriptions.create', () => {
  it('POST /subscriptions : corps et réponse inchangés, clé auto', async () => {
    const { subscriptions, transport, sdkWarnings } = setup([{ status: 201, body: SUBSCRIPTION }]);
    const subscription = await subscriptions.create(VALID);
    expect(transport.requests[0]?.url).toBe(`${BASE}/subscriptions`);
    expect(transport.requests[0]?.body).toBe(JSON.stringify(VALID));
    expect(transport.requests[0]?.headers['idempotency-key']).toMatch(/^sdk_/);
    expect(JSON.stringify(subscription)).toBe(JSON.stringify(SUBSCRIPTION));
    expect(sdkWarnings).toEqual([]);
  });

  it('relancé sur 503 avec la même clé ; 409 avec clé : IdempotencyConflictError', async () => {
    const retried = setup([{ status: 503 }, { status: 201, body: SUBSCRIPTION }]);
    await retried.subscriptions.create(VALID, { idempotencyKey: 'order-42-attempt-1' });
    expect(retried.transport.requests.map((r) => r.headers['idempotency-key'])).toEqual([
      'order-42-attempt-1',
      'order-42-attempt-1',
    ]);

    const conflict = setup([{ status: 409 }]);
    expect(await rejectionOf(conflict.subscriptions.create(VALID))).toBeInstanceOf(
      IdempotencyConflictError,
    );
  });

  it('403 : aide à l activation', async () => {
    const { subscriptions } = setup([{ status: 403, body: { message: 'Forbidden' } }]);
    const error = await rejectionOf(subscriptions.create(VALID));
    expect(error).toBeInstanceOf(PermissionDeniedError);
    expect((error as Error).message).toContain('subscriptions.updateSettings({ enabled: true })');
  });

  it('clé sandbox et souscription réelle : avertissement', async () => {
    const { subscriptions, sdkWarnings } = setup([{ status: 201, body: SUBSCRIPTION }], {});
    await subscriptions.create(VALID);
    expect(sdkWarnings[0]).toContain('livemode: true');
  });

  const invalid: readonly (readonly [string, Record<string, unknown>, string])[] = [
    ['échéancier absent', { installment: undefined }, 'installment'],
    ['échéancier non objet', { installment: 'mensuel' }, 'installment'],
    [
      'montant nul',
      { installment: { amount: 0, intervalDays: 30, count: 6 } },
      'installment.amount',
    ],
    [
      'montant à 3 décimales',
      { installment: { amount: 5000.001, intervalDays: 30, count: 6 } },
      'installment.amount',
    ],
    [
      'intervalle nul',
      { installment: { amount: 5000, intervalDays: 0, count: 6 } },
      'installment.intervalDays',
    ],
    [
      'intervalle 366',
      { installment: { amount: 5000, intervalDays: 366, count: 6 } },
      'installment.intervalDays',
    ],
    [
      'intervalle décimal',
      { installment: { amount: 5000, intervalDays: 1.5, count: 6 } },
      'installment.intervalDays',
    ],
    [
      'zéro échéance',
      { installment: { amount: 5000, intervalDays: 30, count: 0 } },
      'installment.count',
    ],
    [
      '121 échéances',
      { installment: { amount: 5000, intervalDays: 30, count: 121 } },
      'installment.count',
    ],
    ['rappel email sans email', { customerEmail: undefined }, 'customerEmail'],
    ['rappels non objet', { reminders: true }, 'reminders'],
    ['rappel sms textuel', { reminders: { sms: 'oui' } }, 'reminders.sms'],
    ['téléphone sans indicatif', { customerPhone: '90123456' }, 'customerPhone'],
    ['USSD par carte', { transactionType: 'USSD_PROMPT', paymentMethod: 'CARD' }, 'paymentMethod'],
    ['params non objet', { __null: true }, 'params'],
  ];

  for (const [name, change, field] of invalid) {
    it(`${name} : refusé avant envoi (${field})`, async () => {
      const { subscriptions, transport } = setup([{ status: 201, body: SUBSCRIPTION }]);
      const params = '__null' in change ? null : { ...VALID, ...change };
      const error = await rejectionOf(
        subscriptions.create(params as unknown as SubscriptionCreateParams),
      );
      expect(error).toBeInstanceOf(PasserelleValidationError);
      expect((error as PasserelleValidationError).issues.map((i) => i.field)).toContain(field);
      expect(transport.requests).toHaveLength(0);
    });
  }

  const valid: readonly (readonly [string, Record<string, unknown>])[] = [
    ['bornes hautes', { installment: { amount: 5000, intervalDays: 365, count: 120 } }],
    ['bornes basses', { installment: { amount: 0.01, intervalDays: 1, count: 1 } }],
    ['rappel SMS seul, sans email', { customerEmail: undefined, reminders: { sms: true } }],
    ['sans rappel', { customerEmail: undefined, reminders: undefined }],
    ['USSD au Togo', { transactionType: 'USSD_PROMPT' }],
  ];

  for (const [name, change] of valid) {
    it(`${name} : accepté`, async () => {
      const { subscriptions, transport } = setup([{ status: 201, body: SUBSCRIPTION }]);
      await subscriptions.create(asCreate({ ...VALID, ...change }));
      expect(transport.requests).toHaveLength(1);
    });
  }

  it('validation: false : le serveur tranche', async () => {
    const { subscriptions, transport } = setup([{ status: 201, body: SUBSCRIPTION }]);
    await subscriptions.create(
      asCreate({ ...VALID, installment: { amount: 5000, intervalDays: 999, count: 6 } }),
      { validation: false },
    );
    expect(transport.requests).toHaveLength(1);
  });
});

describe('subscriptions.retrieve et list', () => {
  it('retrieve : GET encodé, réponse inchangée', async () => {
    const { subscriptions, transport } = setup([{ status: 200, body: SUBSCRIPTION }]);
    const subscription = await subscriptions.retrieve('sub_3f0c9a52-7d1e-4a55-9b1e-0f6f5f0f7a11');
    expect(transport.requests[0]?.url).toBe(
      `${BASE}/subscriptions/sub_3f0c9a52-7d1e-4a55-9b1e-0f6f5f0f7a11`,
    );
    expect(JSON.stringify(subscription)).toBe(JSON.stringify(SUBSCRIPTION));
  });

  it('retrieve : référence invalide refusée', async () => {
    const { subscriptions, transport } = setup([]);
    expect(await rejectionOf(subscriptions.retrieve(''))).toBeInstanceOf(PasserelleValidationError);
    expect(transport.requests).toHaveLength(0);
  });

  it('list : filtres en query, pagination complète', async () => {
    const { subscriptions, transport } = setup([
      { status: 200, body: { items: [SUMMARY, SUMMARY], total: 3, page: 1, limit: 2 } },
      { status: 200, body: { items: [SUMMARY], total: 3, page: 2, limit: 2 } },
    ]);
    const all: unknown[] = [];
    for await (const item of subscriptions.list({
      status: 'ACTIVE',
      environment: 'sandbox',
      overdue: true,
      q: 'jane',
      limit: 2,
    })) {
      all.push(item);
    }
    expect(all).toHaveLength(3);
    expect(transport.requests[0]?.url).toBe(
      `${BASE}/subscriptions?status=ACTIVE&environment=sandbox&overdue=true&q=jane&limit=2`,
    );
    expect(transport.requests[1]?.url).toContain('page=2');
  });

  it.each([
    [{ status: 'active' }, 'status'],
    [{ environment: 'test' }, 'environment'],
    [{ q: 42 }, 'q'],
  ])('list %j : refusé avant envoi', async (params, field) => {
    const { subscriptions, transport } = setup([]);
    const error = await rejectionOf(
      subscriptions.list(params as unknown as SubscriptionListParams).withResponse(),
    );
    expect((error as PasserelleValidationError).issues[0]?.field).toBe(field);
    expect(transport.requests).toHaveLength(0);
  });

  it('overdue invalide : transmis tel quel (l API l ignore)', async () => {
    const { subscriptions, transport } = setup([
      { status: 200, body: { items: [], total: 0, page: 1, limit: 20 } },
    ]);
    await subscriptions.list({ overdue: 'oui' } as unknown as SubscriptionListParams);
    expect(transport.requests[0]?.url).toBe(`${BASE}/subscriptions?overdue=oui`);
  });

  it('list sans paramètre', async () => {
    const { subscriptions, transport } = setup([
      { status: 200, body: { items: [], total: 0, page: 1, limit: 20 } },
    ]);
    const page = await subscriptions.list();
    expect(page.data).toEqual([]);
    expect(transport.requests[0]?.url).toBe(`${BASE}/subscriptions`);
  });

  it('souscription non activée : échéances futures sans date ni paiement', async () => {
    const { subscriptions } = setup([{ status: 200, body: PENDING_SUBSCRIPTION }]);
    const subscription = await subscriptions.retrieve('sub_00000000-0000-4000-8000-000000000001');
    expect(subscription.activatedAt).toBeNull();
    expect(subscription.installments?.[1]).toMatchObject({ dueDate: null, payment: null });
    expect(JSON.stringify(subscription)).toBe(JSON.stringify(PENDING_SUBSCRIPTION));
  });
});

describe('requestInstallmentPayment', () => {
  it('POST sans corps, renvoie le Payment inchangé', async () => {
    const { subscriptions, transport } = setup([{ status: 200, body: PENDING_PAYMENT }], {});
    const payment = await subscriptions.requestInstallmentPayment('sub_1', 3);
    expect(transport.requests[0]?.method).toBe('POST');
    expect(transport.requests[0]?.url).toBe(`${BASE}/subscriptions/sub_1/installments/3/payment`);
    expect(transport.requests[0]?.body).toBeUndefined();
    expect(JSON.stringify(payment)).toBe(JSON.stringify(PENDING_PAYMENT));
  });

  it('numéro d échéance invalide : refusé', async () => {
    const { subscriptions, transport } = setup([]);
    expect(await rejectionOf(subscriptions.requestInstallmentPayment('sub_1', 0))).toBeInstanceOf(
      PasserelleValidationError,
    );
    expect(transport.requests).toHaveLength(0);
  });

  it('409 (échéance hors ordre) : ConflictError simple, jamais relancé', async () => {
    const { subscriptions, transport } = setup([{ status: 409 }, { status: 200 }]);
    const error = await rejectionOf(subscriptions.requestInstallmentPayment('sub_1', 4));
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).not.toBeInstanceOf(IdempotencyConflictError);
    expect(transport.requests).toHaveLength(1);
  });
});

describe('subscriptions.cancel', () => {
  it('corps {} par défaut', async () => {
    const { subscriptions, transport } = setup([{ status: 200, body: SUBSCRIPTION }]);
    await subscriptions.cancel('sub_1');
    expect(transport.requests[0]?.url).toBe(`${BASE}/subscriptions/sub_1/cancel`);
    expect(transport.requests[0]?.body).toBe('{}');
  });

  it('code transmis', async () => {
    const { subscriptions, transport } = setup([{ status: 200, body: SUBSCRIPTION }]);
    await subscriptions.cancel('sub_1', { code: '123456' });
    expect(transport.requests[0]?.body).toBe('{"code":"123456"}');
  });

  it.each([[{ code: 123456 }], [null]])('cancel %j : refusé', async (params) => {
    const { subscriptions, transport } = setup([]);
    expect(
      await rejectionOf(subscriptions.cancel('sub_1', params as unknown as { code?: string })),
    ).toBeInstanceOf(PasserelleValidationError);
    expect(transport.requests).toHaveLength(0);
  });

  it('jamais relancé automatiquement', async () => {
    const { subscriptions, transport } = setup([{ status: 502 }, { status: 200 }]);
    expect(await rejectionOf(subscriptions.cancel('sub_1'))).toBeInstanceOf(InternalServerError);
    expect(transport.requests).toHaveLength(1);
  });
});

describe('subscriptions.sandboxAdvance', () => {
  it('clé sandbox : POST /sandbox/advance', async () => {
    const { subscriptions, transport } = setup([{ status: 200, body: SUBSCRIPTION }], {});
    await subscriptions.sandboxAdvance('sub_1');
    expect(transport.requests[0]?.url).toBe(`${BASE}/subscriptions/sub_1/sandbox/advance`);
  });

  it('clé de production : refusé avant envoi', async () => {
    const { subscriptions, transport } = setup([]);
    const error = await rejectionOf(subscriptions.sandboxAdvance('sub_1'));
    expect((error as Error).message).toContain('sandboxAdvance exige une clé sandbox');
    expect(transport.requests).toHaveLength(0);
  });

  it('clé de production avec allowProductionKey : envoyé', async () => {
    const { subscriptions, transport } = setup([{ status: 200, body: SUBSCRIPTION }]);
    await subscriptions.sandboxAdvance('sub_1', { allowProductionKey: true });
    expect(transport.requests).toHaveLength(1);
  });
});

describe('validation: false (le serveur tranche)', () => {
  it('list : filtres invalides envoyés tels quels', async () => {
    const { subscriptions, transport } = setup([
      { status: 200, body: { items: [], total: 0, page: 1, limit: 20 } },
    ]);
    await subscriptions.list({ status: 'active' } as unknown as SubscriptionListParams, {
      validation: false,
    });
    expect(transport.requests[0]?.url).toBe(`${BASE}/subscriptions?status=active`);
  });

  it('updateSettings : valeurs invalides envoyées telles quelles', async () => {
    const { subscriptions, transport } = setup([{ status: 400 }]);
    await rejectionOf(
      subscriptions.updateSettings(
        { enabled: 'oui' } as unknown as SubscriptionSettingsUpdateParams,
        { validation: false },
      ),
    );
    expect(transport.requests[0]?.body).toBe('{"enabled":"oui"}');
  });

  it('cancel : code invalide envoyé tel quel', async () => {
    const { subscriptions, transport } = setup([{ status: 400 }]);
    await rejectionOf(
      subscriptions.cancel('sub_1', { code: 123456 } as unknown as { code?: string }, {
        validation: false,
      }),
    );
    expect(transport.requests[0]?.body).toBe('{"code":123456}');
  });
});
