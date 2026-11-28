import type * as httpTypes from 'node:http';
import { TransportFailure, networkFailure } from './types';
import type { Transport, TransportRequest, TransportResponse } from './types';

export type RequestFunction = (
  url: URL,
  options: httpTypes.RequestOptions,
  callback: (response: httpTypes.IncomingMessage) => void,
) => httpTypes.ClientRequest;

export interface NodeModules {
  http: RequestFunction;
  https: RequestFunction;
}

let modules: Promise<NodeModules> | undefined;

// Import dynamique : un runtime edge qui injecte fetch ne charge jamais de module Node.
function loadModules(): Promise<NodeModules> {
  modules ??= Promise.all([import('node:http'), import('node:https')]).then(([http, https]) => ({
    http: http.request,
    https: https.request,
  }));
  return modules;
}

function collectHeaders(headers: httpTypes.IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (Array.isArray(value)) out[name] = value.join(', ');
    else if (value !== undefined) out[name] = value;
  }
  return out;
}

/** Transport node:http / node:https, pour Node 14 à 17 (pas de fetch global). */
export function createNodeHttpTransport(load: () => Promise<NodeModules> = loadModules): Transport {
  return {
    send: (request) =>
      load().then((loaded) =>
        sendWithNode(request.url.startsWith('https:') ? loaded.https : loaded.http, request),
      ),
  };
}

function sendWithNode(
  requestFn: RequestFunction,
  request: TransportRequest,
): Promise<TransportResponse> {
  return new Promise<TransportResponse>((resolve, reject) => {
    const { signal } = request;
    if (signal?.aborted === true) {
      reject(new TransportFailure('aborted', 'not_sent'));
      return;
    }

    const headers: Record<string, string> = { ...request.headers };
    if (request.body !== undefined) {
      headers['content-length'] = String(Buffer.byteLength(request.body, 'utf8'));
    }

    let settled = false;

    const settle = (outcome: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      outcome();
    };

    const fail = (failure: TransportFailure): void => {
      settle(() => {
        reject(failure);
      });
      clientRequest.destroy();
    };

    const onAbort = (): void => {
      fail(new TransportFailure('aborted', 'unknown'));
    };

    // node:http ne suit jamais les redirections : un 3xx remonte tel quel.
    const clientRequest = requestFn(
      new URL(request.url),
      { method: request.method, headers },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        response.on('end', () => {
          const status = response.statusCode;
          if (status === undefined) {
            fail(new TransportFailure('network', 'unknown', { code: 'INVALID_RESPONSE' }));
            return;
          }
          settle(() => {
            resolve({
              status,
              headers: collectHeaders(response.headers),
              bodyText: Buffer.concat(chunks).toString('utf8'),
            });
          });
        });
        // Coupure pendant la lecture : la requête a peut-être été traitée.
        response.on('aborted', () => {
          fail(new TransportFailure('network', 'unknown', { code: 'ECONNRESET' }));
        });
        response.on('error', (error: Error) => {
          fail(networkFailure(error));
        });
      },
    );

    clientRequest.on('error', (error: Error) => {
      fail(networkFailure(error));
    });

    // Délai total et non délai d'inactivité : req.setTimeout() ne borne que l'inactivité du socket.
    const timer = setTimeout(() => {
      fail(new TransportFailure('timeout', 'unknown'));
    }, request.timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });

    if (request.body !== undefined) clientRequest.end(request.body);
    else clientRequest.end();
  });
}
