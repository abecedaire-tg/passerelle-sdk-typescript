import { describe, expectTypeOf, it } from 'vitest';
import { isSubscriptionEvent } from '../../src/webhooks';
import type { PaymentWebhook, WebhookEvent } from '../../src/webhooks';
import type { PaymentMethod } from '../../src/types';

declare const event: WebhookEvent;

describe('WebhookEvent', () => {
  it('le guard sépare souscriptions et paiements', () => {
    if (isSubscriptionEvent(event)) {
      expectTypeOf(event.subscription.reference).toEqualTypeOf<string>();
      expectTypeOf(event.installment).toEqualTypeOf<number | undefined>();
    } else {
      expectTypeOf(event).toEqualTypeOf<PaymentWebhook>();
    }
  });

  it('un webhook de paiement n est jamais pending', () => {
    expectTypeOf<PaymentWebhook['status']>().toEqualTypeOf<'succeeded' | 'failed' | 'expired'>();
    expectTypeOf<PaymentWebhook['isFinal']>().toEqualTypeOf<true>();
  });

  it('paymentMethod peut être null', () => {
    expectTypeOf<PaymentWebhook['paymentMethod']>().toEqualTypeOf<PaymentMethod | null>();
  });
});
