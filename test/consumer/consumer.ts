import {
  Passerelle,
  PasserelleValidationError,
  assertPaid,
  getTrustedRedirectUrl,
} from '@abecedaire/passerelle-sdk';
import type { Payment, PaymentCreateParams } from '@abecedaire/passerelle-sdk';
import {
  constructWebhookEvent,
  isPaymentWebhook,
  shouldApplyPaymentUpdate,
} from '@abecedaire/passerelle-sdk/webhooks';
import type { WebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';

export async function checkout(
  passerelle: Passerelle,
  params: PaymentCreateParams,
): Promise<string> {
  const payment: Payment = await passerelle.payments.create(params, {
    idempotencyKey: 'order-1-attempt-1',
  });
  if (payment.status === 'succeeded') {
    const paidAt: string = payment.paidAt;
    return paidAt;
  }
  return getTrustedRedirectUrl(payment);
}

export function ensurePaid(payment: Payment): void {
  assertPaid(payment, { livemode: true, reference: 'pay_1', amount: 1000, currency: 'XOF' });
}

export async function listAll(passerelle: Passerelle): Promise<number> {
  let count = 0;
  for await (const transaction of passerelle.transactions.list({ status: 'SUCCEEDED' })) {
    void transaction.reference;
    count += 1;
  }
  return count;
}

export function receive(rawBody: string, signature: string | undefined, secret: string): boolean {
  const event: WebhookEvent = constructWebhookEvent({ rawBody, signature, secret });
  return isPaymentWebhook(event) && shouldApplyPaymentUpdate(undefined, event).apply;
}

export function failingField(error: unknown): string | undefined {
  return error instanceof PasserelleValidationError ? error.issues[0]?.field : undefined;
}
