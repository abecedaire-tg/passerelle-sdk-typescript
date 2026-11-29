import { describe, expect, it } from 'vitest';
import {
  NotFoundError,
  PasserelleAbortError,
  PasserelleConnectionError,
  PasserelleError,
  PasserelleValidationError,
  PaymentWaitTimeoutError,
} from '../../../src/core/errors';
import type { RequestContext } from '../../../src/core/request';
import { TransportFailure } from '../../../src/core/transport/types';
import { Payments } from '../../../src/resources/payments';
import type { WaitForFinalOptions } from '../../../src/resources/payments';
import { loadFixture } from '../helpers/fixtures';
import { createTestSignal, rejectionOf } from '../helpers/signal';
import { NOW, PROD_KEY, createTestContext, fakeTransport } from '../helpers/transport';
import type { FakeStep } from '../helpers/transport';

const PENDING = loadFixture('payment-pending-xof');
const SUCCEEDED = loadFixture('payment-succeeded-xof');
const FAILED = {
  ...(PENDING as object),
  status: 'failed',
  isFinal: true,
  redirectUrl: null,
  paymentStatusUrl: 'https://passerelle.abecedaire.tg/pay/48213907561234',
  failureReason: 'Solde insuffisant',
};

const pending = (count: number): FakeStep[] =>
  Array.from({ length: count }, () => ({ status: 200, body: PENDING }));

/** Horloge simulée : chaque attente fait avancer le temps, rien n'attend réellement. */
function setup(steps: FakeStep[], overrides: Partial<RequestContext> = {}) {
  let time = NOW;
  const waits: number[] = [];
  const transport = fakeTransport(steps);
  const test = createTestContext(transport, {
    now: () => time,
    sleep: (ms) => {
      waits.push(ms);
      time += ms;
      return Promise.resolve();
    },
    ...overrides,
  });
  return { transport, payments: new Payments(test.ctx), waits, ...test };
}

describe('payments.waitForFinal : succès', () => {
  it('déjà final à la première lecture : aucune attente, options par défaut', async () => {
    const { payments, transport, waits } = setup([{ status: 200, body: SUCCEEDED }]);
    const payment = await payments.waitForFinal('pay_1');
    expect(payment.status).toBe('succeeded');
    expect(transport.requests).toHaveLength(1);
    expect(transport.requests[0]?.method).toBe('GET');
    expect(transport.requests[0]?.timeoutMs).toBe(60_000);
    expect(waits).toEqual([]);
  });

  it('backoff progressif par défaut : 3 s puis x1,5', async () => {
    const { payments, waits } = setup([...pending(4), { status: 200, body: SUCCEEDED }]);
    await payments.waitForFinal('pay_1');
    expect(waits).toEqual([3000, 4500, 6750, 10125]);
  });

  it('intervalle plafonné par maxIntervalMs', async () => {
    const { payments, waits } = setup([...pending(4), { status: 200, body: SUCCEEDED }]);
    await payments.waitForFinal('pay_1', { initialIntervalMs: 2000, maxIntervalMs: 3000 });
    expect(waits).toEqual([2000, 3000, 3000, 3000]);
  });

  it('un échec est un résultat final : rendu, pas levé', async () => {
    const { payments } = setup([...pending(1), { status: 200, body: FAILED }]);
    const payment = await payments.waitForFinal('pay_1');
    expect(payment.status).toBe('failed');
  });

  it('intervalle initial supérieur au plafond par défaut : accepté', async () => {
    const { payments } = setup([{ status: 200, body: SUCCEEDED }]);
    await payments.waitForFinal('pay_1', { initialIntervalMs: 40_000 });
  });

  it('withResponse : métadonnées de la dernière lecture', async () => {
    const { payments } = setup([...pending(1), { status: 200, body: SUCCEEDED }]);
    const { data, meta } = await payments.waitForFinal('pay_1').withResponse();
    expect(data.status).toBe('succeeded');
    expect(meta.status).toBe(200);
    expect(meta.attempts).toBe(1);
  });

  it('transmet signal, en-têtes, retries et délai de requête à chaque lecture', async () => {
    const test = createTestSignal();
    const { payments, transport } = setup([...pending(1), { status: 200, body: SUCCEEDED }]);
    await payments.waitForFinal('pay_1', {
      signal: test.signal,
      requestTimeoutMs: 5000,
      headers: { 'X-Trace': 't1' },
      maxRetries: 0,
    });
    for (const request of transport.requests) {
      expect(request.signal).toBe(test.signal);
      expect(request.timeoutMs).toBe(5000);
      expect(request.headers['x-trace']).toBe('t1');
    }
  });
});

describe('payments.waitForFinal : délai', () => {
  it('dernière lecture à l échéance, puis PaymentWaitTimeoutError', async () => {
    const { payments, transport, waits } = setup(pending(4));
    const error = await rejectionOf(payments.waitForFinal('pay_1', { timeoutMs: 10_000 }));
    expect(error).toBeInstanceOf(PaymentWaitTimeoutError);
    const timeout = error as PaymentWaitTimeoutError;
    expect(waits).toEqual([3000, 4500, 2500]);
    expect(transport.requests).toHaveLength(4);
    expect(timeout.polls).toBe(4);
    expect(timeout.timeoutMs).toBe(10_000);
    expect(timeout.reference).toBe('pay_1');
    expect(timeout.lastPayment).toEqual(PENDING);
    expect(timeout.message).toContain("Ce n'est pas un échec");
  });

  it('n est pas une erreur réseau et ne divulgue pas le paiement', async () => {
    const { payments } = setup(pending(3));
    const error = await rejectionOf(payments.waitForFinal('pay_1', { timeoutMs: 5000 }));
    expect(error).toBeInstanceOf(PasserelleError);
    expect(error).not.toBeInstanceOf(PasserelleConnectionError);
    expect(Object.keys(error as object)).not.toContain('lastPayment');
    expect(JSON.stringify(error)).not.toContain('+22890123456');
    expect((error as Error).message).not.toContain('+22890123456');
  });
});

describe('payments.waitForFinal : erreurs', () => {
  it('une erreur de lecture interrompt l attente', async () => {
    const { payments, transport } = setup([...pending(1), { status: 404 }, ...pending(1)]);
    expect(await rejectionOf(payments.waitForFinal('pay_1'))).toBeInstanceOf(NotFoundError);
    expect(transport.requests).toHaveLength(2);
  });

  it('annulation pendant l attente : PasserelleAbortError', async () => {
    const { payments, transport } = setup(pending(2), {
      sleep: () => Promise.reject(new TransportFailure('aborted', 'not_sent')),
    });
    const error = await rejectionOf(payments.waitForFinal('pay_1'));
    expect(error).toBeInstanceOf(PasserelleAbortError);
    expect((error as PasserelleAbortError).path).toBe('/payments/pay_1');
    expect((error as PasserelleAbortError).attempts).toBe(1);
    expect(transport.requests).toHaveLength(1);
  });

  it('référence invalide : refusée avant toute lecture', async () => {
    const { payments, transport } = setup([]);
    expect(await rejectionOf(payments.waitForFinal(''))).toBeInstanceOf(PasserelleValidationError);
    expect(transport.requests).toHaveLength(0);
  });

  it.each([
    [{ initialIntervalMs: 1999 }, 'initialIntervalMs'],
    [{ initialIntervalMs: '3000' }, 'initialIntervalMs'],
    [{ initialIntervalMs: Number.NaN }, 'initialIntervalMs'],
    [{ maxIntervalMs: 1000 }, 'maxIntervalMs'],
    [{ initialIntervalMs: 5000, maxIntervalMs: 4000 }, 'maxIntervalMs'],
    [{ timeoutMs: 0 }, 'timeoutMs'],
    [{ timeoutMs: Number.NaN }, 'timeoutMs'],
  ])('options %j : refusées avant toute lecture', async (options, field) => {
    const { payments, transport } = setup([]);
    const error = await rejectionOf(
      payments.waitForFinal('pay_1', options as unknown as WaitForFinalOptions),
    );
    expect(error).toBeInstanceOf(PasserelleValidationError);
    expect((error as PasserelleValidationError).issues.map((i) => i.field)).toContain(field);
    expect(transport.requests).toHaveLength(0);
  });
});

describe('payments.waitForFinal : sandbox', () => {
  it('paiement simulé en attente : un seul avertissement, pas à chaque lecture', async () => {
    const { payments, sdkWarnings } = setup([...pending(3), { status: 200, body: FAILED }]);
    await payments.waitForFinal('pay_1');
    expect(sdkWarnings.filter((w) => w.includes('payments.simulate'))).toHaveLength(1);
  });

  it('paiement réel en attente : aucun avertissement', async () => {
    const live = { ...(PENDING as object), livemode: true };
    const { payments, sdkWarnings } = setup(
      [
        { status: 200, body: live },
        { status: 200, body: SUCCEEDED },
      ],
      { apiKey: PROD_KEY, keyEnvironment: 'production' },
    );
    await payments.waitForFinal('pay_1');
    expect(sdkWarnings).toEqual([]);
  });
});
