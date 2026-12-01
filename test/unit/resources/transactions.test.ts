import { describe, expect, it } from 'vitest';
import { PasserelleValidationError, PermissionDeniedError } from '../../../src/core/errors';
import type { RequestContext } from '../../../src/core/request';
import { Transactions } from '../../../src/resources/transactions';
import type { TransactionListParams } from '../../../src/types/transaction';
import { rejectionOf } from '../helpers/signal';
import { PROD_KEY, createTestContext, fakeTransport } from '../helpers/transport';
import type { FakeStep } from '../helpers/transport';

const BASE = 'https://api.passerelle.abecedaire.tg';
const PROD: Partial<RequestContext> = { apiKey: PROD_KEY, keyEnvironment: 'production' };

// Construit depuis les exemples du schéma de la Référence (la doc ne donne pas d'objet complet).
const DETAIL = {
  reference: 'pay_0d9ace5b-62eb-4a5b-8869-b66c9b62eb6c',
  publicCode: '48213907561234',
  isSandbox: false,
  country: 'TG',
  paymentMethod: 'MOBILE_MONEY',
  operator: 'TMONEY',
  gatewayCode: 'PAYGATE_GLOBAL',
  status: 'SUCCEEDED',
  amount: '1000.00',
  merchantNetAmount: '980.00',
  currency: 'XOF',
  requestedAmount: null,
  requestedCurrency: null,
  exchangeRate: null,
  createdAt: '2026-08-15T09:58:00.000Z',
  updatedAt: '2026-08-15T10:00:00.000Z',
  merchantWebhookAttempts: 1,
  merchantWebhookLastError: null,
  rawRequestPayload: { amount: 1000 },
  rawResponsePayload: { status: 'OK' },
  paymentDetails: { completedAt: '2026-08-15T10:00:00.000Z', aggregatorReference: 'agg_1' },
  failureReason: null,
};
const STATS = {
  from: '2026-11-01T00:00:00Z',
  to: null,
  totalCount: 10,
  totalVolume: '5000.00',
  successRate: 0.9,
  byGateway: [],
  statusCounts: {},
  succeededVolume: '4500.00',
  netVolume: '4390.00',
  byCountry: [],
  byOperator: [],
  byPaymentMethod: [],
  daily: [],
};

function setup(steps: FakeStep[], overrides: Partial<RequestContext> = PROD) {
  const transport = fakeTransport(steps);
  const test = createTestContext(transport, overrides);
  return { transport, transactions: new Transactions(test.ctx), ...test };
}

describe('transactions.list', () => {
  it('filtres en query : Date en ISO, chaîne transmise telle quelle', async () => {
    const { transactions, transport } = setup([
      { status: 200, body: { items: [DETAIL], total: 1, page: 1, limit: 50 } },
    ]);
    const page = await transactions.list({
      status: 'SUCCEEDED',
      gatewayCode: 'PAYGATE_GLOBAL',
      environment: 'production',
      country: 'TG',
      paymentMethod: 'MOBILE_MONEY',
      q: '48213907561234',
      from: new Date('2026-11-01T00:00:00Z'),
      to: '2026-11-30T23:59:59Z',
      limit: 50,
    });
    expect(transport.requests[0]?.url).toBe(
      `${BASE}/transactions?status=SUCCEEDED&gatewayCode=PAYGATE_GLOBAL&environment=production&country=TG&paymentMethod=MOBILE_MONEY&q=48213907561234&from=2026-11-01T00%3A00%3A00.000Z&to=2026-11-30T23%3A59%3A59Z&limit=50`,
    );
    expect(page.data[0]?.amount).toBe('1000.00');
  });

  it.each([
    [{ status: 'succeeded' }, 'status'],
    [{ paymentMethod: 'ALL' }, 'paymentMethod'],
    [{ country: 'FR' }, 'country'],
    [{ environment: 'test' }, 'environment'],
    [{ q: 42 }, 'q'],
    [{ from: 'hier' }, 'from'],
    [{ to: new Date('invalide') }, 'to'],
  ])('%j : refusé avant envoi', async (params, field) => {
    const { transactions, transport } = setup([]);
    const error = await rejectionOf(
      transactions.list(params as unknown as TransactionListParams).withResponse(),
    );
    expect((error as PasserelleValidationError).issues[0]?.field).toBe(field);
    expect(transport.requests).toHaveLength(0);
  });

  it('clé sandbox : le message de l API est transmis', async () => {
    const message =
      'La clé sandbox ne sert qu’à créer et suivre des paiements et des souscriptions simulés. Pour cette opération, utilisez votre clé de production ou le tableau de bord.';
    const { transactions } = setup([{ status: 403, body: { message, error: 'Forbidden' } }], {});
    const error = await rejectionOf(transactions.list().withResponse());
    expect(error).toBeInstanceOf(PermissionDeniedError);
    expect((error as Error).message).toContain('La clé sandbox ne sert');
  });

  it('gatewayCode libre : un partenaire absent de la Référence est transmis', async () => {
    const { transactions, transport } = setup([
      { status: 200, body: { items: [], total: 0, page: 1, limit: 20 } },
    ]);
    await transactions.list({ gatewayCode: 'FEDAPAY' });
    expect(transport.requests[0]?.url).toBe(`${BASE}/transactions?gatewayCode=FEDAPAY`);
  });
});

describe('transactions.retrieve', () => {
  it('GET encodé, décimales et payloads bruts inchangés', async () => {
    const { transactions, transport } = setup([{ status: 200, body: DETAIL }]);
    const detail = await transactions.retrieve(DETAIL.reference);
    expect(transport.requests[0]?.url).toBe(`${BASE}/transactions/${DETAIL.reference}`);
    expect(JSON.stringify(detail)).toBe(JSON.stringify(DETAIL));
    expect(typeof detail.merchantNetAmount).toBe('string');
  });

  it('référence invalide refusée', async () => {
    const { transactions, transport } = setup([]);
    expect(await rejectionOf(transactions.retrieve('a/b'))).toBeInstanceOf(
      PasserelleValidationError,
    );
    expect(transport.requests).toHaveLength(0);
  });

  it('le payload brut n apparaît dans aucun log', async () => {
    const secretPayload = { ...DETAIL, rawResponsePayload: { token: 'agg-secret-xyz' } };
    const { transactions, logs } = setup([{ status: 200, body: secretPayload }]);
    await transactions.retrieve(DETAIL.reference);
    expect(JSON.stringify(logs)).not.toContain('agg-secret-xyz');
  });
});

describe('transactions.stats', () => {
  it('GET /transactions/stats avec la période', async () => {
    const { transactions, transport } = setup([{ status: 200, body: STATS }]);
    const stats = await transactions.stats({
      environment: 'production',
      from: '2026-11-01T00:00:00Z',
    });
    expect(transport.requests[0]?.url).toBe(
      `${BASE}/transactions/stats?environment=production&from=2026-11-01T00%3A00%3A00Z`,
    );
    expect(stats.netVolume).toBe('4390.00');
  });

  it('sans paramètre', async () => {
    const { transactions, transport } = setup([{ status: 200, body: STATS }]);
    await transactions.stats();
    expect(transport.requests[0]?.url).toBe(`${BASE}/transactions/stats`);
  });

  it('période invalide refusée ; validation: false la transmet', async () => {
    const refused = setup([]);
    const error = await rejectionOf(refused.transactions.stats({ from: 'hier' }));
    expect((error as PasserelleValidationError).issues[0]?.field).toBe('from');

    const sent = setup([{ status: 400 }]);
    await rejectionOf(
      sent.transactions.stats(
        { from: 'hier' },
        {
          validation: false,
        },
      ),
    );
    expect(sent.transport.requests[0]?.url).toContain('from=hier');
  });
});
