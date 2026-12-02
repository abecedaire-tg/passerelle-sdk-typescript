import { describe, expect, it } from 'vitest';
import {
  AuthenticationError,
  BadRequestError,
  IdempotencyConflictError,
  InternalServerError,
  NoGatewayAvailableError,
  NotFoundError,
  PasserelleAPIError,
  PasserelleAbortError,
  PasserelleConnectionError,
  PasserelleTimeoutError,
  PasserelleValidationError,
  RateLimitError,
} from '../../../src/core/errors';
import {
  buildUserAgent,
  detectNodeVersion,
  executeRequest,
  formatUserAgent,
  pathParam,
  sequenceParam,
  serializeQuery,
} from '../../../src/core/request';
import type { RequestSpec } from '../../../src/core/request';
import { TransportFailure } from '../../../src/core/transport/types';
import { VERSION } from '../../../src/core/version';
import { rejectionOf } from '../helpers/signal';
import { NOW, TEST_KEY, createTestContext, fakeTransport } from '../helpers/transport';

const SDK_KEY = /^sdk_[0-9a-f-]{36}$/;
const PAYMENT = { reference: 'pay_1', status: 'pending', amount: 1000 };

const getPayment: RequestSpec = { method: 'GET', path: '/payments/pay_1' };
const createPayment: RequestSpec = {
  method: 'POST',
  path: '/payments',
  body: { amount: 1000, customerName: 'Jane Doe', customerPhone: '+22890123456' },
  idempotent: true,
};
const cancelSubscription: RequestSpec = {
  method: 'POST',
  path: '/subscriptions/sub_1/cancel',
  body: {},
};

const refused = (): TransportFailure =>
  new TransportFailure('network', 'not_sent', { code: 'ECONNREFUSED' });
const reset = (): TransportFailure =>
  new TransportFailure('network', 'unknown', { code: 'ECONNRESET' });

describe('executeRequest : succès', () => {
  it('GET : URL, en-têtes, données brutes et métadonnées', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        body: PAYMENT,
        headers: {
          'x-request-id': 'req_1',
          'x-ratelimit-limit': '100',
          'x-ratelimit-remaining': '99',
          'x-ratelimit-reset': '30',
        },
      },
    ]);
    const { ctx } = createTestContext(transport);

    const { data, meta } = await executeRequest<typeof PAYMENT>(ctx, {
      ...getPayment,
      query: { limit: 20, q: undefined },
    });

    expect(data).toEqual(PAYMENT);
    expect(transport.requests[0]?.url).toBe(
      'https://api.passerelle.abecedaire.tg/payments/pay_1?limit=20',
    );
    expect(transport.requests[0]?.headers).toEqual({
      accept: 'application/json',
      'user-agent': 'passerelle-sdk-typescript/test',
      authorization: `Bearer ${TEST_KEY}`,
    });
    expect(transport.requests[0]?.body).toBeUndefined();
    expect(transport.requests[0]?.timeoutMs).toBe(60_000);
    expect(meta).toEqual({
      status: 200,
      requestId: 'req_1',
      idempotencyKey: undefined,
      idempotentReplayed: false,
      warnings: [],
      rateLimit: { limit: 100, remaining: 99, resetAt: new Date(NOW + 30_000).toISOString() },
      attempts: 1,
      headers: {
        'x-request-id': 'req_1',
        'x-ratelimit-limit': '100',
        'x-ratelimit-remaining': '99',
        'x-ratelimit-reset': '30',
      },
    });
    expect(Object.isFrozen(meta)).toBe(true);
  });

  it('création : clé auto, corps JSON, Content-Type', async () => {
    const transport = fakeTransport([{ status: 201, body: PAYMENT }]);
    const { ctx } = createTestContext(transport);
    const { meta } = await executeRequest(ctx, createPayment);

    const sent = transport.requests[0];
    expect(sent?.headers['idempotency-key']).toMatch(SDK_KEY);
    expect(sent?.headers['content-type']).toBe('application/json');
    expect(sent?.body).toBe(JSON.stringify(createPayment.body));
    expect(meta.idempotencyKey).toBe(sent?.headers['idempotency-key']);
  });

  it('lit Idempotent-Replayed', async () => {
    const transport = fakeTransport([
      { status: 201, body: PAYMENT, headers: { 'idempotent-replayed': 'true' } },
    ]);
    const { meta } = await executeRequest(createTestContext(transport).ctx, createPayment, {
      idempotencyKey: 'order-42-attempt-1',
    });
    expect(meta.idempotentReplayed).toBe(true);
    expect(meta.idempotencyKey).toBe('order-42-attempt-1');
  });

  it('2xx sans corps : données undefined', async () => {
    const { data } = await executeRequest(
      createTestContext(fakeTransport([{ status: 204 }])).ctx,
      getPayment,
    );
    expect(data).toBeUndefined();
  });

  it('Passerelle-Warning : exposé dans meta et transmis', async () => {
    const transport = fakeTransport([
      { status: 201, body: PAYMENT, headers: { 'passerelle-warning': 'Utilisez la clé sandbox' } },
    ]);
    const { ctx, warnings } = createTestContext(transport);
    const { meta } = await executeRequest(ctx, createPayment);
    expect(meta.warnings).toEqual(['Utilisez la clé sandbox']);
    expect(warnings).toEqual(['Utilisez la clé sandbox']);
  });

  it('fusionne les en-têtes sans laisser remplacer ceux du SDK', async () => {
    const transport = fakeTransport([{ status: 200, body: PAYMENT }]);
    const { ctx } = createTestContext(transport, {
      defaultHeaders: { 'X-Tenant': 'boutique', Accept: 'text/html' },
      userAgent: undefined,
    });
    await executeRequest(ctx, getPayment, { headers: { 'X-Trace': 't1' } });
    expect(transport.requests[0]?.headers).toEqual({
      'x-tenant': 'boutique',
      'x-trace': 't1',
      accept: 'application/json',
      authorization: `Bearer ${TEST_KEY}`,
    });
  });
});

describe('executeRequest : retries', () => {
  it('création : réseau coupé deux fois, même clé à chaque tentative', async () => {
    const transport = fakeTransport([reset(), reset(), { status: 201, body: PAYMENT }]);
    const { ctx, delays } = createTestContext(transport);
    const { meta } = await executeRequest(ctx, createPayment);

    const keys = transport.requests.map((r) => r.headers['idempotency-key']);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toMatch(SDK_KEY);
    expect(delays).toEqual([250, 500]);
    expect(meta.attempts).toBe(3);
  });

  it('clé fournie : réutilisée à chaque tentative', async () => {
    const transport = fakeTransport([{ status: 503 }, { status: 201, body: PAYMENT }]);
    await executeRequest(createTestContext(transport).ctx, createPayment, {
      idempotencyKey: 'order-42-attempt-1',
    });
    expect(transport.requests.map((r) => r.headers['idempotency-key'])).toEqual([
      'order-42-attempt-1',
      'order-42-attempt-1',
    ]);
  });

  it.each([
    [400, BadRequestError],
    [401, AuthenticationError],
    [404, NotFoundError],
    [422, PasserelleAPIError],
  ] as const)('%i : jamais relancé', async (status, cls) => {
    const transport = fakeTransport([{ status }, { status: 200, body: PAYMENT }]);
    const error = await rejectionOf(executeRequest(createTestContext(transport).ctx, getPayment));
    expect(error).toBeInstanceOf(cls);
    expect(transport.requests).toHaveLength(1);
  });

  it('409 avec clé : IdempotencyConflictError, jamais relancé', async () => {
    const transport = fakeTransport([{ status: 409 }]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, createPayment),
    );
    expect(error).toBeInstanceOf(IdempotencyConflictError);
    expect(transport.requests).toHaveLength(1);
  });

  it('écriture non idempotente : jamais relancée par défaut', async () => {
    const transport = fakeTransport([{ status: 503 }, { status: 200, body: {} }]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, cancelSubscription),
    );
    expect(error).toBeInstanceOf(InternalServerError);
    expect(transport.requests).toHaveLength(1);
  });

  it('écriture non idempotente : relancée avec retry: true', async () => {
    const transport = fakeTransport([{ status: 503 }, { status: 200, body: {} }]);
    const { meta } = await executeRequest(createTestContext(transport).ctx, cancelSubscription, {
      retry: true,
    });
    expect(meta.attempts).toBe(2);
  });

  it('création sans clé (autoIdempotency: false) : aucun retry, résultat inconnu', async () => {
    const transport = fakeTransport([reset(), { status: 201, body: PAYMENT }]);
    const { ctx } = createTestContext(transport, { autoIdempotency: false });
    const error = await rejectionOf(executeRequest(ctx, createPayment));
    expect(error).toBeInstanceOf(PasserelleConnectionError);
    expect((error as PasserelleConnectionError).requestOutcome).toBe('unknown');
    expect((error as PasserelleConnectionError).idempotencyKey).toBeUndefined();
    expect(transport.requests[0]?.headers['idempotency-key']).toBeUndefined();
    expect(transport.requests).toHaveLength(1);
  });

  it('429 : attend Retry-After', async () => {
    const transport = fakeTransport([
      { status: 429, headers: { 'retry-after': '2' } },
      { status: 200, body: PAYMENT },
    ]);
    const { ctx, delays } = createTestContext(transport);
    await executeRequest(ctx, getPayment);
    expect(delays).toEqual([2000]);
  });

  it('429 sans en-tête : backoff, puis RateLimitError à l épuisement', async () => {
    const transport = fakeTransport([{ status: 429 }, { status: 429 }, { status: 429 }]);
    const { ctx, delays } = createTestContext(transport);
    const error = await rejectionOf(executeRequest(ctx, getPayment));
    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).retryAfterMs).toBeUndefined();
    expect(delays).toEqual([250, 500]);
  });

  it('503 sur création : NoGatewayAvailableError après épuisement, même clé', async () => {
    const transport = fakeTransport([{ status: 503 }, { status: 503 }, { status: 503 }]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, createPayment),
    );
    expect(error).toBeInstanceOf(NoGatewayAvailableError);
    expect((error as NoGatewayAvailableError).attempts).toBe(3);
    expect(new Set(transport.requests.map((r) => r.headers['idempotency-key'])).size).toBe(1);
  });

  it('maxRetries par appel', async () => {
    const transport = fakeTransport([{ status: 500 }, { status: 200, body: PAYMENT }]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, getPayment, { maxRetries: 0 }),
    );
    expect(error).toBeInstanceOf(InternalServerError);
    expect(transport.requests).toHaveLength(1);
  });
});

describe('executeRequest : résultat agrégé des tentatives', () => {
  it('toutes les tentatives non envoyées : not_sent', async () => {
    const transport = fakeTransport([refused(), refused(), refused()]);
    const error = await rejectionOf(executeRequest(createTestContext(transport).ctx, getPayment));
    expect(error).toBeInstanceOf(PasserelleConnectionError);
    expect((error as PasserelleConnectionError).requestOutcome).toBe('not_sent');
    expect(error).toHaveProperty('message', expect.stringContaining('ECONNREFUSED') as unknown);
  });

  it('502 intermédiaire puis refus : unknown', async () => {
    const transport = fakeTransport([{ status: 502 }, refused(), refused()]);
    const error = await rejectionOf(executeRequest(createTestContext(transport).ctx, getPayment));
    expect((error as PasserelleConnectionError).requestOutcome).toBe('unknown');
  });

  it('503 sur création puis refus : unknown', async () => {
    const transport = fakeTransport([{ status: 503 }, refused(), refused()]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, createPayment),
    );
    expect((error as PasserelleConnectionError).requestOutcome).toBe('unknown');
  });

  it('503 sur une écriture forcée puis refus : unknown', async () => {
    const transport = fakeTransport([{ status: 503 }, refused(), refused()]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, cancelSubscription, { retry: true }),
    );
    expect((error as PasserelleConnectionError).requestOutcome).toBe('unknown');
  });

  it('annulation pendant l attente après un refus de connexion : not_sent', async () => {
    const transport = fakeTransport([refused()]);
    const { ctx } = createTestContext(transport, {
      sleep: () => Promise.reject(new TransportFailure('aborted', 'not_sent')),
    });
    const error = await rejectionOf(executeRequest(ctx, getPayment));
    expect(error).toBeInstanceOf(PasserelleAbortError);
    expect((error as PasserelleAbortError).requestOutcome).toBe('not_sent');
  });

  it('timeout : PasserelleTimeoutError avec le délai de l appel', async () => {
    const timeout = (): TransportFailure => new TransportFailure('timeout', 'unknown');
    const transport = fakeTransport([timeout(), timeout(), timeout()]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, createPayment, { timeoutMs: 5000 }),
    );
    expect(error).toBeInstanceOf(PasserelleTimeoutError);
    expect((error as PasserelleTimeoutError).timeoutMs).toBe(5000);
    expect((error as PasserelleTimeoutError).attempts).toBe(3);
    expect(transport.requests.every((r) => r.timeoutMs === 5000)).toBe(true);
  });

  it('annulation : PasserelleAbortError, jamais relancée', async () => {
    const transport = fakeTransport([new TransportFailure('aborted', 'not_sent'), { status: 200 }]);
    const error = await rejectionOf(executeRequest(createTestContext(transport).ctx, getPayment));
    expect(error).toBeInstanceOf(PasserelleAbortError);
    expect((error as PasserelleAbortError).requestOutcome).toBe('not_sent');
    expect(transport.requests).toHaveLength(1);
  });

  it('annulation pendant l attente : résultat des tentatives précédentes', async () => {
    const transport = fakeTransport([reset()]);
    const { ctx } = createTestContext(transport, {
      sleep: () => Promise.reject(new TransportFailure('aborted', 'not_sent')),
    });
    const error = await rejectionOf(executeRequest(ctx, createPayment));
    expect(error).toBeInstanceOf(PasserelleAbortError);
    expect((error as PasserelleAbortError).requestOutcome).toBe('unknown');
    expect((error as PasserelleAbortError).idempotencyKey).toMatch(SDK_KEY);
  });

  it('annulation pendant l attente d un 429 : unknown', async () => {
    const transport = fakeTransport([{ status: 429 }]);
    const { ctx } = createTestContext(transport, {
      sleep: () => Promise.reject(new TransportFailure('aborted', 'not_sent')),
    });
    const error = await rejectionOf(executeRequest(ctx, getPayment));
    expect((error as PasserelleAbortError).requestOutcome).toBe('unknown');
  });

  it('erreur inattendue du transport : traitée comme une erreur réseau', async () => {
    const transport = fakeTransport([new Error('boom')]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, getPayment, { maxRetries: 0 }),
    );
    expect(error).toBeInstanceOf(PasserelleConnectionError);
    expect((error as Error).message).toContain('(erreur réseau)');
  });
});

describe('executeRequest : erreurs', () => {
  it('2xx illisible : invalid_response, jamais présenté comme un échec net', async () => {
    const transport = fakeTransport([{ status: 201, bodyText: '<html>ok</html>' }]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, createPayment, {
        idempotencyKey: 'order-1-attempt-1',
      }),
    );
    expect(error).toBeInstanceOf(PasserelleAPIError);
    expect((error as PasserelleAPIError).code).toBe('invalid_response');
    expect((error as PasserelleAPIError).status).toBe(201);
    expect((error as PasserelleAPIError).idempotencyKey).toBe('order-1-attempt-1');
    expect((error as Error).message).toContain("l'opération a peut-être été exécutée");
  });

  it('erreur HTTP : corps JSON lu, avertissements transmis', async () => {
    const transport = fakeTransport([
      {
        status: 400,
        body: { message: ['amount must be a positive number'], error: 'Bad Request' },
        headers: { 'passerelle-warning': 'avertissement' },
      },
    ]);
    const { ctx, warnings } = createTestContext(transport);
    const error = await rejectionOf(executeRequest(ctx, createPayment));
    expect((error as BadRequestError).messages).toEqual(['amount must be a positive number']);
    expect(warnings).toEqual(['avertissement']);
  });

  it('erreur HTTP sans corps JSON', async () => {
    const transport = fakeTransport([{ status: 500, bodyText: 'Internal' }]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, cancelSubscription),
    );
    expect((error as InternalServerError).messages).toEqual(['Réponse HTTP 500 : Internal']);
  });
});

describe('executeRequest : validation avant envoi', () => {
  const cases: readonly (readonly [string, RequestSpec, Parameters<typeof executeRequest>[2]])[] = [
    ['idempotencyKey hors création', getPayment, { idempotencyKey: 'k' }],
    ['idempotencyKey avec espace', createPayment, { idempotencyKey: 'avec espace' }],
    ['idempotencyKey trop longue', createPayment, { idempotencyKey: 'x'.repeat(256) }],
    ['maxRetries trop grand', getPayment, { maxRetries: 11 }],
    ['maxRetries négatif', getPayment, { maxRetries: -1 }],
    ['maxRetries décimal', getPayment, { maxRetries: 1.5 }],
    ['timeoutMs nul', getPayment, { timeoutMs: 0 }],
    ['timeoutMs NaN', getPayment, { timeoutMs: Number.NaN }],
    ['Authorization remplacée', getPayment, { headers: { Authorization: 'Bearer autre' } }],
    ['Idempotency-Key remplacée', createPayment, { headers: { 'Idempotency-Key': 'x' } }],
  ];

  for (const [name, spec, options] of cases) {
    it(`${name} : PasserelleValidationError, rien n est envoyé`, async () => {
      const transport = fakeTransport([{ status: 200 }]);
      const error = await rejectionOf(
        executeRequest(createTestContext(transport).ctx, spec, options),
      );
      expect(error).toBeInstanceOf(PasserelleValidationError);
      expect(transport.requests).toHaveLength(0);
    });
  }

  it('corps circulaire : PasserelleValidationError', async () => {
    const body: Record<string, unknown> = {};
    body['self'] = body;
    const transport = fakeTransport([{ status: 200 }]);
    const error = await rejectionOf(
      executeRequest(createTestContext(transport).ctx, { ...createPayment, body }),
    );
    expect(error).toBeInstanceOf(PasserelleValidationError);
    expect(transport.requests).toHaveLength(0);
  });
});

describe('executeRequest : observabilité', () => {
  it('hooks appelés à chaque tentative, une exception de hook est ignorée', async () => {
    const seen: string[] = [];
    const transport = fakeTransport([reset(), { status: 200, body: PAYMENT }]);
    const { ctx, logs } = createTestContext(transport, {
      onRequest: (info) => {
        seen.push(`req:${info.attempt}`);
        throw new Error('hook cassé');
      },
      onResponse: (info) => {
        seen.push(`res:${info.attempt}:${String(info.status)}:${String(info.failure)}`);
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- vérifie le cas d'une valeur non Error
        throw 'pas une Error';
      },
    });
    const { data } = await executeRequest(ctx, getPayment);
    expect(data).toEqual(PAYMENT);
    expect(seen).toEqual(['req:1', 'res:1:undefined:network', 'req:2', 'res:2:200:undefined']);
    expect(logs.filter((l) => l.level === 'warn')).toHaveLength(4);
    expect(JSON.stringify(logs)).toContain('valeur non Error');
  });

  it('aucun log ne contient la clé API', async () => {
    const transport = fakeTransport([reset(), { status: 400, body: { message: 'x' } }]);
    const { ctx, logs } = createTestContext(transport);
    await rejectionOf(executeRequest(ctx, createPayment));
    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs)).not.toContain(TEST_KEY);
  });
});

describe('paramètres de chemin et query', () => {
  it('pathParam encode un identifiant valide', () => {
    expect(pathParam('reference', 'pay_0d9a ce5b')).toBe('pay_0d9a%20ce5b');
  });

  it.each(['', '  ', '.', '..', 'pay/../admin', 42, undefined])('pathParam refuse %s', (value) => {
    expect(() => pathParam('reference', value)).toThrow(PasserelleValidationError);
  });

  it('sequenceParam accepte un entier ≥ 1', () => {
    expect(sequenceParam('sequence', 3)).toBe('3');
  });

  it.each([0, -1, 1.5, '3', Number.NaN])('sequenceParam refuse %s', (value) => {
    expect(() => sequenceParam('sequence', value)).toThrow(PasserelleValidationError);
  });

  it('serializeQuery : dates ISO, booléens, nombres, valeurs vides ignorées', () => {
    expect(
      serializeQuery({
        from: new Date('2026-11-01T00:00:00Z'),
        overdue: true,
        limit: 100,
        q: 'pay_1',
        status: undefined,
        page: null,
      }),
    ).toBe('?from=2026-11-01T00%3A00%3A00.000Z&overdue=true&limit=100&q=pay_1');
    expect(serializeQuery({})).toBe('');
    expect(serializeQuery(undefined)).toBe('');
  });

  it('serializeQuery refuse une date invalide', () => {
    expect(() => serializeQuery({ from: new Date('pas une date') })).toThrow(
      PasserelleValidationError,
    );
  });
});

describe('User-Agent', () => {
  it('formatUserAgent : SDK, runtime et application', () => {
    expect(formatUserAgent('14.18.0')).toBe(`passerelle-sdk-typescript/${VERSION} node/14.18.0`);
    expect(formatUserAgent(undefined, { name: 'ma boutique', version: '1.2.0' })).toBe(
      `passerelle-sdk-typescript/${VERSION} runtime/inconnu ma-boutique/1.2.0`,
    );
    expect(formatUserAgent('20.0.0', { name: 'éé' })).toBe(
      `passerelle-sdk-typescript/${VERSION} node/20.0.0 --`,
    );
    expect(formatUserAgent('20.0.0', { name: '' })).toBe(
      `passerelle-sdk-typescript/${VERSION} node/20.0.0 app`,
    );
  });

  it('detectNodeVersion', () => {
    expect(detectNodeVersion()).toBe(process.versions.node);
    expect(detectNodeVersion({})).toBeUndefined();
    expect(detectNodeVersion({ process: { versions: { node: 22 } } })).toBeUndefined();
  });

  it('buildUserAgent utilise la version de Node courante', () => {
    expect(buildUserAgent()).toContain(`node/${process.versions.node}`);
  });
});

describe('executeRequest : route publique et identifiant de requête', () => {
  it('authenticated: false : aucune authentification envoyée', async () => {
    const transport = fakeTransport([{ status: 200, body: PAYMENT }]);
    await executeRequest(createTestContext(transport).ctx, { ...getPayment, authenticated: false });
    expect(transport.requests[0]?.headers['authorization']).toBeUndefined();
  });

  it('requestId : x-request-id, sinon x-railway-request-id (seul présent en réalité)', async () => {
    const railway = fakeTransport([
      { status: 200, body: PAYMENT, headers: { 'x-railway-request-id': 'kKUt2PSNTyODZ-WO7fhULg' } },
    ]);
    const { meta } = await executeRequest(createTestContext(railway).ctx, getPayment);
    expect(meta.requestId).toBe('kKUt2PSNTyODZ-WO7fhULg');
  });
});
