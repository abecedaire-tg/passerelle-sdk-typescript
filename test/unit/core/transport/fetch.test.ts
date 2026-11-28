import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFetchTransport } from '../../../../src/core/transport/fetch';
import { TransportFailure } from '../../../../src/core/transport/types';
import type {
  AbortSignalLike,
  FetchLike,
  FetchLikeInit,
  FetchLikeResponse,
  TransportRequest,
} from '../../../../src/core/transport/types';
import { createTestSignal, rejectionOf } from '../../helpers/signal';

type SentInit = FetchLikeInit & { signal?: AbortSignalLike };

const base: TransportRequest = {
  method: 'GET',
  url: 'https://api.passerelle.abecedaire.tg/payments/pay_1',
  headers: { accept: 'application/json' },
  timeoutMs: 1000,
};

function reply(status: number, body = '', headers: Record<string, string> = {}): FetchLikeResponse {
  return {
    status,
    headers: {
      forEach: (callback) => {
        for (const [key, value] of Object.entries(headers)) callback(value, key);
      },
    },
    text: () => Promise.resolve(body),
  };
}

async function failureOf(promise: Promise<unknown>): Promise<TransportFailure> {
  const error = await rejectionOf(promise);
  expect(error).toBeInstanceOf(TransportFailure);
  return error as TransportFailure;
}

/** fetch qui ne répond jamais mais respecte le signal. */
const hangingFetch: FetchLike = (_url, init) =>
  new Promise((_resolve, reject) => {
    (init as SentInit).signal?.addEventListener('abort', () => {
      reject(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
    });
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createFetchTransport', () => {
  it('envoie la requête et normalise la réponse', async () => {
    let sent: { url: string; init: SentInit } | undefined;
    const transport = createFetchTransport((url, init) => {
      sent = { url, init };
      return Promise.resolve(reply(201, '{"ok":true}', { 'Content-Type': 'application/json' }));
    });

    const response = await transport.send({ ...base, method: 'POST', body: '{"amount":1000}' });

    expect(response).toEqual({
      status: 201,
      headers: { 'content-type': 'application/json' },
      bodyText: '{"ok":true}',
    });
    expect(sent?.url).toBe(base.url);
    expect(sent?.init.method).toBe('POST');
    expect(sent?.init.redirect).toBe('manual');
    expect(sent?.init.body).toBe('{"amount":1000}');
    expect(sent?.init.headers).toEqual({ accept: 'application/json' });
    expect(sent?.init.headers).not.toBe(base.headers);
    expect(sent?.init.signal).toBeDefined();
  });

  it("n'ajoute pas de corps quand il n'y en a pas", async () => {
    let init: SentInit | undefined;
    await createFetchTransport((_url, i) => {
      init = i;
      return Promise.resolve(reply(200));
    }).send(base);
    expect(init !== undefined && 'body' in init).toBe(false);
  });

  it('erreur réseau avant envoi : not_sent', async () => {
    const error = new TypeError('fetch failed');
    Object.defineProperty(error, 'cause', { value: { code: 'ENOTFOUND' } });
    const failure = await failureOf(createFetchTransport(() => Promise.reject(error)).send(base));
    expect(failure.kind).toBe('network');
    expect(failure.code).toBe('ENOTFOUND');
    expect(failure.requestOutcome).toBe('not_sent');
    expect(failure.originalError).toBe(error);
  });

  it('erreur réseau après envoi : unknown', async () => {
    const reset = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
    const failure = await failureOf(createFetchTransport(() => Promise.reject(reset)).send(base));
    expect(failure.code).toBe('ECONNRESET');
    expect(failure.requestOutcome).toBe('unknown');
  });
  /*  */
  it('exception synchrone de fetch : erreur réseau gérée', async () => {
    const failure = await failureOf(
      createFetchTransport(() => {
        throw new Error('boom');
      }).send(base),
    );
    expect(failure.kind).toBe('network');
    expect(failure.code).toBeUndefined();
  });

  it('timeout : annule la requête', async () => {
    let init: SentInit | undefined;
    const failure = await failureOf(
      createFetchTransport((url, i) => {
        init = i;
        return hangingFetch(url, i);
      }).send({ ...base, timeoutMs: 20 }),
    );
    expect(failure.kind).toBe('timeout');
    expect(failure.requestOutcome).toBe('unknown');
    expect(init?.signal?.aborted).toBe(true);
  });

  it('timeout même si fetch ignore le signal', async () => {
    const failure = await failureOf(
      createFetchTransport(() => new Promise(() => undefined)).send({ ...base, timeoutMs: 20 }),
    );
    expect(failure.kind).toBe('timeout');
  });

  it('timeout pendant la lecture du corps', async () => {
    const slowBody: FetchLikeResponse = { ...reply(200), text: () => new Promise(() => undefined) };
    const failure = await failureOf(
      createFetchTransport(() => Promise.resolve(slowBody)).send({ ...base, timeoutMs: 20 }),
    );
    expect(failure.kind).toBe('timeout');
  });

  it('signal déjà annulé : rien n est envoyé', async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const test = createTestSignal();
    test.abort();
    const failure = await failureOf(
      createFetchTransport(fetchImpl).send({ ...base, signal: test.signal }),
    );
    expect(failure.kind).toBe('aborted');
    expect(failure.requestOutcome).toBe('not_sent');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('annulation en cours : unknown, écouteur retiré', async () => {
    const test = createTestSignal();
    const pending = createFetchTransport(hangingFetch).send({ ...base, signal: test.signal });
    expect(test.listenerCount()).toBe(1);
    test.abort();
    const failure = await failureOf(pending);
    expect(failure.kind).toBe('aborted');
    expect(failure.requestOutcome).toBe('unknown');
    expect(test.listenerCount()).toBe(0);
  });

  it('retire l écouteur après un succès', async () => {
    const test = createTestSignal();
    await createFetchTransport(() => Promise.resolve(reply(200))).send({
      ...base,
      signal: test.signal,
    });
    expect(test.listenerCount()).toBe(0);
  });

  it('statut 0 : redirection opaque refusée', async () => {
    const failure = await failureOf(
      createFetchTransport(() => Promise.resolve(reply(0))).send(base),
    );
    expect(failure.kind).toBe('network');
    expect(failure.code).toBe('OPAQUE_REDIRECT');
    expect(failure.requestOutcome).toBe('unknown');
  });

  it('runtime sans AbortController : délai garanti par la course', async () => {
    vi.stubGlobal('AbortController', undefined);
    let init: SentInit | undefined;
    const failure = await failureOf(
      createFetchTransport((_url, i) => {
        init = i;
        return new Promise(() => undefined);
      }).send({ ...base, timeoutMs: 20 }),
    );
    expect(failure.kind).toBe('timeout');
    expect(init !== undefined && 'signal' in init).toBe(false);
  });
});
