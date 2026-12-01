import { describe, expect, it, vi } from 'vitest';
import {
  AuthenticationError,
  BadRequestError,
  ConflictError,
  IdempotencyConflictError,
  InternalServerError,
  NoGatewayAvailableError,
  NotFoundError,
  PasserelleAPIError,
  PasserelleAbortError,
  PasserelleConfigError,
  PasserelleConnectionError,
  PasserelleError,
  PasserelleTimeoutError,
  PasserelleValidationError,
  PaymentVerificationError,
  PermissionDeniedError,
  PaymentWaitTimeoutError,
  RateLimitError,
  UntrustedRedirectError,
  WebhookSignatureVerificationError,
  classifyRequestOutcome,
  createAPIError,
  networkErrorCode,
} from '../../../src/core/errors';
import type { CreateAPIErrorInput } from '../../../src/core/errors';

const BRAND = Symbol.for('@abecedaire/passerelle-sdk/error');
const LONG_PROD = `sk_${'b'.repeat(40)}LAST`;

function input(overrides: Partial<CreateAPIErrorInput> = {}): CreateAPIErrorInput {
  return {
    status: 400,
    method: 'POST',
    path: '/payments',
    attempts: 1,
    headers: {},
    body: undefined,
    bodyText: '',
    keyEnvironment: 'production',
    ...overrides,
  };
}

/**
 * Vérifie l'instance au runtime et réduit le type pour la suite du test.
 */
export function assertInstanceOf<T>(
  value: unknown,
  ctor: abstract new (...args: never[]) => T,
): asserts value is T {
  expect(value).toBeInstanceOf(ctor);
}

const hasInstance = (self: unknown, value: unknown): boolean =>
  PasserelleError[Symbol.hasInstance].call(self, value);

describe('noms de classes', () => {
  const classes: readonly (readonly [{ readonly errorName: string }, string])[] = [
    [PasserelleError, 'PasserelleError'],
    [PasserelleConfigError, 'PasserelleConfigError'],
    [PasserelleValidationError, 'PasserelleValidationError'],
    [PasserelleConnectionError, 'PasserelleConnectionError'],
    [PasserelleTimeoutError, 'PasserelleTimeoutError'],
    [PaymentVerificationError, 'PaymentVerificationError'],
    [UntrustedRedirectError, 'UntrustedRedirectError'],
    [PasserelleAPIError, 'PasserelleAPIError'],
    [BadRequestError, 'BadRequestError'],
    [AuthenticationError, 'AuthenticationError'],
    [PermissionDeniedError, 'PermissionDeniedError'],
    [NotFoundError, 'NotFoundError'],
    [ConflictError, 'ConflictError'],
    [IdempotencyConflictError, 'IdempotencyConflictError'],
    [RateLimitError, 'RateLimitError'],
    [NoGatewayAvailableError, 'NoGatewayAvailableError'],
    [InternalServerError, 'InternalServerError'],
    [WebhookSignatureVerificationError, 'WebhookSignatureVerificationError'],
    [PasserelleAbortError, 'PasserelleAbortError'],
    [PaymentWaitTimeoutError, 'PaymentWaitTimeoutError'],
  ];

  for (const [cls, name] of classes) {
    it(`${name} déclare son propre errorName`, () => {
      expect(Object.prototype.hasOwnProperty.call(cls, 'errorName')).toBe(true);
      expect(cls.errorName).toBe(name);
    });
  }
});

describe('PasserelleError et instanceof', () => {
  it('porte name, message et cause non énumérable', () => {
    const cause = new Error('origine');
    const err = new PasserelleConfigError('config', { cause });
    expect(err.name).toBe('PasserelleConfigError');
    expect(err.message).toBe('config');
    expect(err.cause).toBe(cause);
    expect(Object.keys(err)).not.toContain('cause');
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(PasserelleError);
  });

  it("n'ajoute pas de cause quand elle n'est pas fournie", () => {
    expect('cause' in new PasserelleConfigError('x')).toBe(false);
    expect('cause' in new PasserelleConfigError('x', {})).toBe(false);
  });

  it('reste fiable entre deux copies du module', async () => {
    vi.resetModules();
    const copy = await import('../../../src/core/errors');
    expect(copy.NotFoundError).not.toBe(NotFoundError);

    const foreign = copy.createAPIError(input({ status: 404, method: 'GET', path: '/payments/x' }));
    expect(foreign instanceof NotFoundError).toBe(true);
    expect(foreign instanceof PasserelleAPIError).toBe(true);
    expect(foreign instanceof PasserelleError).toBe(true);
    expect(foreign instanceof BadRequestError).toBe(false);
    expect(new Error('x') instanceof PasserelleError).toBe(false);
  });

  it('refuse les cas dégénérés', () => {
    expect(hasInstance({}, new PasserelleError('x'))).toBe(false);
    expect(hasInstance(PasserelleError, 5)).toBe(false);
    expect(hasInstance(PasserelleError, null)).toBe(false);
    expect(hasInstance(PasserelleError, { [BRAND]: 'PasserelleError' })).toBe(false);
    expect(hasInstance(PasserelleError, { [BRAND]: ['Autre'] })).toBe(false);
    expect(hasInstance(PasserelleError, { [BRAND]: ['PasserelleError'] })).toBe(true);
  });

  it('gère une sous-classe marchande sans errorName propre', () => {
    class Custom extends PasserelleError {}
    const err = new Custom('x');
    expect(err).toBeInstanceOf(Custom);
    expect(err.name).toBe('PasserelleError');
    expect(hasInstance(Custom, { [BRAND]: ['PasserelleError'] })).toBe(false);
  });
});

describe('createAPIError', () => {
  it('400 : message chaîne, libellé et contexte', () => {
    const err = createAPIError(
      input({
        body: {
          statusCode: 400,
          message: 'amount must be a positive number',
          error: 'Bad Request',
        },
        bodyText: '{}',
        attempts: 2,
      }),
    );
    expect(err).toBeInstanceOf(BadRequestError);
    expect(err.code).toBe('bad_request');
    expect(err.messages).toEqual(['amount must be a positive number']);
    expect(err.errorLabel).toBe('Bad Request');
    expect(err.attempts).toBe(2);
    expect(err.message).toBe('amount must be a positive number (HTTP 400, POST /payments)');
  });

  it('message en tableau, valeurs vides et non textuelles ignorées', () => {
    const err = createAPIError(
      input({ body: { message: ['a invalide', '', 42, 'b invalide'], error: 7 } }),
    );
    expect(err.messages).toEqual(['a invalide', 'b invalide']);
    expect(err.errorLabel).toBeUndefined();
    expect(err.message.startsWith('a invalide ; b invalide')).toBe(true);
  });

  it('tableau vide : message de repli', () => {
    const err = createAPIError(input({ body: { message: [] } }));
    expect(err.messages).toEqual(['Réponse HTTP 400 sans message.']);
  });

  it('corps non JSON : extrait tronqué et rawBody textuel', () => {
    const html = `<html>${'x'.repeat(800)}</html>`;
    const err = createAPIError(input({ status: 502, body: undefined, bodyText: html }));
    expect(err).toBeInstanceOf(InternalServerError);
    expect(err.messages[0]).toContain('Réponse HTTP 502 : <html>');
    expect(err.messages[0]).toContain('caractères tronqués');
    expect(typeof err.rawBody).toBe('string');
  });

  it('corps absent : rawBody undefined', () => {
    const err = createAPIError(input({ body: null, bodyText: '   ' }));
    expect(err.rawBody).toBeUndefined();
    expect(err.messages).toEqual(['Réponse HTTP 400 sans message.']);
  });

  it('corps tableau : traité comme un texte', () => {
    const err = createAPIError(input({ body: ['x'], bodyText: '["x"]' }));
    expect(err.messages).toEqual(['Réponse HTTP 400 : ["x"]']);
  });

  it.each([
    [401, AuthenticationError, 'authentication_failed'],
    [404, NotFoundError, 'not_found'],
    [500, InternalServerError, 'internal_server_error'],
  ] as const)('%i : classe et code', (status, cls, code) => {
    const err = createAPIError(input({ status }));
    expect(err).toBeInstanceOf(cls);
    expect(err.code).toBe(code);
  });

  it('403 clé sandbox sur route interdite : message de l API transmis tel quel', () => {
    const message =
      'La clé sandbox ne sert qu’à créer et suivre des paiements et des souscriptions simulés. Pour cette opération, utilisez votre clé de production ou le tableau de bord.';
    const err = createAPIError(
      input({
        status: 403,
        method: 'GET',
        path: '/health/gateways',
        keyEnvironment: 'sandbox',
        body: { message, error: 'Forbidden', statusCode: 403 },
      }),
    );
    expect(err).toBeInstanceOf(PermissionDeniedError);
    expect(err.message).toBe(`${message} (HTTP 403, GET /health/gateways)`);
  });

  it('403 sur POST /subscriptions : aide activation', () => {
    const err = createAPIError(input({ status: 403, path: '/subscriptions' }));
    expect(err.message).toContain('subscriptions.updateSettings({ enabled: true })');
  });

  it('403 clé de production ailleurs : aucune aide', () => {
    const err = createAPIError(input({ status: 403, method: 'GET', path: '/merchants/me' }));
    expect(err.message).toBe('Réponse HTTP 403 sans message. (HTTP 403, GET /merchants/me)');
  });

  it('409 avec clé : IdempotencyConflictError', () => {
    const err = createAPIError(input({ status: 409, idempotencyKey: 'order-1-attempt-1' }));
    expect(err).toBeInstanceOf(IdempotencyConflictError);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe('idempotency_conflict');
    expect(err.idempotencyKey).toBe('order-1-attempt-1');
  });

  it('409 sans clé : ConflictError simple', () => {
    const err = createAPIError(
      input({ status: 409, path: '/subscriptions/sub_1/installments/3/payment' }),
    );
    expect(err).toBeInstanceOf(ConflictError);
    expect(err).not.toBeInstanceOf(IdempotencyConflictError);
    expect(err.code).toBe('conflict');
  });

  it('429 : retryAfterMs transmis ou absent', () => {
    const withDelay = createAPIError(input({ status: 429, retryAfterMs: 1500 }));
    assertInstanceOf(withDelay, RateLimitError);
    expect(withDelay.retryAfterMs).toBe(1500);

    const without = createAPIError(input({ status: 429 }));
    assertInstanceOf(without, RateLimitError);
    expect(without.retryAfterMs).toBeUndefined();
  });

  it('503 sur une création : NoGatewayAvailableError', () => {
    expect(createAPIError(input({ status: 503 }))).toBeInstanceOf(NoGatewayAvailableError);
    expect(createAPIError(input({ status: 503, path: '/subscriptions' }))).toBeInstanceOf(
      NoGatewayAvailableError,
    );
  });

  it('503 hors création : InternalServerError', () => {
    const err = createAPIError(input({ status: 503, method: 'GET', path: '/payments/pay_1' }));
    expect(err).toBeInstanceOf(InternalServerError);
    expect(err).not.toBeInstanceOf(NoGatewayAvailableError);
  });

  it('3xx : redirection refusée, avec ou sans Location', () => {
    const withLocation = createAPIError(
      input({ status: 302, headers: { location: 'https://evil.example/x' } }),
    );
    expect(withLocation.code).toBe('unexpected_redirect');
    expect(withLocation.message).toContain('vers https://evil.example/x');
    const without = createAPIError(input({ status: 301 }));
    expect(without.message).toContain('Redirection HTTP 301 inattendue :');
  });

  it('autre 4xx : PasserelleAPIError générique', () => {
    const err = createAPIError(input({ status: 422 }));
    expect(err.constructor).toBe(PasserelleAPIError);
    expect(err.code).toBe('api_error');
  });

  it('retire la query string du chemin', () => {
    const err = createAPIError(
      input({ status: 400, method: 'GET', path: '/transactions?q=secret' }),
    );
    expect(err.path).toBe('/transactions');
  });

  it('masque clé, PII et en-têtes sensibles, et fige les copies', () => {
    const err = createAPIError(
      input({
        body: { message: `clé ${LONG_PROD} invalide`, customerPhone: '+22890123456' },
        headers: { authorization: `Bearer ${LONG_PROD}`, 'x-ratelimit-remaining': '0' },
      }),
    );
    expect(err.message).not.toContain(LONG_PROD);
    expect(err.messages[0]).toBe('clé sk_****LAST invalide');
    expect(err.rawBody).toEqual({
      message: 'clé sk_****LAST invalide',
      customerPhone: '+228****3456',
    });
    expect(err.headers).toEqual({
      authorization: 'Bearer sk_****LAST',
      'x-ratelimit-remaining': '0',
    });
    expect(Object.isFrozen(err.headers)).toBe(true);
    expect(Object.isFrozen(err.messages)).toBe(true);
  });
});

describe('réseau', () => {
  it.each([
    'ENOTFOUND',
    'EAI_AGAIN',
    'ECONNREFUSED',
    'UND_ERR_CONNECT_TIMEOUT',
    'CERT_HAS_EXPIRED',
  ])('%s : not_sent', (code) => {
    expect(classifyRequestOutcome(code)).toBe('not_sent');
  });

  it.each(['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'UND_ERR_SOCKET'])('%s : unknown', (code) => {
    expect(classifyRequestOutcome(code)).toBe('unknown');
  });

  it('code absent : unknown', () => {
    expect(classifyRequestOutcome(undefined)).toBe('unknown');
  });

  it('lit le code direct ou niché dans cause', () => {
    expect(networkErrorCode({ code: 'ECONNRESET' })).toBe('ECONNRESET');
    const fetchError = new TypeError('fetch failed');
    Object.defineProperty(fetchError, 'cause', { value: { code: 'ENOTFOUND' } });
    expect(networkErrorCode(fetchError)).toBe('ENOTFOUND');
    expect(networkErrorCode({ code: '', cause: { code: 'EPIPE' } })).toBe('EPIPE');
  });

  it('renvoie undefined sans code, hors objet, ou au-delà de la profondeur', () => {
    expect(networkErrorCode(new Error('x'))).toBeUndefined();
    expect(networkErrorCode('ECONNRESET')).toBeUndefined();
    let chain: unknown = { code: 'EPIPE' };
    for (let i = 0; i < 6; i += 1) chain = { cause: chain };
    expect(networkErrorCode(chain)).toBeUndefined();
  });

  it('not_sent : renvoi sans risque', () => {
    const err = new PasserelleConnectionError({
      method: 'GET',
      path: '/payments/pay_1',
      attempts: 3,
      requestOutcome: 'not_sent',
      reason: 'ENOTFOUND',
    });
    expect(err.message).toBe(
      "Échec réseau sur GET /payments/pay_1 (ENOTFOUND) après 3 tentative(s). La requête n'a pas été transmise : elle peut être renvoyée sans risque.",
    );
    expect('cause' in err).toBe(false);
  });

  it('unknown avec clé : renvoyer avec la même clé', () => {
    const cause = new Error('reset');
    const err = new PasserelleConnectionError({
      method: 'POST',
      path: '/payments',
      attempts: 3,
      requestOutcome: 'unknown',
      reason: 'ECONNRESET',
      idempotencyKey: 'sdk_abc',
      cause,
    });
    expect(err.message).toContain("même clé d'idempotence (sdk_abc)");
    expect(err.message).toContain('jamais avec une nouvelle clé');
    expect(err.idempotencyKey).toBe('sdk_abc');
    expect(err.cause).toBe(cause);
  });

  it('unknown sans clé : relire avant d agir', () => {
    const err = new PasserelleConnectionError({
      method: 'POST',
      path: '/subscriptions/sub_1/cancel',
      attempts: 1,
      requestOutcome: 'unknown',
      reason: 'socket hang up',
    });
    expect(err.message).toContain("Relisez l'état de la ressource");
  });

  it('timeout : toujours unknown', () => {
    const err = new PasserelleTimeoutError({
      method: 'POST',
      path: '/payments',
      attempts: 1,
      timeoutMs: 60000,
      idempotencyKey: 'k',
    });
    expect(err).toBeInstanceOf(PasserelleConnectionError);
    expect(err.requestOutcome).toBe('unknown');
    expect(err.timeoutMs).toBe(60000);
    expect(err.message).toContain('délai de 60000 ms dépassé');
  });

  it('annulation : sous-classe de PasserelleConnectionError, résultat transmis', () => {
    const err = new PasserelleAbortError({
      method: 'GET',
      path: '/payments/pay_1',
      attempts: 1,
      requestOutcome: 'not_sent',
    });
    expect(err).toBeInstanceOf(PasserelleConnectionError);
    expect(err.requestOutcome).toBe('not_sent');
    expect(err.message).toContain('requête annulée par AbortSignal');
  });
});

describe('erreurs de validation et de vérification', () => {
  it('PasserelleValidationError liste les problèmes', () => {
    const err = new PasserelleValidationError([
      { field: 'amount', message: 'doit être positif' },
      { field: 'customerPhone', message: 'indicatif requis' },
    ]);
    expect(err.message).toBe(
      "Requête invalide, rien n'a été envoyé : amount : doit être positif ; customerPhone : indicatif requis",
    );
    expect(Object.isFrozen(err.issues)).toBe(true);
  });

  it('PaymentVerificationError liste tous les écarts', () => {
    const err = new PaymentVerificationError([
      { field: 'livemode', expected: true, actual: false },
      { field: 'amount', expected: 1000, actual: undefined },
    ]);
    expect(err.message).toBe(
      'Paiement non conforme, ne pas livrer : livemode (attendu true, reçu false) ; amount (attendu 1000, reçu undefined).',
    );
    expect(err.mismatches).toHaveLength(2);
    expect(Object.isFrozen(err.mismatches[0])).toBe(true);
  });

  it.each([
    ['missing_url', 'redirectUrl vaut null'],
    ['invalid_url', "n'est pas une URL valide"],
    ['insecure_protocol', "n'est pas en https"],
    ['untrusted_host', 'Hôte de redirection inattendu (passerelle.abecedaire.tg.evil.com)'],
  ] as const)('UntrustedRedirectError %s', (reason, text) => {
    const err = new UntrustedRedirectError(reason, 'passerelle.abecedaire.tg.evil.com');
    expect(err.reason).toBe(reason);
    expect(err.host).toBe('passerelle.abecedaire.tg.evil.com');
    expect(err.message).toContain(text);
  });
});
