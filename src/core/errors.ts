import { PasserelleError } from './error-base';
import type { PasserelleErrorOptions } from './error-base';
import type { KeyEnvironment } from './key';
import { redactHeaders, redactString, redactValue, truncate } from './redact';
import type { Payment } from '../types/payment';

export { PasserelleError } from './error-base';
export type { PasserelleErrorOptions } from './error-base';
export { WebhookSignatureVerificationError } from '../webhooks/errors';
export type { WebhookVerificationFailure } from '../webhooks/errors';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/* -------------------------------------------------------------------------- */
/* Configuration et validation                                                */
/* -------------------------------------------------------------------------- */

/** Configuration du client invalide (clé absente, baseUrl non https…). */
export class PasserelleConfigError extends PasserelleError {
  static override get errorName(): string {
    return 'PasserelleConfigError';
  }
}

export interface ValidationIssue {
  readonly field: string;
  readonly message: string;
}

/** Validation côté client : la requête n'a pas été envoyée. */
export class PasserelleValidationError extends PasserelleError {
  static override get errorName(): string {
    return 'PasserelleValidationError';
  }

  readonly issues: readonly ValidationIssue[];

  constructor(issues: readonly ValidationIssue[]) {
    super(
      `Requête invalide, rien n'a été envoyé : ${issues
        .map((issue) => `${issue.field} : ${issue.message}`)
        .join(' ; ')}`,
    );
    this.issues = Object.freeze(issues.map((issue) => Object.freeze({ ...issue })));
  }
}

/* -------------------------------------------------------------------------- */
/* Réseau                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * `not_sent` : l'échec est garanti antérieur à la transmission, la requête peut être renvoyée.
 * `unknown` : l'API a peut-être traité la requête. Ne jamais le présenter comme un échec.
 */
export type RequestOutcome = 'not_sent' | 'unknown';

// Codes garantis antérieurs à l'envoi du moindre octet HTTP : résolution DNS, connexion TCP,
// poignée de main TLS. Tout autre code (ECONNRESET, socket hang up, timeout…) reste `unknown`.
const NOT_SENT_CODES: ReadonlySet<string> = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

const MAX_CAUSE_DEPTH = 5;

/** Code d'erreur réseau, y compris niché dans `cause` (fetch d'undici : TypeError + cause.code). */
export function networkErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && isRecord(current); depth += 1) {
    const code = current['code'];
    if (typeof code === 'string' && code !== '') return code;
    current = current['cause'];
  }
  return undefined;
}

export function classifyRequestOutcome(code: string | undefined): RequestOutcome {
  return code !== undefined && NOT_SENT_CODES.has(code) ? 'not_sent' : 'unknown';
}

export interface ConnectionErrorParams {
  method: string;
  path: string;
  attempts: number;
  requestOutcome: RequestOutcome;
  /** Cause lisible, ex. `ECONNRESET`. */
  reason: string;
  idempotencyKey?: string | undefined;
  cause?: unknown;
}

function outcomeAdvice(outcome: RequestOutcome, idempotencyKey: string | undefined): string {
  if (outcome === 'not_sent') {
    return "La requête n'a pas été transmise : elle peut être renvoyée sans risque.";
  }
  return idempotencyKey !== undefined
    ? `Résultat inconnu : la requête a peut-être été traitée. Renvoyez-la avec la même clé d'idempotence (${idempotencyKey}) dans les 24 h, jamais avec une nouvelle clé.`
    : "Résultat inconnu : la requête a peut-être été traitée. Relisez l'état de la ressource avant toute nouvelle action.";
}

/** Échec réseau après épuisement des tentatives. Lire `requestOutcome` avant toute reprise. */
export class PasserelleConnectionError extends PasserelleError {
  static override get errorName(): string {
    return 'PasserelleConnectionError';
  }

  readonly requestOutcome: RequestOutcome;
  readonly method: string;
  readonly path: string;
  readonly attempts: number;
  readonly idempotencyKey: string | undefined;

  constructor(params: ConnectionErrorParams) {
    super(
      `Échec réseau sur ${params.method} ${params.path} (${params.reason}) après ${params.attempts} tentative(s). ${outcomeAdvice(params.requestOutcome, params.idempotencyKey)}`,
      'cause' in params ? { cause: params.cause } : undefined,
    );
    this.requestOutcome = params.requestOutcome;
    this.method = params.method;
    this.path = params.path;
    this.attempts = params.attempts;
    this.idempotencyKey = params.idempotencyKey;
  }
}

export type TimeoutErrorParams = Omit<ConnectionErrorParams, 'requestOutcome' | 'reason'> & {
  timeoutMs: number;
};

/** Délai dépassé : le résultat est toujours inconnu (la requête a pu partir). */
export class PasserelleTimeoutError extends PasserelleConnectionError {
  static override get errorName(): string {
    return 'PasserelleTimeoutError';
  }

  readonly timeoutMs: number;

  constructor(params: TimeoutErrorParams) {
    super({
      ...params,
      requestOutcome: 'unknown',
      reason: `délai de ${params.timeoutMs} ms dépassé`,
    });
    this.timeoutMs = params.timeoutMs;
  }
}

export type AbortErrorParams = Omit<ConnectionErrorParams, 'reason'>;

/** Requête annulée par l'AbortSignal fourni. Jamais relancée automatiquement. */
export class PasserelleAbortError extends PasserelleConnectionError {
  static override get errorName(): string {
    return 'PasserelleAbortError';
  }

  constructor(params: AbortErrorParams) {
    super({ ...params, reason: 'requête annulée par AbortSignal' });
  }
}

/* -------------------------------------------------------------------------- */
/* Helpers de vérification                                                    */
/* -------------------------------------------------------------------------- */

export type PaymentField = 'status' | 'isFinal' | 'livemode' | 'reference' | 'amount' | 'currency';

export interface PaymentMismatch {
  readonly field: PaymentField;
  readonly expected: unknown;
  readonly actual: unknown;
}

function formatValue(value: unknown): string {
  return value === undefined ? 'undefined' : JSON.stringify(value);
}

/** Levée par `assertPaid` : liste tous les écarts constatés, pas seulement le premier. */
export class PaymentVerificationError extends PasserelleError {
  static override get errorName(): string {
    return 'PaymentVerificationError';
  }

  readonly mismatches: readonly PaymentMismatch[];

  constructor(mismatches: readonly PaymentMismatch[]) {
    super(
      `Paiement non conforme, ne pas livrer : ${mismatches
        .map(
          (m) => `${m.field} (attendu ${formatValue(m.expected)}, reçu ${formatValue(m.actual)})`,
        )
        .join(' ; ')}.`,
    );
    this.mismatches = Object.freeze(mismatches.map((m) => Object.freeze({ ...m })));
  }
}

export interface PaymentWaitTimeoutParams {
  reference: string;
  timeoutMs: number;
  polls: number;
  lastPayment: Payment;
}

/**
 * Levée par `payments.waitForFinal` : le paiement est toujours `pending` à l'échéance.
 * Ce n'est PAS un échec de paiement ni un échec réseau : le client peut encore payer.
 * Relisez-le avec `payments.retrieve()` ou attendez son webhook.
 *
 * `lastPayment` (dernier état lu) est non énumérable : il contient des données client et ne
 * doit pas apparaître dans les logs d'erreur par accident.
 */
export class PaymentWaitTimeoutError extends PasserelleError {
  static override get errorName(): string {
    return 'PaymentWaitTimeoutError';
  }

  readonly reference: string;
  readonly timeoutMs: number;
  /** Nombre de lectures effectuées. */
  readonly polls: number;
  declare readonly lastPayment: Payment;

  constructor(params: PaymentWaitTimeoutParams) {
    super(
      `Le paiement ${params.reference} est toujours en attente après ${params.timeoutMs} ms (${params.polls} vérification(s)). Ce n'est pas un échec : lisez error.lastPayment, relisez-le avec payments.retrieve() ou attendez son webhook.`,
    );
    this.reference = params.reference;
    this.timeoutMs = params.timeoutMs;
    this.polls = params.polls;
    Object.defineProperty(this, 'lastPayment', { value: params.lastPayment, enumerable: false });
  }
}

export type UntrustedRedirectReason =
  'missing_url' | 'invalid_url' | 'insecure_protocol' | 'untrusted_host';

/** Levée par `getTrustedRedirectUrl` : redirection refusée. */
export class UntrustedRedirectError extends PasserelleError {
  static override get errorName(): string {
    return 'UntrustedRedirectError';
  }

  readonly reason: UntrustedRedirectReason;
  readonly host: string | undefined;

  constructor(reason: UntrustedRedirectReason, host?: string) {
    super(UntrustedRedirectError.describe(reason, host));
    this.reason = reason;
    this.host = host;
  }

  private static describe(reason: UntrustedRedirectReason, host: string | undefined): string {
    switch (reason) {
      case 'missing_url':
        return "redirectUrl vaut null : le paiement est déjà final, il n'y a plus de page de paiement.";
      case 'invalid_url':
        return "redirectUrl n'est pas une URL valide : redirection refusée.";
      case 'insecure_protocol':
        return "redirectUrl n'est pas en https : redirection refusée.";
      case 'untrusted_host':
        return `Hôte de redirection inattendu (${String(host)}) : redirection refusée. Vérifiez l'option trustedRedirectHosts.`;
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Erreurs HTTP                                                               */
/* -------------------------------------------------------------------------- */

export type APIErrorCode =
  | 'bad_request'
  | 'authentication_failed'
  | 'permission_denied'
  | 'not_found'
  | 'conflict'
  | 'idempotency_conflict'
  | 'rate_limited'
  | 'no_gateway_available'
  | 'internal_server_error'
  | 'unexpected_redirect'
  | 'invalid_response'
  | 'api_error';

export interface APIErrorParams {
  status: number;
  code: APIErrorCode;
  /** Messages de l'API, transmis tels quels (masqués). */
  messages: readonly string[];
  errorLabel?: string | undefined;
  method: string;
  path: string;
  attempts: number;
  idempotencyKey?: string | undefined;
  headers: Readonly<Record<string, string>>;
  rawBody?: unknown;
  hint?: string | undefined;
  retryAfterMs?: number | undefined;
}

function buildAPIMessage(params: APIErrorParams): string {
  const base = `${params.messages.join(' ; ')} (HTTP ${params.status}, ${params.method} ${params.path})`;
  return params.hint === undefined ? base : `${base} ${params.hint}`;
}

/** Réponse HTTP d'erreur. Utiliser `code` pour le matching, jamais le texte du message. */
export class PasserelleAPIError extends PasserelleError {
  static override get errorName(): string {
    return 'PasserelleAPIError';
  }

  readonly status: number;
  readonly code: APIErrorCode;
  readonly messages: readonly string[];
  /** Champ `error` du corps, ex. `"Bad Request"`. */
  readonly errorLabel: string | undefined;
  readonly method: string;
  /** Chemin sans query string. */
  readonly path: string;
  readonly attempts: number;
  readonly idempotencyKey: string | undefined;
  /** En-têtes de réponse, masqués. */
  readonly headers: Readonly<Record<string, string>>;
  /** Corps de réponse, copie masquée. */
  readonly rawBody: unknown;

  constructor(params: APIErrorParams) {
    super(buildAPIMessage(params));
    this.status = params.status;
    this.code = params.code;
    this.messages = Object.freeze([...params.messages]);
    this.errorLabel = params.errorLabel;
    this.method = params.method;
    this.path = params.path;
    this.attempts = params.attempts;
    this.idempotencyKey = params.idempotencyKey;
    this.headers = Object.freeze({ ...params.headers });
    this.rawBody = params.rawBody;
  }
}

export class BadRequestError extends PasserelleAPIError {
  static override get errorName(): string {
    return 'BadRequestError';
  }
}

export class AuthenticationError extends PasserelleAPIError {
  static override get errorName(): string {
    return 'AuthenticationError';
  }
}

/** 403 : compte suspendu, clé sandbox sur une route interdite, souscriptions non activées… */
export class PermissionDeniedError extends PasserelleAPIError {
  static override get errorName(): string {
    return 'PermissionDeniedError';
  }
}

export class NotFoundError extends PasserelleAPIError {
  static override get errorName(): string {
    return 'NotFoundError';
  }
}

export class ConflictError extends PasserelleAPIError {
  static override get errorName(): string {
    return 'ConflictError';
  }
}

/**
 * 409 sur une requête portant une clé d'idempotence. Deux causes documentées :
 * - même clé, contenu différent : erreur côté intégration, une nouvelle requête demande une nouvelle clé ;
 * - même clé, première requête encore en cours : attendre quelques secondes et renvoyer avec la même clé.
 *
 * L'API ne fournit pas de code machine pour les distinguer (GAP-04) : le SDK ne devine pas
 * et ne relance jamais automatiquement.
 *
 * @see https://docs.passerelle.abecedaire.tg/guides/idempotence
 */
export class IdempotencyConflictError extends ConflictError {
  static override get errorName(): string {
    return 'IdempotencyConflictError';
  }
}

export class RateLimitError extends PasserelleAPIError {
  static override get errorName(): string {
    return 'RateLimitError';
  }

  /** Délai d'attente conseillé, s'il a pu être déterminé. */
  readonly retryAfterMs: number | undefined;

  constructor(params: APIErrorParams) {
    super(params);
    this.retryAfterMs = params.retryAfterMs;
  }
}

/**
 * 503 sur une création : aucun partenaire éligible n'a réussi. Doc idempotence : une requête
 * refusée (503) n'est pas conservée, la renvoyer avec la même clé est sûr.
 */
export class NoGatewayAvailableError extends PasserelleAPIError {
  static override get errorName(): string {
    return 'NoGatewayAvailableError';
  }
}

export class InternalServerError extends PasserelleAPIError {
  static override get errorName(): string {
    return 'InternalServerError';
  }
}

/* -------------------------------------------------------------------------- */
/* Fabrique                                                                   */
/* -------------------------------------------------------------------------- */

export interface CreateAPIErrorInput {
  status: number;
  method: string;
  path: string;
  attempts: number;
  /** En-têtes de réponse bruts, noms en minuscules. */
  headers: Readonly<Record<string, string>>;
  /** Corps parsé, ou undefined si absent ou non JSON. */
  body: unknown;
  bodyText: string;
  keyEnvironment: KeyEnvironment;
  idempotencyKey?: string | undefined;
  retryAfterMs?: number | undefined;
}

// Doc (Authentification, « Ce que permet la clé sandbox ») : seules les routes paiements,
// souscriptions et /mcp sont accessibles, toute autre route répond 403.
const SANDBOX_KEY_ROUTES: readonly string[] = ['/payments', '/subscriptions', '/mcp'];

const SANDBOX_HINT =
  'La clé sandbox ne permet que les routes paiements et souscriptions : utilisez la clé de production pour /transactions, /settlements, /merchants et /health.';

// Doc (Souscriptions, « Activer les souscriptions ») : tant que ce n'est pas fait, POST /subscriptions répond 403.
const SUBSCRIPTIONS_HINT =
  'Les souscriptions sont peut-être désactivées : activez-les avec subscriptions.updateSettings({ enabled: true }).';

function stripQuery(path: string): string {
  const index = path.indexOf('?');
  return index === -1 ? path : path.slice(0, index);
}

function isCreation(method: string, path: string): boolean {
  return method === 'POST' && (path === '/payments' || path === '/subscriptions');
}

function hintFor(
  keyEnvironment: KeyEnvironment,
  status: number,
  method: string,
  path: string,
): string | undefined {
  if (status !== 403) return undefined;
  if (method === 'POST' && path === '/subscriptions') return SUBSCRIPTIONS_HINT;
  const allowed = SANDBOX_KEY_ROUTES.some(
    (route) => path === route || path.startsWith(`${route}/`),
  );
  return keyEnvironment === 'sandbox' && !allowed ? SANDBOX_HINT : undefined;
}

// Doc (Authentification, « Format d'erreur ») : `message` est une chaîne ou un tableau de chaînes.
function readErrorBody(body: unknown): { messages: string[]; errorLabel: string | undefined } {
  if (!isRecord(body)) return { messages: [], errorLabel: undefined };
  const message = body['message'];
  const candidates: unknown[] = Array.isArray(message) ? message : [message];
  const error = body['error'];
  return {
    messages: candidates.filter((m): m is string => typeof m === 'string' && m.trim() !== ''),
    errorLabel: typeof error === 'string' ? error : undefined,
  };
}

function fallbackMessages(status: number, bodyText: string): string[] {
  const text = bodyText.trim();
  return [
    text === ''
      ? `Réponse HTTP ${status} sans message.`
      : `Réponse HTTP ${status} : ${truncate(text)}`,
  ];
}

function rawBodyOf(input: CreateAPIErrorInput): unknown {
  if (input.body !== undefined && input.body !== null) return redactValue(input.body);
  const text = input.bodyText.trim();
  return text === '' ? undefined : truncate(redactString(text));
}

/** Construit l'erreur typée correspondant à une réponse HTTP d'erreur. */
export function createAPIError(input: CreateAPIErrorInput): PasserelleAPIError {
  const { status, method } = input;
  const path = stripQuery(input.path);
  const parsed = readErrorBody(input.body);
  const messages =
    parsed.messages.length > 0 ? parsed.messages : fallbackMessages(status, input.bodyText);

  const params: APIErrorParams = {
    status,
    code: 'api_error',
    messages: messages.map((m) => redactString(m)),
    errorLabel: parsed.errorLabel,
    method,
    path,
    attempts: input.attempts,
    idempotencyKey: input.idempotencyKey,
    headers: redactHeaders(input.headers),
    rawBody: rawBodyOf(input),
    hint: hintFor(input.keyEnvironment, status, method, path),
    retryAfterMs: input.retryAfterMs,
  };

  if (status >= 300 && status < 400) {
    const location = input.headers['location'];
    const target = location === undefined ? '' : ` vers ${redactString(location)}`;
    return new PasserelleAPIError({
      ...params,
      code: 'unexpected_redirect',
      messages: [
        `Redirection HTTP ${status} inattendue${target} : le SDK ne suit jamais les redirections, pour ne pas transmettre la clé API à un autre hôte.`,
      ],
    });
  }

  switch (status) {
    case 400:
      return new BadRequestError({ ...params, code: 'bad_request' });
    case 401:
      return new AuthenticationError({ ...params, code: 'authentication_failed' });
    case 403:
      return new PermissionDeniedError({ ...params, code: 'permission_denied' });
    case 404:
      return new NotFoundError({ ...params, code: 'not_found' });
    case 409:
      return input.idempotencyKey !== undefined
        ? new IdempotencyConflictError({ ...params, code: 'idempotency_conflict' })
        : new ConflictError({ ...params, code: 'conflict' });
    case 429:
      return new RateLimitError({ ...params, code: 'rate_limited' });
    default:
      break;
  }

  if (status === 503 && isCreation(method, path)) {
    return new NoGatewayAvailableError({ ...params, code: 'no_gateway_available' });
  }
  if (status >= 500) {
    return new InternalServerError({ ...params, code: 'internal_server_error' });
  }
  return new PasserelleAPIError(params);
}

export type { PasserelleErrorOptions as ErrorOptions };
