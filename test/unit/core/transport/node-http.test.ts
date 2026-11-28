import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { selectTransport } from '../../../../src/core/transport/index';
import { createNodeHttpTransport } from '../../../../src/core/transport/node-http';
import { TransportFailure } from '../../../../src/core/transport/types';
import type { FetchLike, TransportRequest } from '../../../../src/core/transport/types';
import { createTestSignal, rejectionOf } from '../../helpers/signal';

let server: Server;
let origin: string;
let port: number;
const sockets = new Set<Socket>();

function route(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === '/echo') {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      res.writeHead(201, { 'Content-Type': 'application/json', 'Set-Cookie': ['a=1', 'b=2'] });
      res.end(
        JSON.stringify({
          method: req.method,
          headers: req.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    });
    return;
  }
  if (req.url === '/redirect') {
    res.writeHead(302, { Location: 'https://evil.example/steal' });
    res.end();
    return;
  }
  if (req.url === '/reset') {
    res.writeHead(200, { 'Content-Length': '1000' });
    res.write('partiel');
    setImmediate(() => req.socket.destroy());
    return;
  }
  // /slow : ne répond jamais.
}

beforeAll(async () => {
  server = createServer(route);
  server.on('connection', (socket: Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  origin = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  await new Promise<void>((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function request(path: string, overrides: Partial<TransportRequest> = {}): TransportRequest {
  return {
    method: 'GET',
    url: `${origin}${path}`,
    headers: { accept: 'application/json' },
    timeoutMs: 2000,
    ...overrides,
  };
}

async function failureOf(promise: Promise<unknown>): Promise<TransportFailure> {
  const error = await rejectionOf(promise);
  expect(error).toBeInstanceOf(TransportFailure);
  return error as TransportFailure;
}

interface Echo {
  method: string;
  headers: Record<string, string | undefined>;
  body: string;
}

describe('createNodeHttpTransport', () => {
  const transport = createNodeHttpTransport();

  it('envoie le corps UTF-8 avec la bonne longueur et normalise les en-têtes', async () => {
    const body = '{"customerName":"Afi Kossiwa Éyram"}';
    const response = await transport.send(request('/echo', { method: 'POST', body }));
    const echo = JSON.parse(response.bodyText) as Echo;

    expect(response.status).toBe(201);
    expect(response.headers['content-type']).toBe('application/json');
    expect(response.headers['set-cookie']).toBe('a=1, b=2');
    expect(echo.method).toBe('POST');
    expect(echo.body).toBe(body);
    expect(echo.headers['content-length']).toBe(String(Buffer.byteLength(body, 'utf8')));
    expect(echo.headers['accept']).toBe('application/json');
  });

  it("n'envoie pas de Content-Length sans corps", async () => {
    const echo = JSON.parse((await transport.send(request('/echo'))).bodyText) as Echo;
    expect(echo.headers['content-length']).toBeUndefined();
  });

  it('ne suit pas les redirections', async () => {
    const response = await transport.send(request('/redirect'));
    expect(response.status).toBe(302);
    expect(response.headers['location']).toBe('https://evil.example/steal');
  });

  it('timeout total', async () => {
    const failure = await failureOf(transport.send(request('/slow', { timeoutMs: 50 })));
    expect(failure.kind).toBe('timeout');
    expect(failure.requestOutcome).toBe('unknown');
  });

  it('coupure pendant la lecture : unknown', async () => {
    const failure = await failureOf(transport.send(request('/reset')));
    expect(failure.kind).toBe('network');
    expect(failure.requestOutcome).toBe('unknown');
  });

  it('connexion refusée : not_sent', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const closedPort = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) =>
      closed.close(() => {
        resolve();
      }),
    );

    const failure = await failureOf(
      transport.send(request('/echo', { url: `http://127.0.0.1:${closedPort}/echo` })),
    );
    expect(failure.code).toBe('ECONNREFUSED');
    expect(failure.requestOutcome).toBe('not_sent');
  });

  it('signal déjà annulé : not_sent', async () => {
    const test = createTestSignal();
    test.abort();
    const failure = await failureOf(transport.send(request('/echo', { signal: test.signal })));
    expect(failure.kind).toBe('aborted');
    expect(failure.requestOutcome).toBe('not_sent');
  });

  it('annulation en cours : unknown, écouteur retiré', async () => {
    const test = createTestSignal();
    const pending = transport.send(request('/slow', { signal: test.signal }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    test.abort();
    const failure = await failureOf(pending);
    expect(failure.kind).toBe('aborted');
    expect(failure.requestOutcome).toBe('unknown');
    expect(test.listenerCount()).toBe(0);
  });

  it('utilise node:https pour une URL https', async () => {
    // Serveur HTTP en clair : la poignée de main TLS échoue, ce qui prouve le choix de node:https.
    const failure = await failureOf(
      transport.send(request('/echo', { url: `https://127.0.0.1:${port}/echo` })),
    );
    expect(failure.kind).toBe('network');
    expect(failure.code).toBeDefined();
  });
});

describe('selectTransport', () => {
  it('privilégie le fetch injecté', async () => {
    const injected = vi.fn<FetchLike>(() =>
      Promise.resolve({
        status: 204,
        headers: { forEach: () => undefined },
        text: () => Promise.resolve(''),
      }),
    );
    await selectTransport(injected).send(request('/echo'));
    expect(injected).toHaveBeenCalledOnce();
  });

  it('utilise le fetch global, appelé avec globalThis', async () => {
    const globalFetch = vi.fn(() =>
      Promise.resolve({
        status: 200,
        headers: { forEach: () => undefined },
        text: () => Promise.resolve('ok'),
      }),
    );
    vi.stubGlobal('fetch', globalFetch);
    const response = await selectTransport().send(request('/echo'));
    expect(response.bodyText).toBe('ok');
    expect(globalFetch.mock.contexts[0]).toBe(globalThis);
  });

  it('se rabat sur node:http sans fetch global', async () => {
    vi.stubGlobal('fetch', undefined);
    const response = await selectTransport().send(request('/echo'));
    expect(response.status).toBe(201);
  });
});
