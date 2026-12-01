import type { APIResponse } from './api-promise';
import {
  PasserelleAPIError,
  PasserelleAbortError,
  PasserelleConnectionError,
  PasserelleTimeoutError,
  PasserelleValidationError,
  createAPIError,
} from './errors';
import type { ValidationIssue } from './errors';
import { parseRateLimit, parseRetryAfter, parseWarnings } from './headers';
import { generateIdempotencyKey, isValidIdempotencyKey } from './idempotency';
import type { KeyEnvironment } from './key';
import { redactHeaders, redactString, truncate } from './redact';
import { backoffDelay, isRetryableStatus } from './retry';
import { TransportFailure, networkFailure } from './transport/types';
import type {
  AbortSignalLike,
  HttpMethod,
  Transport,
  TransportFailureKind,
  TransportResponse,
} from './transport/types';
import { VERSION } from './version';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface RequestHookInfo {
  readonly method: HttpMethod;
  /** Chemin sans query string. */
  readonly path: string;
  readonly attempt: number;
  readonly idempotencyKey: string | undefined;
}

export interface ResponseHookInfo extends RequestHookInfo {
  /** undefined si aucune réponse HTTP n'a été reçue. */
  readonly status: number | undefined;
  readonly durationMs: number;
  readonly failure: TransportFailureKind | undefined;
}

/** Options acceptées par chaque méthode de ressource. */
export interface RequestOptions {
  /** Uniquement payments.create et subscriptions.create. Une clé par tentative de paiement. */
  idempotencyKey?: string | undefined;
  timeoutMs?: number | undefined;
  /** Entier de 0 à 10. */
  maxRetries?: number | undefined;
  /** Force le retry d'une écriture non idempotente (cancel, simulate…). */
  retry?: boolean | undefined;
  /** false : laisse le serveur trancher, sans validation côté client. */
  validation?: boolean | undefined;
  signal?: AbortSignalLike | undefined;
  /** Authorization et Idempotency-Key ne peuvent pas être remplacés. */
  headers?: Readonly<Record<string, string>> | undefined;
}

/** Dépendances d'exécution, fournies par le client (injectables en test). */
export interface RequestContext {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly keyEnvironment: KeyEnvironment;
  readonly transport: Transport;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly autoIdempotency: boolean;
  /** Validations côté client (option `validation` du client). */
  readonly validation: boolean;
  /** undefined dans un navigateur : l'en-tête n'est alors pas envoyé. */
  readonly userAgent: string | undefined;
  readonly defaultHeaders: Readonly<Record<string, string>>;
  readonly log: (
    level: LogLevel,
    message: string,
    data?: Readonly<Record<string, unknown>>,
  ) => void;
  /** Avertissement de l'API (en-tête Passerelle-Warning). */
  readonly emitWarning: (message: string) => void;
  /** Avertissement émis par le SDK lui-même. */
  readonly emitSdkWarning: (message: string) => void;
  readonly onRequest: ((info: RequestHookInfo) => void) | undefined;
  readonly onResponse: ((info: ResponseHookInfo) => void) | undefined;
  readonly sleep: (ms: number, signal?: AbortSignalLike) => Promise<void>;
  readonly random: () => number;
  readonly now: () => number;
}

export type QueryValue = string | number | boolean | Date | null | undefined;

export interface RequestSpec {
  readonly method: HttpMethod;
  /** Chemin déjà encodé (voir pathParam), commençant par `/`. */
  readonly path: string;
  readonly query?: Readonly<Record<string, QueryValue>> | undefined;
  /** Corps JSON ; undefined : aucun corps. */
  readonly body?: unknown;
  /** true pour POST /payments et POST /subscriptions : en-tête Idempotency-Key accepté. */
  readonly idempotent?: boolean | undefined;
  /** false : aucune authentification envoyée (route publique, ex. simulate). Défaut : true. */
  readonly authenticated?: boolean | undefined;
}

// Doc (Idempotence et Authentification) : ces deux en-têtes sont gérés par le SDK seul.
const PROTECTED_HEADERS: readonly string[] = ['authorization', 'idempotency-key'];
const MAX_RETRIES_LIMIT = 10;
const MAX_TIMEOUT_MS = 2_147_483_647; // plafond de setTimeout

/* -------------------------------------------------------------------------- */
/* Validation et sérialisation                                                */
/* -------------------------------------------------------------------------- */

export function isValidMaxRetries(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_RETRIES_LIMIT
  );
}

export function isValidTimeout(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_TIMEOUT_MS
  );
}

export function protectedHeaderNames(headers: Readonly<Record<string, string>>): string[] {
  return Object.keys(headers).filter((name) => PROTECTED_HEADERS.includes(name.toLowerCase()));
}

function validateOptions(spec: RequestSpec, options: RequestOptions): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (options.idempotencyKey !== undefined) {
    if (spec.idempotent !== true) {
      issues.push({
        field: 'idempotencyKey',
        message: "n'est accepté que par payments.create et subscriptions.create",
      });
    } else if (!isValidIdempotencyKey(options.idempotencyKey)) {
      issues.push({ field: 'idempotencyKey', message: '1 à 255 caractères visibles, sans espace' });
    }
  }
  if (options.maxRetries !== undefined && !isValidMaxRetries(options.maxRetries)) {
    issues.push({ field: 'maxRetries', message: `entier entre 0 et ${MAX_RETRIES_LIMIT}` });
  }
  if (options.timeoutMs !== undefined && !isValidTimeout(options.timeoutMs)) {
    issues.push({ field: 'timeoutMs', message: 'nombre de millisecondes strictement positif' });
  }
  for (const name of protectedHeaderNames(options.headers ?? {})) {
    issues.push({
      field: `headers.${name}`,
      message: 'géré par le SDK, ne peut pas être remplacé',
    });
  }
  return issues;
}

/** Paramètre de chemin : identifiant non vide, sans `/`, encodé. */
export function pathParam(field: string, value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.trim() === '' ||
    value === '.' ||
    value === '..' ||
    value.includes('/')
  ) {
    throw new PasserelleValidationError([
      { field, message: 'doit être un identifiant non vide, sans « / »' },
    ]);
  }
  return encodeURIComponent(value);
}

/** Numéro d'échéance : entier ≥ 1. */
export function sequenceParam(field: string, value: unknown): string {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new PasserelleValidationError([
      { field, message: 'doit être un entier supérieur ou égal à 1' },
    ]);
  }
  return String(value);
}

/** Query string : valeurs undefined/null ignorées, dates en ISO 8601, booléens en true/false. */
export function serializeQuery(query: Readonly<Record<string, QueryValue>> | undefined): string {
  if (query === undefined) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) {
        throw new PasserelleValidationError([{ field: key, message: 'date invalide' }]);
      }
      params.append(key, value.toISOString());
    } else {
      params.append(key, String(value));
    }
  }
  const serialized = params.toString();
  return serialized === '' ? '' : `?${serialized}`;
}

function serializeBody(body: unknown): string | undefined {
  if (body === undefined) return undefined;
  try {
    return JSON.stringify(body);
  } catch {
    throw new PasserelleValidationError([
      { field: 'body', message: 'non sérialisable en JSON (référence circulaire ou BigInt)' },
    ]);
  }
}

function tryParseJson(text: string): unknown {
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function buildHeaders(
  ctx: RequestContext,
  options: RequestOptions,
  idempotencyKey: string | undefined,
  hasBody: boolean,
  authenticated: boolean,
): Record<string, string> {
  const headers: Record<string, string> = {};
  const assign = (source: Readonly<Record<string, string>>): void => {
    for (const [name, value] of Object.entries(source)) headers[name.toLowerCase()] = value;
  };
  assign(ctx.defaultHeaders);
  assign(options.headers ?? {});
  headers['accept'] = 'application/json';
  if (hasBody) headers['content-type'] = 'application/json';
  if (ctx.userAgent !== undefined) headers['user-agent'] = ctx.userAgent;
  if (idempotencyKey !== undefined) headers['idempotency-key'] = idempotencyKey;
  // En dernier : rien ne peut remplacer l'authentification.
  if (authenticated) headers['authorization'] = `Bearer ${ctx.apiKey}`;
  return headers;
}

/* -------------------------------------------------------------------------- */
/* User-Agent                                                                 */
/* -------------------------------------------------------------------------- */

export interface AppInfo {
  name: string;
  version?: string | undefined;
}

export function detectNodeVersion(global: unknown = globalThis): string | undefined {
  const runtime = global as { process?: { versions?: { node?: unknown } } };
  const version = runtime.process?.versions?.node;
  return typeof version === 'string' ? version : undefined;
}

function token(value: string): string {
  return value.replace(/[^A-Za-z0-9._~-]/g, '-') || 'app';
}

export function formatUserAgent(nodeVersion: string | undefined, appInfo?: AppInfo): string {
  const parts = [
    `passerelle-sdk-typescript/${VERSION}`,
    nodeVersion === undefined ? 'runtime/inconnu' : `node/${nodeVersion}`,
  ];
  if (appInfo !== undefined) {
    parts.push(
      appInfo.version === undefined
        ? token(appInfo.name)
        : `${token(appInfo.name)}/${token(appInfo.version)}`,
    );
  }
  return parts.join(' ');
}

export function buildUserAgent(appInfo?: AppInfo): string {
  return formatUserAgent(detectNodeVersion(), appInfo);
}

/* -------------------------------------------------------------------------- */
/* Exécution                                                                  */
/* -------------------------------------------------------------------------- */

interface AttemptContext {
  readonly method: HttpMethod;
  readonly path: string;
  readonly attempts: number;
  readonly idempotencyKey: string | undefined;
}

function runHook<I>(ctx: RequestContext, hook: ((info: I) => void) | undefined, info: I): void {
  if (hook === undefined) return;
  try {
    hook(info);
  } catch (error) {
    ctx.log('warn', 'Un hook onRequest/onResponse a levé une exception, ignorée.', {
      error: error instanceof Error ? redactString(error.message) : 'valeur non Error',
    });
  }
}

function emitWarnings(
  ctx: RequestContext,
  headers: Readonly<Record<string, string>>,
): readonly string[] {
  const warnings = parseWarnings(headers);
  for (const warning of warnings) ctx.emitWarning(warning);
  return warnings;
}

function parseSuccessBody(response: TransportResponse, attempt: AttemptContext): unknown {
  const text = response.bodyText;
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // Un 2xx illisible : l'opération a peut-être réussi, ne jamais le présenter comme un échec.
    throw new PasserelleAPIError({
      status: response.status,
      code: 'invalid_response',
      messages: [
        `Réponse HTTP ${response.status} illisible (JSON invalide) : l'opération a peut-être été exécutée, relisez l'état de la ressource avant toute nouvelle action.`,
      ],
      method: attempt.method,
      path: attempt.path,
      attempts: attempt.attempts,
      idempotencyKey: attempt.idempotencyKey,
      headers: redactHeaders(response.headers),
      rawBody: truncate(redactString(text)),
    });
  }
}

function buildSuccess<T>(
  ctx: RequestContext,
  response: TransportResponse,
  attempt: AttemptContext,
): APIResponse<T> {
  const data = parseSuccessBody(response, attempt);
  const warnings = emitWarnings(ctx, response.headers);
  return {
    // Aucune transformation : les données sont celles de l'API, telles quelles.
    data: data as T,
    meta: Object.freeze({
      status: response.status,
      // L'API n'envoie pas x-request-id : l'identifiant observé est celui de son hébergeur.
      requestId: response.headers['x-request-id'] ?? response.headers['x-railway-request-id'],
      idempotencyKey: attempt.idempotencyKey,
      idempotentReplayed: response.headers['idempotent-replayed'] === 'true',
      warnings,
      rateLimit: parseRateLimit(response.headers, ctx.now()),
      attempts: attempt.attempts,
      headers: Object.freeze(redactHeaders(response.headers)),
    }),
  };
}

function toConnectionError(
  failure: TransportFailure,
  attempt: AttemptContext,
  timeoutMs: number,
  outcomeUnknown: boolean,
): PasserelleConnectionError {
  const base = {
    method: attempt.method,
    path: attempt.path,
    attempts: attempt.attempts,
    idempotencyKey: attempt.idempotencyKey,
    cause: failure.originalError,
  };
  const requestOutcome = outcomeUnknown ? 'unknown' : 'not_sent';
  if (failure.kind === 'timeout') return new PasserelleTimeoutError({ ...base, timeoutMs });
  if (failure.kind === 'aborted') return new PasserelleAbortError({ ...base, requestOutcome });
  return new PasserelleConnectionError({
    ...base,
    requestOutcome,
    reason: failure.code ?? 'erreur réseau',
  });
}

async function pause(
  ctx: RequestContext,
  delayMs: number,
  signal: AbortSignalLike | undefined,
  attempt: AttemptContext,
  outcomeUnknown: boolean,
): Promise<void> {
  ctx.log('debug', 'Nouvelle tentative programmée', {
    method: attempt.method,
    path: attempt.path,
    attempt: attempt.attempts,
    delayMs,
  });
  try {
    await ctx.sleep(delayMs, signal);
  } catch (error) {
    throw new PasserelleAbortError({
      method: attempt.method,
      path: attempt.path,
      attempts: attempt.attempts,
      idempotencyKey: attempt.idempotencyKey,
      requestOutcome: outcomeUnknown ? 'unknown' : 'not_sent',
      cause: error,
    });
  }
}

/**
 * Exécute une requête avec la politique de retry du SDK :
 * - GET : toujours relançable ;
 * - créations (POST /payments, POST /subscriptions) : relançables uniquement avec Idempotency-Key,
 *   la même clé étant réutilisée à chaque tentative ;
 * - autres écritures : jamais, sauf `retry: true`.
 */
export async function executeRequest<T>(
  ctx: RequestContext,
  spec: RequestSpec,
  options: RequestOptions = {},
): Promise<APIResponse<T>> {
  const issues = validateOptions(spec, options);
  if (issues.length > 0) throw new PasserelleValidationError(issues);

  const { method, path } = spec;
  const idempotencyKey =
    spec.idempotent === true
      ? (options.idempotencyKey ??
        (ctx.autoIdempotency ? await generateIdempotencyKey() : undefined))
      : undefined;
  const body = serializeBody(spec.body);
  const url = `${ctx.baseUrl}${path}${serializeQuery(spec.query)}`;
  const headers = buildHeaders(
    ctx,
    options,
    idempotencyKey,
    body !== undefined,
    spec.authenticated !== false,
  );
  const timeoutMs = options.timeoutMs ?? ctx.timeoutMs;
  const retryable =
    method === 'GET' ||
    (spec.idempotent === true && idempotencyKey !== undefined) ||
    options.retry === true;
  const maxRetries = retryable ? (options.maxRetries ?? ctx.maxRetries) : 0;

  // true dès qu'une tentative a pu être traitée par l'API : l'erreur finale ne pourra plus
  // affirmer que rien n'a été transmis, même si la dernière tentative a échoué avant l'envoi.
  let outcomeUnknown = false;

  for (let attempt = 1; ; attempt += 1) {
    const attemptContext: AttemptContext = { method, path, attempts: attempt, idempotencyKey };
    const hookInfo: RequestHookInfo = { method, path, attempt, idempotencyKey };
    runHook(ctx, ctx.onRequest, hookInfo);
    ctx.log('debug', 'Requête Passerelle envoyée', { method, path, attempt, idempotencyKey });
    const startedAt = ctx.now();

    let response: TransportResponse;
    try {
      response = await ctx.transport.send({
        method,
        url,
        headers,
        body,
        timeoutMs,
        signal: options.signal,
      });
    } catch (error) {
      const failure = error instanceof TransportFailure ? error : networkFailure(error);
      if (failure.requestOutcome === 'unknown') outcomeUnknown = true;
      const durationMs = ctx.now() - startedAt;
      runHook(ctx, ctx.onResponse, {
        ...hookInfo,
        status: undefined,
        durationMs,
        failure: failure.kind,
      });
      ctx.log('debug', 'Échec de transport', {
        method,
        path,
        attempt,
        kind: failure.kind,
        code: failure.code,
        durationMs,
      });
      if (failure.kind !== 'aborted' && attempt <= maxRetries) {
        await pause(
          ctx,
          backoffDelay(attempt - 1, ctx.random),
          options.signal,
          attemptContext,
          outcomeUnknown,
        );
        continue;
      }
      throw toConnectionError(failure, attemptContext, timeoutMs, outcomeUnknown);
    }

    const durationMs = ctx.now() - startedAt;
    runHook(ctx, ctx.onResponse, {
      ...hookInfo,
      status: response.status,
      durationMs,
      failure: undefined,
    });
    ctx.log('debug', 'Réponse Passerelle reçue', {
      method,
      path,
      attempt,
      status: response.status,
      durationMs,
    });

    if (response.status >= 200 && response.status < 300) {
      return buildSuccess<T>(ctx, response, attemptContext);
    }

    const retryAfterMs =
      response.status === 429 ? parseRetryAfter(response.headers, ctx.now()) : undefined;

    if (isRetryableStatus(response.status) && attempt <= maxRetries) {
      // 429 : non traité. 503 sur une création : doc idempotence, une requête refusée n'est pas
      // conservée. Tout autre 5xx : l'API ou un intermédiaire a pu traiter la requête.
      const notProcessed =
        response.status === 429 || (response.status === 503 && spec.idempotent === true);
      if (!notProcessed) outcomeUnknown = true;
      await pause(
        ctx,
        retryAfterMs ?? backoffDelay(attempt - 1, ctx.random),
        options.signal,
        attemptContext,
        outcomeUnknown,
      );
      continue;
    }

    emitWarnings(ctx, response.headers);
    throw createAPIError({
      status: response.status,
      method,
      path,
      attempts: attempt,
      headers: response.headers,
      body: tryParseJson(response.bodyText),
      bodyText: response.bodyText,
      keyEnvironment: ctx.keyEnvironment,
      idempotencyKey,
      retryAfterMs,
    });
  }
}
