import { describe, expect, it } from 'vitest';
import { NotFoundError, PasserelleValidationError } from '../../../src/core/errors';
import { Settlements } from '../../../src/resources/settlements';
import type { SettlementListParams } from '../../../src/types/settlement';
import { loadFixture } from '../helpers/fixtures';
import { rejectionOf } from '../helpers/signal';
import { PROD_KEY, createTestContext, fakeTransport } from '../helpers/transport';
import type { FakeStep } from '../helpers/transport';

const BASE = 'https://api.passerelle.abecedaire.tg';
const LIST = loadFixture('settlements-list');

function setup(steps: FakeStep[]) {
  const transport = fakeTransport(steps);
  const test = createTestContext(transport, { apiKey: PROD_KEY, keyEnvironment: 'production' });
  return { transport, settlements: new Settlements(test.ctx), ...test };
}

describe('settlements.list', () => {
  it('filtre status, montant décimal laissé en chaîne', async () => {
    const { settlements, transport } = setup([{ status: 200, body: LIST }]);
    const page = await settlements.list({ status: 'PAID' });
    expect(transport.requests[0]?.url).toBe(`${BASE}/settlements?status=PAID`);
    expect(page.data[0]?.totalAmount).toBe('9800.00');
    expect(page.total).toBe(3);
  });

  it.each([
    [{ status: 'paid' }, 'status'],
    [{ from: 'demain' }, 'from'],
    [{ to: 'jamais' }, 'to'],
  ])('%j : refusé avant envoi', async (params, field) => {
    const { settlements, transport } = setup([]);
    const error = await rejectionOf(
      settlements.list(params as unknown as SettlementListParams).withResponse(),
    );
    expect((error as PasserelleValidationError).issues[0]?.field).toBe(field);
    expect(transport.requests).toHaveLength(0);
  });

  it('validation: false : filtres transmis tels quels, le serveur tranche', async () => {
    const { settlements, transport } = setup([{ status: 200, body: LIST }]);
    await settlements.list({ status: 'paid' } as unknown as SettlementListParams, {
      validation: false,
    });
    expect(transport.requests[0]?.url).toBe(`${BASE}/settlements?status=paid`);
  });

  it('sans paramètre', async () => {
    const { settlements, transport } = setup([{ status: 200, body: LIST }]);
    await settlements.list();
    expect(transport.requests[0]?.url).toBe(`${BASE}/settlements`);
  });
});

describe('settlements.retrieve', () => {
  it('GET /settlements/:id', async () => {
    const detail = {
      id: 'stl_1',
      periodStart: 'a',
      periodEnd: 'b',
      totalAmount: '9800.00',
      currency: 'XOF',
      status: 'PAID',
      createdAt: 'c',
      updatedAt: 'd',
      transactionCount: 42,
    };
    const { settlements, transport } = setup([{ status: 200, body: detail }]);
    const settlement = await settlements.retrieve('stl_1');
    expect(transport.requests[0]?.url).toBe(`${BASE}/settlements/stl_1`);
    expect(settlement.transactionCount).toBe(42);
  });

  it('identifiant invalide : rejet de la promesse, pas d exception synchrone', async () => {
    const { settlements, transport } = setup([]);
    const promise = settlements.retrieve('');
    expect(await rejectionOf(promise)).toBeInstanceOf(PasserelleValidationError);
    expect(transport.requests).toHaveLength(0);
  });

  it('404 : NotFoundError', async () => {
    const { settlements } = setup([{ status: 404 }]);
    expect(await rejectionOf(settlements.retrieve('stl_autre'))).toBeInstanceOf(NotFoundError);
  });
});
