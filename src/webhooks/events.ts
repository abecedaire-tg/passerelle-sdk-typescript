import type { OpenString } from '../types/common';
import type { Payment, PendingPayment } from '../types/payment';
import type { Subscription } from '../types/subscription';

/**
 * Webhook de paiement : le corps EST l'objet Paiement, sans enveloppe. Il n'est envoyé qu'une
 * fois la transaction résolue : jamais `pending`.
 *
 * `paymentMethod` peut valoir `null` dans un webhook authentique (paiement créé avec `ALL`) :
 * ne l'exigez jamais non nul. Le dernier statut reçu fait foi : un `succeeded` peut suivre un
 * `failed` ou un `expired`, jamais l'inverse.
 * @see https://docs.passerelle.abecedaire.tg/quickstart/configurer-webhooks
 */
export type PaymentWebhook = Exclude<Payment, PendingPayment>;

export type SubscriptionEventType = OpenString<
  | 'subscription.activated'
  | 'subscription.installment_due'
  | 'subscription.installment_paid'
  | 'subscription.installment_failed'
  | 'subscription.completed'
  | 'subscription.cancelled'
>;

/**
 * Événement de souscription, reçu sur l'adresse dédiée aux souscriptions (distincte de celle
 * des paiements), signé avec le même secret. Le paiement de la première échéance annonce
 * `subscription.activated` (et non `subscription.installment_paid`) ; les suivantes annoncent
 * `subscription.installment_paid`. Chaque requête porte `X-Passerelle-Event-Type`.
 * @see https://docs.passerelle.abecedaire.tg/guides/souscriptions#les-webhooks
 */
export interface SubscriptionWebhookEvent {
  readonly event: SubscriptionEventType;
  readonly subscription: Subscription;
  /** Numéro de l'échéance (subscription.installment_failed). */
  readonly installment?: number;
  /** Paiement concerné (subscription.installment_failed). */
  readonly payment?: Payment;
}

export type WebhookEvent = PaymentWebhook | SubscriptionWebhookEvent;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Événement de souscription : discriminé par la présence du champ `event`. */
export function isSubscriptionEvent(event: unknown): event is SubscriptionWebhookEvent {
  return isRecord(event) && typeof event['event'] === 'string';
}

/** Webhook de paiement : un objet Paiement (référence et statut), sans champ `event`. */
export function isPaymentWebhook(event: unknown): event is PaymentWebhook {
  return (
    isRecord(event) &&
    !isSubscriptionEvent(event) &&
    typeof event['reference'] === 'string' &&
    typeof event['status'] === 'string'
  );
}
