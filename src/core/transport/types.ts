import { classifyRequestOutcome, networkErrorCode } from '../errors';
import type { RequestOutcome } from '../errors';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Sous-ensemble d'AbortSignal utilisé par le SDK (compatible Node, navigateurs, edge). */
export interface AbortSignalLike {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

export interface TransportRequest {
  method: HttpMethod;
  /** URL absolue, déjà construite et validée. */
  url: string;
  headers: Readonly<Record<string, string>>;
  body?: string | undefined;
  /** Délai total : connexion, envoi et lecture complète du corps. */
  timeoutMs: number;
  signal?: AbortSignalLike | undefined;
}

export interface TransportResponse {
  status: number;
  /** Noms en minuscules. */
  headers: Readonly<Record<string, string>>;
  bodyText: string;
}

export interface Transport {
  send(request: TransportRequest): Promise<TransportResponse>;
}

/**
 * Options passées à `fetch`. Le SDK y ajoute `signal` à l'exécution quand le runtime fournit
 * `AbortController` ; ce champ n'est pas déclaré ici pour que `fetch` natif, typé avec
 * `RequestInit` (DOM ou undici), reste assignable à `FetchLike`.
 */
export interface FetchLikeInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
  redirect: 'manual';
}

export interface FetchLikeResponse {
  readonly status: number;
  readonly headers: { forEach(callback: (value: string, key: string) => void): void };
  text(): Promise<string>;
}

/** Implémentation de `fetch` injectable (tests, edge, proxy). */
export type FetchLike = (url: string, init: FetchLikeInit) => Promise<FetchLikeResponse>;

export type TransportFailureKind = 'network' | 'timeout' | 'aborted';

/**
 * Échec de transport, interne au SDK. La couche requête le convertit en
 * PasserelleConnectionError ou PasserelleTimeoutError avec le contexte complet.
 */
export class TransportFailure extends Error {
  readonly kind: TransportFailureKind;
  readonly code: string | undefined;
  readonly requestOutcome: RequestOutcome;
  readonly originalError: unknown;

  constructor(
    kind: TransportFailureKind,
    requestOutcome: RequestOutcome,
    details: { code?: string | undefined; originalError?: unknown } = {},
  ) {
    super(details.code ?? kind);
    this.name = 'TransportFailure';
    this.kind = kind;
    this.code = details.code;
    this.requestOutcome = requestOutcome;
    this.originalError = details.originalError;
  }
}

export function networkFailure(error: unknown): TransportFailure {
  const code = networkErrorCode(error);
  return new TransportFailure('network', classifyRequestOutcome(code), {
    code,
    originalError: error,
  });
}
