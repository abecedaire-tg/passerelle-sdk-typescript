import { describe, expect, it } from 'vitest';
import { Passerelle } from '../../src/client';
import {
  AuthenticationError,
  BadRequestError,
  IdempotencyConflictError,
  NotFoundError,
  PasserelleAPIError,
  PermissionDeniedError,
} from '../../src/core/errors';
import type { Payment, PaymentCreateParams } from '../../src/types/payment';
import {
  hasSandbox,
  rejection,
  sandboxClient,
  sdkWarnings,
  throttledFetch,
  uniqueKey,
} from './helpers/live';
import { report } from './helpers/shape';
import * as shapes from './helpers/shapes';

const BASE: PaymentCreateParams = {
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
};

function create(name: string, params: Partial<PaymentCreateParams> = {}): Promise<Payment> {
  return Promise.resolve(
    sandboxClient().payments.create({ ...BASE, ...params }, { idempotencyKey: uniqueKey(name) }),
  );
}

describe.skipIf(!hasSandbox)('API réelle, clé sandbox : paiements', () => {
  it('création et lecture : forme pending, en-têtes de limite et identifiant de requête', async () => {
    const { data: payment, meta } = await sandboxClient()
      .payments.create(BASE, { idempotencyKey: uniqueKey('create') })
      .withResponse();
    report('Payment pending', payment, shapes.pendingPayment);
    expect(payment.livemode).toBe(false);
    expect(meta.requestId, 'identifiant de requête absent').toBeTypeOf('string');
    expect(meta.rateLimit.limit).toBeTypeOf('number');

    const read = await sandboxClient().payments.retrieve(payment.reference).withResponse();
    report('Payment lu', read.data, shapes.pendingPayment);
    expect(read.data.reference).toBe(payment.reference);
    expect(read.meta.rateLimit.remaining).toBeTypeOf('number');
    expect(read.meta.rateLimit.resetAt).toBeTypeOf('string');
  });

  it('simulate succeeded : réponse de forme propre, puis paiement succeeded', async () => {
    const payment = await create('succeeded');
    const simulation = await sandboxClient().payments.simulate(payment, { outcome: 'succeeded' });
    report('PaymentSimulation', simulation, shapes.simulation);
    expect(simulation.reference).toBe(payment.code);
    const final = await sandboxClient().payments.retrieve(payment.reference);
    report('Payment succeeded', final, shapes.succeededPayment);
  });

  it('simulate failed et expired : formes finales', async () => {
    const failed = await create('failed');
    await sandboxClient().payments.simulate(failed, { outcome: 'failed' });
    report(
      'Payment failed',
      await sandboxClient().payments.retrieve(failed.reference),
      shapes.failedPayment,
    );

    const expired = await create('expired');
    await sandboxClient().payments.simulate(expired, { outcome: 'expired' });
    report(
      'Payment expired',
      await sandboxClient().payments.retrieve(expired.reference),
      shapes.expiredPayment,
    );
  });

  it('une transaction résolue ne peut plus être simulée', async () => {
    const payment = await create('resolved');
    await sandboxClient().payments.simulate(payment, { outcome: 'succeeded' });
    const error = await rejection(
      sandboxClient().payments.simulate(payment, { outcome: 'failed' }),
    );
    expect(error).toBeInstanceOf(BadRequestError);
  });

  it('waitForFinal rend le paiement final', async () => {
    const payment = await create('wait');
    await sandboxClient().payments.simulate(payment, { outcome: 'succeeded' });
    const final = await sandboxClient().payments.waitForFinal(payment.reference, {
      timeoutMs: 30_000,
      initialIntervalMs: 2_000,
    });
    expect(final.status).toBe('succeeded');
  });

  it('USSD, carte et ALL : formes et moyen de paiement', async () => {
    const ussd = await create('ussd', { transactionType: 'USSD_PROMPT' });
    report('Payment USSD', ussd, shapes.pendingPayment);
    expect(ussd.paymentMethod).toBe('MOBILE_MONEY');

    const card = await create('card', { paymentMethod: 'CARD' });
    report('Payment carte', card, shapes.pendingPayment);
    expect(card.paymentMethod).toBe('CARD');

    const all = await create('all', { paymentMethod: 'ALL' });
    report('Payment ALL', all, shapes.pendingPayment);
    expect(all.paymentMethod).toBeNull();
  });

  it('GNF : taux de change et montant encaissé en XOF', async () => {
    const payment = await create('gnf', {
      amount: 100000,
      currency: 'GNF',
      country: 'GN',
      customerPhone: '+224621234567',
    });
    report('Payment GNF', payment, shapes.pendingPayment);
    expect(payment.currency).toBe('GNF');
    expect(payment.exchange).not.toBeNull();
    expect(payment.amountXOF).toBeLessThan(payment.amount);
  });

  it('idempotence : rejeu, puis contenu différent', async () => {
    const key = uniqueKey('idem');
    const first = await sandboxClient()
      .payments.create(BASE, { idempotencyKey: key })
      .withResponse();
    const replay = await sandboxClient()
      .payments.create(BASE, { idempotencyKey: key })
      .withResponse();
    expect(first.meta.idempotentReplayed).toBe(false);
    expect(replay.meta.idempotentReplayed).toBe(true);
    expect(replay.data.reference).toBe(first.data.reference);

    const error = await rejection(
      sandboxClient().payments.create({ ...BASE, amount: 2000 }, { idempotencyKey: key }),
    );
    expect(error).toBeInstanceOf(IdempotencyConflictError);
  });

  it('erreurs : validation serveur, paiement inconnu, clé invalide, route interdite', async () => {
    const invalid = await rejection(
      sandboxClient().payments.create(
        { ...BASE, amount: -5 },
        { validation: false, idempotencyKey: uniqueKey('bad') },
      ),
    );
    expect(invalid).toBeInstanceOf(BadRequestError);
    expect((invalid as BadRequestError).messages.length).toBeGreaterThan(0);

    const unknown = await rejection(
      sandboxClient().payments.retrieve('pay_00000000-0000-4000-8000-000000000000'),
    );
    expect(unknown).toBeInstanceOf(NotFoundError);

    const badKey = new Passerelle({
      apiKey: `sk_sandbox_${'x'.repeat(40)}`,
      fetch: throttledFetch(),
      logLevel: 'off',
      maxRetries: 0,
    });
    const unauthorized = await rejection(
      badKey.payments.retrieve('pay_00000000-0000-4000-8000-000000000000'),
    );
    expect(unauthorized).toBeInstanceOf(AuthenticationError);

    const forbidden = await rejection(sandboxClient().transactions.list());
    expect(forbidden).toBeInstanceOf(PermissionDeniedError);
  });

  it('montant de 1e12 : refusé par le SDK, et l API répond bien en erreur', async () => {
    // Le SDK refuse ce montant avant envoi. Ici on contourne la validation pour vérifier que la
    // raison de ce refus tient toujours : l'API répond 500 (au lieu de 400) à ce montant.
    const error = await rejection(
      sandboxClient().payments.create(
        { ...BASE, amount: 1e12 },
        { validation: false, maxRetries: 0, idempotencyKey: uniqueKey('big') },
      ),
    );
    expect(error).toBeInstanceOf(PasserelleAPIError);
    expect([400, 500]).toContain((error as PasserelleAPIError).status);
  });

  it('aucun avertissement du SDK avec une clé sandbox', () => {
    expect(sdkWarnings).toEqual([]);
  });
});
