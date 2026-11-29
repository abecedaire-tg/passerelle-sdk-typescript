import { describe, expectTypeOf, it } from 'vitest';
import type { Payment, PaymentCreateParams, PaymentMethod, PaymentSource } from '../../src/types';

declare const payment: Payment;

describe('Payment (union discriminée)', () => {
  it('rétrécit les champs selon le statut', () => {
    if (payment.status === 'succeeded') {
      expectTypeOf(payment.isFinal).toEqualTypeOf<true>();
      expectTypeOf(payment.paidAt).toEqualTypeOf<string>();
      expectTypeOf(payment.paymentStatusUrl).toEqualTypeOf<string>();
      expectTypeOf(payment.redirectUrl).toEqualTypeOf<null>();
    }
    if (payment.status === 'pending') {
      expectTypeOf(payment.isFinal).toEqualTypeOf<false>();
      expectTypeOf(payment.paidAt).toEqualTypeOf<null>();
      expectTypeOf(payment.redirectUrl).toEqualTypeOf<string | null>();
    }
    if (payment.status === 'failed') {
      expectTypeOf(payment.failureReason).toEqualTypeOf<string | null>();
    }
    if (payment.isFinal) {
      expectTypeOf(payment.status).toEqualTypeOf<'succeeded' | 'failed' | 'expired'>();
    }
  });

  it('nullabilité fidèle', () => {
    expectTypeOf(payment.paymentMethod).toEqualTypeOf<PaymentMethod | null>();
    expectTypeOf(payment.operator).toEqualTypeOf<string | null>();
  });

  it('enum ouvert : autocomplétion et valeurs futures', () => {
    expectTypeOf<'direct'>().toExtend<PaymentSource>();
    expectTypeOf<'installment_v2'>().toExtend<PaymentSource>();
  });

  it('paramètres fermés', () => {
    expectTypeOf<{
      amount: 1;
      customerName: 'a';
      customerPhone: 'b';
      currency: 'USD';
    }>().not.toExtend<PaymentCreateParams>();
  });
});
