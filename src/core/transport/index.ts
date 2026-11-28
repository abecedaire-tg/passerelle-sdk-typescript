import { createFetchTransport } from './fetch';
import { createNodeHttpTransport } from './node-http';
import type { FetchLike, Transport } from './types';

export { TransportFailure } from './types';
export type {
  AbortSignalLike,
  FetchLike,
  FetchLikeInit,
  FetchLikeResponse,
  HttpMethod,
  Transport,
  TransportFailureKind,
  TransportRequest,
  TransportResponse,
} from './types';

/** Ordre de sélection : fetch injecté, puis fetch global, puis node:https (Node 14 à 17). */
export function selectTransport(fetchOption?: FetchLike): Transport {
  if (fetchOption !== undefined) return createFetchTransport(fetchOption);
  // eslint-disable-next-line n/no-unsupported-features/node-builtins -- accès protégé par typeof, repli node:https sinon
  const globalFetch = (globalThis as { fetch?: unknown }).fetch;
  if (typeof globalFetch === 'function') {
    const bound = globalFetch as FetchLike;
    // Appel avec globalThis : certains runtimes refusent un fetch détaché de son objet.
    return createFetchTransport((url, init) => bound.call(globalThis, url, init));
  }
  return createNodeHttpTransport();
}
