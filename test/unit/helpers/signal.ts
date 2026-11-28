import type { AbortSignalLike } from '../../../src/core/transport/types';

/** Signal d'annulation déterministe, indépendant de la présence d'AbortController. */
export function createTestSignal(): {
  signal: AbortSignalLike;
  abort: () => void;
  listenerCount: () => number;
} {
  let aborted = false;
  const listeners = new Set<() => void>();
  return {
    signal: {
      get aborted(): boolean {
        return aborted;
      },
      addEventListener: (_type, listener) => {
        listeners.add(listener);
      },
      removeEventListener: (_type, listener) => {
        listeners.delete(listener);
      },
    },
    abort: () => {
      aborted = true;
      for (const listener of [...listeners]) listener();
    },
    listenerCount: () => listeners.size,
  };
}

export async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('La promesse devait être rejetée.');
}
