import { describe, expect, it } from 'vitest';
import {
  ConflictError,
  IdempotencyConflictError,
  NotFoundError,
  PasserelleAPIError,
  PermissionDeniedError,
} from '../../src/core/errors';
import type { SubscriptionCreateParams } from '../../src/types/subscription';
import { hasSandbox, rejection, sandboxClient, sdkWarnings, uniqueKey } from './helpers/live';
import { report } from './helpers/shape';
import * as shapes from './helpers/shapes';

const PARAMS: SubscriptionCreateParams = {
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
  description: 'test:live souscription',
  installment: { amount: 5000, intervalDays: 30, count: 3 },
  metadata: { orderId: 'live' },
};

describe.skipIf(!hasSandbox)('API réelle, clé sandbox : souscriptions', () => {
  it('cycle de vie complet : création, paiement, avance, annulation', async (ctx) => {
    const client = sandboxClient();
    const subscription = await Promise.resolve(
      client.subscriptions.create(PARAMS, { idempotencyKey: uniqueKey('sub') }),
    ).catch((error: unknown) => {
      if (error instanceof PermissionDeniedError) return undefined;
      throw error;
    });
    if (subscription === undefined) {
      return ctx.skip('Souscriptions non activées sur ce compte (PUT /subscriptions/settings).');
    }

    report('Subscription pending', subscription, shapes.subscription);
    expect(subscription.status).toBe('pending');
    expect(subscription.installments?.[1]?.payment).toBeNull();
    expect(subscription.installments?.[1]?.dueDate).toBeNull();

    const first = subscription.installments?.[0]?.payment;
    if (first === undefined || first === null) {
      throw new Error('La première échéance ne porte aucun paiement.');
    }
    report('Payment échéance 1', first, shapes.pendingPayment);
    expect(first.source).toBe('subscription');

    // Une échéance ne se paie que dans l'ordre.
    const outOfOrder = await rejection(
      client.subscriptions.requestInstallmentPayment(subscription.reference, 3),
    );
    expect(outOfOrder).toBeInstanceOf(ConflictError);
    expect(outOfOrder).not.toBeInstanceOf(IdempotencyConflictError);

    await client.payments.simulate(first, { outcome: 'succeeded' });
    const active = await client.subscriptions.retrieve(subscription.reference);
    report('Subscription active', active, shapes.subscription);
    expect(active.status).toBe('active');
    expect(active.activatedAt).toBeTypeOf('string');

    const advanced = await client.subscriptions.sandboxAdvance(subscription.reference);
    report('Subscription avancée', advanced, shapes.subscription);
    expect(advanced.nextInstallment?.status).toBe('due');

    const second = await client.subscriptions.requestInstallmentPayment(subscription.reference, 2);
    report('Payment échéance 2', second, shapes.pendingPayment);
    expect(second.subscription?.installment).toBe(2);

    const cancelled = await client.subscriptions.cancel(subscription.reference);
    report('Subscription annulée', cancelled, shapes.subscription);
    expect(cancelled.status).toBe('cancelled');

    const again = await rejection(client.subscriptions.cancel(subscription.reference));
    expect(again).toBeInstanceOf(ConflictError);
    const afterCancel = await rejection(
      client.subscriptions.sandboxAdvance(subscription.reference),
    );
    expect(afterCancel).toBeInstanceOf(ConflictError);
  });

  it('souscription inconnue : NotFoundError', async () => {
    const error = await rejection(
      sandboxClient().subscriptions.retrieve('sub_00000000-0000-4000-8000-000000000000'),
    );
    expect(error).toBeInstanceOf(NotFoundError);
  });

  it('la liste exige la clé de production : 403 avec la clé sandbox', async () => {
    const error = await rejection(sandboxClient().subscriptions.list());
    expect(error).toBeInstanceOf(PasserelleAPIError);
    expect((error as PasserelleAPIError).status).toBe(403);
  });

  it('aucun avertissement du SDK avec une clé sandbox', () => {
    expect(sdkWarnings).toEqual([]);
  });
});
