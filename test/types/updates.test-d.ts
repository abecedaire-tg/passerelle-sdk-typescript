import { describe, expectTypeOf, it } from 'vitest';
import { shouldApplyPaymentUpdate, shouldApplySubscriptionUpdate } from '../../src/webhooks';
import type { PaymentUpdateReason, PaymentWebhook } from '../../src/webhooks';
import type { Payment, Subscription } from '../../src/types';

declare const payment: Payment;
declare const webhook: PaymentWebhook;
declare const subscription: Subscription;

describe('helpers de fusion', () => {
  it("acceptent les objets de l'API sans conversion", () => {
    expectTypeOf(shouldApplyPaymentUpdate).toBeCallableWith(payment, webhook);
    expectTypeOf(shouldApplyPaymentUpdate).toBeCallableWith(undefined, payment);
    expectTypeOf(shouldApplySubscriptionUpdate).toBeCallableWith(subscription, subscription);
  });

  it('raison fermée', () => {
    expectTypeOf(
      shouldApplyPaymentUpdate(payment, webhook).reason,
    ).toEqualTypeOf<PaymentUpdateReason>();
  });
});
