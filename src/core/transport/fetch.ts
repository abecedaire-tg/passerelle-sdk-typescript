import { TransportFailure, networkFailure } from './types';
import type {
  AbortSignalLike,
  FetchLike,
  FetchLikeInit,
  FetchLikeResponse,
  Transport,
  TransportRequest,
  TransportResponse,
} from './types';

interface AbortControllerLike {
  readonly signal: AbortSignalLike;
  abort(): void;
}

type AbortControllerConstructor = new () => AbortControllerLike;

// Lu à chaque appel : AbortController n'existe pas sur tous les runtimes (absent de Node 14).
function getAbortController(): AbortControllerConstructor | undefined {
  // Détection au runtime : AbortController est absent de Node 14 sans flag expérimental.
  // eslint-disable-next-line n/no-unsupported-features/node-builtins -- usage gardé par typeof
  const ctor = (globalThis as { AbortController?: unknown }).AbortController;
  return typeof ctor === 'function' ? (ctor as AbortControllerConstructor) : undefined;
}

function collectHeaders(response: FetchLikeResponse): Record<string, string> {
  const out: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

/** Transport basé sur fetch (Node 18+, Bun, Deno, runtimes edge, ou fetch injecté). */
export function createFetchTransport(fetchImpl: FetchLike): Transport {
  return {
    send: (request) => sendWithFetch(fetchImpl, request),
  };
}

function sendWithFetch(
  fetchImpl: FetchLike,
  request: TransportRequest,
): Promise<TransportResponse> {
  const { signal } = request;
  if (signal?.aborted === true) {
    return Promise.reject(new TransportFailure('aborted', 'not_sent'));
  }

  const Controller = getAbortController();
  const controller = Controller === undefined ? undefined : new Controller();

  return new Promise<TransportResponse>((resolve, reject) => {
    let settled = false;

    const settle = (outcome: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      outcome();
    };

    // Sans AbortController, la requête ne peut pas être annulée : la course contre le
    // minuteur garantit quand même le délai, et un résultat tardif est ignoré.
    const fail = (failure: TransportFailure): void => {
      settle(() => {
        reject(failure);
      });
      controller?.abort();
    };

    const onAbort = (): void => {
      fail(new TransportFailure('aborted', 'unknown'));
    };

    const timer = setTimeout(() => {
      fail(new TransportFailure('timeout', 'unknown'));
    }, request.timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });

    const init: FetchLikeInit & { signal?: AbortSignalLike } = {
      method: request.method,
      headers: { ...request.headers },
      // Ne jamais suivre une redirection : elle pourrait transmettre la clé API à un autre hôte.
      redirect: 'manual',
    };
    if (request.body !== undefined) init.body = request.body;
    if (controller !== undefined) init.signal = controller.signal;

    // Promise.resolve().then : une exception synchrone de fetchImpl devient un rejet géré.
    Promise.resolve()
      .then(() => fetchImpl(request.url, init))
      .then(async (response) => {
        if (response.status === 0) {
          // Redirection opaque (redirect: 'manual' dans certains runtimes) : la requête est partie.
          throw new TransportFailure('network', 'unknown', { code: 'OPAQUE_REDIRECT' });
        }
        const bodyText = await response.text();
        settle(() => {
          resolve({ status: response.status, headers: collectHeaders(response), bodyText });
        });
      })
      .catch((error: unknown) => {
        settle(() => {
          reject(error instanceof TransportFailure ? error : networkFailure(error));
        });
      });
  });
}
