// Point d'entrée `@abecedaire/passerelle-sdk/webhooks`.
// Il n'importe jamais le client HTTP.
export { PasserelleError } from '../core/error-base';
export { WebhookSignatureVerificationError } from './errors';
export type { WebhookVerificationFailure } from './errors';
