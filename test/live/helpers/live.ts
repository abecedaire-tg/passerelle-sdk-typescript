import { Passerelle } from '../../../src/client';
import type { FetchLike } from '../../../src/core/transport/types';

const sandboxKey = process.env['PASSERELLE_API_KEY'];
const productionKey = process.env['PASSERELLE_PROD_KEY'];

export const hasSandbox = typeof sandboxKey === 'string' && sandboxKey.startsWith('sk_sandbox_');
export const hasProduction =
  typeof productionKey === 'string' &&
  productionKey !== '' &&
  !productionKey.startsWith('sk_sandbox_');

/** Avertissements du SDK pendant les tests : une clé sandbox ne doit en produire aucun. */
export const sdkWarnings: string[] = [];

const GAP_MS = 700;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** fetch espacé : l'API limite le débit par route (100 par minute, 20 pour simulate). */
export function throttledFetch(): FetchLike {
  let last = 0;
  return async (url, init) => {
    const wait = last + GAP_MS - Date.now();
    last = Date.now() + Math.max(0, wait);
    if (wait > 0) await sleep(wait);
    return fetch(url, init);
  };
}

function options(
  apiKey: string,
  fetchImpl: FetchLike,
): ConstructorParameters<typeof Passerelle>[0] {
  return {
    apiKey,
    fetch: fetchImpl,
    logLevel: 'off',
    appInfo: { name: 'passerelle-live-tests' },
    onWarning: (warning) => {
      sdkWarnings.push(warning.message);
    },
  };
}

let sandbox: Passerelle | undefined;
let production: Passerelle | undefined;

export function sandboxClient(): Passerelle {
  if (sandboxKey === undefined || !hasSandbox) {
    throw new Error('PASSERELLE_API_KEY (clé sk_sandbox_...) requise.');
  }
  sandbox ??= new Passerelle(options(sandboxKey, throttledFetch()));
  return sandbox;
}

/** Client de production en lecture seule : toute requête qui n'est pas un GET est refusée. */
export function productionClient(): Passerelle {
  if (productionKey === undefined || !hasProduction) {
    throw new Error('PASSERELLE_PROD_KEY requise.');
  }
  const throttled = throttledFetch();
  const readOnly: FetchLike = (url, init) => {
    if (init.method !== 'GET') {
      return Promise.reject(new Error('test:live : la clé de production ne sert qu aux lectures.'));
    }
    return throttled(url, init);
  };
  production ??= new Passerelle(options(productionKey, readOnly));
  return production;
}

export function uniqueKey(name: string): string {
  return `live-${name}-${String(Date.now())}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Attend le rejet d'une promesse (APIPromise comprise) et renvoie l'erreur. */
export async function rejection(promise: PromiseLike<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("Une erreur était attendue, l'appel a réussi.");
}
