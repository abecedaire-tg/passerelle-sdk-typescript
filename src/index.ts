export { VERSION } from './core/version';

export {
  AuthenticationError,
  BadRequestError,
  ConflictError,
  IdempotencyConflictError,
  InternalServerError,
  NoGatewayAvailableError,
  NotFoundError,
  PasserelleAPIError,
  PasserelleConfigError,
  PasserelleConnectionError,
  PasserelleError,
  PasserelleTimeoutError,
  PasserelleValidationError,
  PaymentVerificationError,
  PermissionDeniedError,
  RateLimitError,
  UntrustedRedirectError,
  WebhookSignatureVerificationError,
} from './core/errors';

export type {
  APIErrorCode,
  PasserelleErrorOptions,
  PaymentField,
  PaymentMismatch,
  RequestOutcome,
  UntrustedRedirectReason,
  ValidationIssue,
  WebhookVerificationFailure,
} from './core/errors';

export type { KeyEnvironment } from './core/key';
