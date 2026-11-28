import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createNodeHttpTransport } from '../../../../src/core/transport/node-http';
import type { NodeModules, RequestFunction } from '../../../../src/core/transport/node-http';
import { TransportFailure } from '../../../../src/core/transport/types';
import type { TransportRequest } from '../../../../src/core/transport/types';
import { rejectionOf } from '../../helpers/signal';

type FakeResponse = EventEmitter & {
  statusCode: number | undefined;
  headers: Record<string, string | string[] | undefined>;
};

/**
 * Modules node:http simulés : le serveur « répond » avec `shape`, puis `script` émet
 * les événements de la réponse (end, aborted, error).
 */
function fakeModules(
  shape: Pick<FakeResponse, 'statusCode' | 'headers'>,
  script: (response: FakeResponse) => void,
): () => Promise<NodeModules> {
  const requestFn: RequestFunction = (_url, _options, callback) => {
    const clientRequest = Object.assign(new EventEmitter(), {
      end: () => {
        setImmediate(() => {
          const response: FakeResponse = Object.assign(new EventEmitter(), shape);
          callback(response as unknown as IncomingMessage);
          script(response);
        });
      },
      destroy: () => undefined,
    });
    return clientRequest as unknown as ClientRequest;
  };
  return () => Promise.resolve({ http: requestFn, https: requestFn });
}

const request: TransportRequest = {
  method: 'GET',
  url: 'http://127.0.0.1/fake',
  headers: {},
  timeoutMs: 1000,
};

async function failureOf(promise: Promise<unknown>): Promise<TransportFailure> {
  const error = await rejectionOf(promise);
  expect(error).toBeInstanceOf(TransportFailure);
  return error as TransportFailure;
}

describe('createNodeHttpTransport (réponses anormales simulées)', () => {
  it('statusCode absent : erreur explicite, jamais de statut inventé', async () => {
    const transport = createNodeHttpTransport(
      fakeModules({ statusCode: undefined, headers: {} }, (response) => {
        response.emit('end');
      }),
    );
    const failure = await failureOf(transport.send(request));
    expect(failure.kind).toBe('network');
    expect(failure.code).toBe('INVALID_RESPONSE');
    expect(failure.requestOutcome).toBe('unknown');
  });

  it('ignore les en-têtes undefined et joint les valeurs multiples', async () => {
    const transport = createNodeHttpTransport(
      fakeModules(
        {
          statusCode: 200,
          headers: { 'x-absent': undefined, 'x-multi': ['1', '2'], 'x-simple': 'v' },
        },
        (response) => {
          response.emit('data', Buffer.from('ok'));
          response.emit('end');
        },
      ),
    );
    const response = await transport.send(request);
    expect(response).toEqual({
      status: 200,
      headers: { 'x-multi': '1, 2', 'x-simple': 'v' },
      bodyText: 'ok',
    });
  });

  it('événement aborted (Node 14) : coupure au résultat inconnu', async () => {
    const transport = createNodeHttpTransport(
      fakeModules({ statusCode: 200, headers: {} }, (response) => {
        response.emit('aborted');
      }),
    );
    const failure = await failureOf(transport.send(request));
    expect(failure.code).toBe('ECONNRESET');
    expect(failure.requestOutcome).toBe('unknown');
  });

  it('événement error sur la réponse (Node 16+) : coupure au résultat inconnu', async () => {
    const reset = Object.assign(new Error('aborted'), { code: 'ECONNRESET' });
    const transport = createNodeHttpTransport(
      fakeModules({ statusCode: 200, headers: {} }, (response) => {
        response.emit('error', reset);
      }),
    );
    const failure = await failureOf(transport.send(request));
    expect(failure.code).toBe('ECONNRESET');
    expect(failure.requestOutcome).toBe('unknown');
    expect(failure.originalError).toBe(reset);
  });

  it('ignore un événement tardif après résolution', async () => {
    const transport = createNodeHttpTransport(
      fakeModules({ statusCode: 204, headers: {} }, (response) => {
        response.emit('end');
        response.emit('aborted');
      }),
    );
    await expect(transport.send(request)).resolves.toMatchObject({ status: 204 });
  });
});
