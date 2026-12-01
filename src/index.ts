export { VERSION } from './core/version';

export { Passerelle } from './client';
export type { PasserelleSummary } from './client';
export type { PasserelleOptions } from './core/config';
export type { LogLevelSetting, Logger, PasserelleWarning } from './core/logger';
export type { Health } from './resources/health';
export type { SandboxOnlyOptions } from './resources/guards';
export type {
  Payments,
  SimulateOptions,
  SimulateTarget,
  WaitForFinalOptions,
} from './resources/payments';
export type { Subscriptions } from './resources/subscriptions';
export type { MerchantEnvironment, Merchants } from './resources/merchants';
export type { Settlements } from './resources/settlements';
export type { Transactions } from './resources/transactions';
export {
  assertLivePaid,
  assertPaid,
  getTrustedRedirectUrl,
  isLivePaid,
} from './helpers/payment-guards';
export type {
  LivePaymentExpectation,
  PaymentExpectation,
  TrustedRedirectOptions,
} from './helpers/payment-guards';
export type * from './types';
export { APIPromise } from './core/api-promise';
export type { APIResponse, ResponseMeta } from './core/api-promise';
export { Page, PagePromise } from './core/pagination';
export type { PaginationParams } from './core/pagination';
export type { RateLimitInfo } from './core/headers';
export type {
  AppInfo,
  LogLevel,
  RequestHookInfo,
  RequestOptions,
  ResponseHookInfo,
} from './core/request';
export type {
  AbortSignalLike,
  FetchLike,
  FetchLikeInit,
  FetchLikeResponse,
} from './core/transport';

export {
  AuthenticationError,
  BadRequestError,
  ConflictError,
  IdempotencyConflictError,
  InternalServerError,
  NoGatewayAvailableError,
  NotFoundError,
  PasserelleAPIError,
  PasserelleAbortError,
  PasserelleConfigError,
  PasserelleConnectionError,
  PasserelleError,
  PasserelleTimeoutError,
  PasserelleValidationError,
  PaymentVerificationError,
  PaymentWaitTimeoutError,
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

export type {
  PaymentWebhook,
  SubscriptionEventType,
  SubscriptionWebhookEvent,
  WebhookEvent,
} from './webhooks/events';

export type {
  PaymentUpdateDecision,
  PaymentUpdateReason,
  PaymentUpdateState,
  SubscriptionUpdateDecision,
  SubscriptionUpdateReason,
  SubscriptionUpdateState,
} from './webhooks/updates';
