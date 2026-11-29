import { describe, expect, it } from 'vitest';
import { isPaymentWebhook, isSubscriptionEvent } from '../../../src/webhooks/events';
import { loadFixture } from '../helpers/fixtures';

const PAYMENT = loadFixture('payment-succeeded-xof');
const SUBSCRIPTION_EVENT = {
  event: 'subscription.installment_failed',
  subscription: loadFixture('subscription-active'),
  installment: 2,
  payment: loadFixture('payment-pending-xof'),
};

describe('guards d événements', () => {
  it('webhook de paiement', () => {
    expect(isPaymentWebhook(PAYMENT)).toBe(true);
    expect(isSubscriptionEvent(PAYMENT)).toBe(false);
  });

  it('événement de souscription', () => {
    expect(isSubscriptionEvent(SUBSCRIPTION_EVENT)).toBe(true);
    expect(isPaymentWebhook(SUBSCRIPTION_EVENT)).toBe(false);
  });

  it('paymentMethod null : toujours un webhook de paiement valide', () => {
    expect(isPaymentWebhook({ ...(PAYMENT as object), paymentMethod: null })).toBe(true);
  });

  it('événement de souscription inconnu : reconnu (enum ouvert)', () => {
    expect(isSubscriptionEvent({ event: 'subscription.paused', subscription: {} })).toBe(true);
  });

  it.each([null, undefined, 'texte', [], {}, { reference: 1, status: 'succeeded' }, { event: 42 }])(
    'valeur inattendue %j : ni l un ni l autre',
    (value) => {
      expect(isPaymentWebhook(value)).toBe(false);
      expect(isSubscriptionEvent(value)).toBe(false);
    },
  );
});
