import { TransportFailure } from './transport/types';
import type { AbortSignalLike } from './transport/types';

export const RETRY_BASE_DELAY_MS = 500;
export const RETRY_MAX_DELAY_MS = 8000;

/** Backoff exponentiel avec full jitter : random(0, min(cap, base * 2^n)). */
export function backoffDelay(retryIndex: number, random: () => number): number {
  return Math.floor(random() * Math.min(RETRY_MAX_DELAY_MS, RETRY_BASE_DELAY_MS * 2 ** retryIndex));
}

// Jamais 400, 401, 403, 404, 409, 422 : relancer ne changerait rien, ou créerait un risque.
const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([429, 500, 502, 503, 504]);

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status);
}

/** Attente interrompue par le signal : rejette avec un échec `aborted` (tentative suivante non envoyée). */
export function sleep(ms: number, signal?: AbortSignalLike): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(new TransportFailure('aborted', 'not_sent'));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new TransportFailure('aborted', 'not_sent'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
