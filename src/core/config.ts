import { PasserelleConfigError } from './errors';
import { detectKeyEnvironment, isValidApiKeyFormat } from './key';
import type { KeyEnvironment } from './key';
import { LOG_LEVELS } from './logger';
import type { LogLevelSetting, Logger, PasserelleWarning } from './logger';
import { isValidMaxRetries, isValidTimeout, protectedHeaderNames } from './request';
import type { AppInfo, RequestHookInfo, ResponseHookInfo } from './request';
import type { FetchLike } from './transport/types';

export const DEFAULT_BASE_URL = 'https://api.passerelle.abecedaire.tg';
export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_RETRIES = 2;
export const DEFAULT_TRUSTED_REDIRECT_HOSTS: readonly string[] = ['passerelle.abecedaire.tg'];
export const API_KEY_ENV = 'PASSERELLE_API_KEY';

export interface PasserelleOptions {
  /** Clé secrète. Défaut : variable d'environnement PASSERELLE_API_KEY. */
  apiKey?: string;
  /** Défaut : https://api.passerelle.abecedaire.tg. */
  baseUrl?: string;
  /** Délai total par tentative. Défaut : 60 000 ms. */
  timeoutMs?: number;
  /** Défaut : 2. */
  maxRetries?: number;
  /** Clé d'idempotence générée pour les créations sans clé fournie. Défaut : true. */
  autoIdempotency?: boolean;
  /** Validations côté client. Défaut : true. */
  validation?: boolean;
  fetch?: FetchLike;
  /** Défaut : console. */
  logger?: Logger;
  /** Défaut : 'warn'. */
  logLevel?: LogLevelSetting;
  onWarning?: (warning: PasserelleWarning) => void;
  onRequest?: (info: RequestHookInfo) => void;
  onResponse?: (info: ResponseHookInfo) => void;
  /** Ajouté au User-Agent. */
  appInfo?: AppInfo;
  /** Ne peut remplacer ni Authorization ni Idempotency-Key. */
  defaultHeaders?: Readonly<Record<string, string>>;
  /** Hôtes acceptés pour redirectUrl. Défaut : ['passerelle.abecedaire.tg']. */
  trustedRedirectHosts?: readonly string[];
  /** http:// autorisé pour localhost uniquement (tests). */
  allowInsecureHttp?: boolean;
  /** Autorise l'usage dans un navigateur : la clé y serait lisible par tous. */
  dangerouslyAllowBrowser?: boolean;
}

export interface ResolvedConfig {
  readonly apiKey: string;
  readonly keyEnvironment: KeyEnvironment;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly autoIdempotency: boolean;
  readonly validation: boolean;
  readonly fetch: FetchLike | undefined;
  readonly logger: Logger;
  readonly logLevel: LogLevelSetting;
  readonly onWarning: ((warning: PasserelleWarning) => void) | undefined;
  readonly onRequest: ((info: RequestHookInfo) => void) | undefined;
  readonly onResponse: ((info: ResponseHookInfo) => void) | undefined;
  readonly appInfo: AppInfo | undefined;
  readonly defaultHeaders: Readonly<Record<string, string>>;
  readonly trustedRedirectHosts: readonly string[];
  readonly isBrowser: boolean;
}

type Env = Readonly<Record<string, string | undefined>>;

const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

// Doc (Authentification, « Et une clé publique ? ») : clés secrètes, à utiliser uniquement côté serveur.
const BROWSER_MESSAGE =
  "Le SDK Passerelle ne s'utilise que côté serveur : la clé API est secrète. Créez le paiement sur votre serveur, puis redirigez le client vers redirectUrl. Pour passer outre en connaissance de cause : dangerouslyAllowBrowser: true.";

export function readProcessEnv(scope: unknown = globalThis): Env {
  return (scope as { process?: { env?: Env } }).process?.env ?? {};
}

export function detectBrowser(global: unknown): boolean {
  const scope = global as { window?: unknown; document?: unknown };
  return scope.window !== undefined && scope.document !== undefined;
}

function isLogger(value: unknown): value is Logger {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return ['debug', 'info', 'warn', 'error'].every((method) => typeof record[method] === 'function');
}

function isValidAppInfo(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const info = value as Record<string, unknown>;
  const name = info['name'];
  const version = info['version'];
  return (
    typeof name === 'string' &&
    name.trim() !== '' &&
    (version === undefined || typeof version === 'string')
  );
}

function resolveBaseUrl(raw: unknown, allowInsecureHttp: boolean, issues: string[]): string {
  const rule =
    'baseUrl doit être une URL https:// sans identifiants, query string ni fragment (http:// accepté pour localhost avec allowInsecureHttp: true)';
  if (typeof raw !== 'string') {
    issues.push(rule);
    return '';
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    issues.push(rule);
    return '';
  }
  const insecureAllowed =
    url.protocol === 'http:' && allowInsecureHttp && LOCAL_HOSTS.has(url.hostname);
  if (
    (url.protocol !== 'https:' && !insecureAllowed) ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    issues.push(rule);
    return '';
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

function resolveDefaultHeaders(raw: unknown, issues: string[]): Record<string, string> {
  const headers: Record<string, string> = {};
  if (typeof raw !== 'object' || raw === null) {
    issues.push('defaultHeaders : objet attendu');
    return headers;
  }
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string') headers[name] = value;
    else issues.push(`defaultHeaders.${name} : chaîne attendue`);
  }
  for (const name of protectedHeaderNames(headers)) {
    issues.push(`defaultHeaders.${name} : géré par le SDK, ne peut pas être remplacé`);
  }
  return headers;
}

/** Valide et complète les options. `env` et `global` ne sont injectés que par les tests. */
export function resolveConfig(
  options: PasserelleOptions,
  env: Env = readProcessEnv(),
  global: unknown = globalThis,
): ResolvedConfig {
  // Validation sur des valeurs inconnues : un marchand en JavaScript peut passer n'importe quoi.
  const input = options as Readonly<Record<string, unknown>>;
  const issues: string[] = [];

  const isBrowser = detectBrowser(global);
  if (isBrowser && input['dangerouslyAllowBrowser'] !== true) {
    throw new PasserelleConfigError(BROWSER_MESSAGE);
  }

  const apiKey = input['apiKey'] ?? env[API_KEY_ENV];
  if (apiKey === undefined || apiKey === '') {
    throw new PasserelleConfigError(
      `Clé API absente : passez apiKey ou définissez la variable d'environnement ${API_KEY_ENV}.`,
    );
  }
  if (typeof apiKey !== 'string' || !isValidApiKeyFormat(apiKey)) {
    issues.push('apiKey doit commencer par sk_ et ne contenir aucun espace (valeur non affichée)');
  }

  for (const name of [
    'autoIdempotency',
    'validation',
    'allowInsecureHttp',
    'dangerouslyAllowBrowser',
  ]) {
    if (input[name] !== undefined && typeof input[name] !== 'boolean') {
      issues.push(`${name} : booléen attendu`);
    }
  }
  for (const name of ['fetch', 'onWarning', 'onRequest', 'onResponse']) {
    if (input[name] !== undefined && typeof input[name] !== 'function') {
      issues.push(`${name} : fonction attendue`);
    }
  }

  const baseUrl = resolveBaseUrl(
    input['baseUrl'] ?? DEFAULT_BASE_URL,
    input['allowInsecureHttp'] === true,
    issues,
  );

  const timeoutMs = input['timeoutMs'] ?? DEFAULT_TIMEOUT_MS;
  if (!isValidTimeout(timeoutMs)) {
    issues.push('timeoutMs : nombre de millisecondes strictement positif');
  }

  const maxRetries = input['maxRetries'] ?? DEFAULT_MAX_RETRIES;
  if (!isValidMaxRetries(maxRetries)) issues.push('maxRetries : entier entre 0 et 10');

  const logLevel = input['logLevel'] ?? 'warn';
  if (!LOG_LEVELS.includes(logLevel as LogLevelSetting)) {
    issues.push(`logLevel : ${LOG_LEVELS.join(', ')}`);
  }

  const logger = input['logger'] ?? console;
  if (!isLogger(logger)) issues.push('logger : objet avec debug, info, warn et error');

  const defaultHeaders = resolveDefaultHeaders(input['defaultHeaders'] ?? {}, issues);

  if (input['appInfo'] !== undefined && !isValidAppInfo(input['appInfo'])) {
    issues.push('appInfo : { name: chaîne non vide, version?: chaîne }');
  }

  const hosts = input['trustedRedirectHosts'] ?? DEFAULT_TRUSTED_REDIRECT_HOSTS;
  const hostsValid =
    Array.isArray(hosts) &&
    hosts.length > 0 &&
    (hosts as unknown[]).every((host) => typeof host === 'string' && host.trim() !== '');
  if (!hostsValid) issues.push('trustedRedirectHosts : liste non vide de noms d’hôtes');

  if (issues.length > 0) {
    throw new PasserelleConfigError(`Configuration invalide : ${issues.join(' ; ')}.`);
  }

  // Toutes les valeurs ont été validées ci-dessus.
  return Object.freeze({
    apiKey: apiKey as string,
    keyEnvironment: detectKeyEnvironment(apiKey as string),
    baseUrl,
    timeoutMs: timeoutMs as number,
    maxRetries: maxRetries as number,
    autoIdempotency: input['autoIdempotency'] !== false,
    validation: input['validation'] !== false,
    fetch: options.fetch,
    logger: logger as Logger,
    logLevel: logLevel as LogLevelSetting,
    onWarning: options.onWarning,
    onRequest: options.onRequest,
    onResponse: options.onResponse,
    appInfo: options.appInfo === undefined ? undefined : Object.freeze({ ...options.appInfo }),
    defaultHeaders: Object.freeze(defaultHeaders),
    trustedRedirectHosts: Object.freeze(
      (hosts as string[]).map((host) => host.trim().toLowerCase()),
    ),
    isBrowser,
  });
}
