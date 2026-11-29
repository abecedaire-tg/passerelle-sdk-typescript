// Point d'entrée `@abecedaire/passerelle-sdk/webhooks`. Il n'importe jamais le client HTTP.
export { PasserelleError } from '../core/error-base';
export { WebhookSignatureVerificationError } from './errors';
export type { WebhookVerificationFailure } from './errors';
export { isPaymentWebhook, isSubscriptionEvent } from './events';
export type {
  PaymentWebhook,
  SubscriptionEventType,
  SubscriptionWebhookEvent,
  WebhookEvent,
} from './events';
export { constructWebhookEvent, parseUnverifiedWebhook, verifyWebhookSignature } from './verify';
export type { RawBody, VerifyWebhookParams } from './verify';
export { shouldApplyPaymentUpdate, shouldApplySubscriptionUpdate } from './updates';
export type {
  PaymentUpdateDecision,
  PaymentUpdateReason,
  PaymentUpdateState,
  SubscriptionUpdateDecision,
  SubscriptionUpdateReason,
  SubscriptionUpdateState,
} from './updates';
