import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BASE_URL,
  detectBrowser,
  readProcessEnv,
  resolveConfig,
} from '../../../src/core/config';
import type { PasserelleOptions } from '../../../src/core/config';
import { PasserelleConfigError } from '../../../src/core/errors';

const KEY = `sk_sandbox_${'a'.repeat(30)}WXYZ`;
const NO_ENV = {};
const SERVER = {};

function resolve(
  options: PasserelleOptions,
  env: Record<string, string> = NO_ENV,
  global: unknown = SERVER,
) {
  return resolveConfig(options, env, global);
}

function configError(run: () => unknown): PasserelleConfigError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(PasserelleConfigError);
    return error as PasserelleConfigError;
  }
  throw new Error('PasserelleConfigError attendue.');
}

describe('resolveConfig : clé API', () => {
  it('valeurs par défaut', () => {
    const config = resolve({ apiKey: KEY });
    expect(config).toMatchObject({
      apiKey: KEY,
      keyEnvironment: 'sandbox',
      baseUrl: DEFAULT_BASE_URL,
      timeoutMs: 60_000,
      maxRetries: 2,
      autoIdempotency: true,
      validation: true,
      logLevel: 'warn',
      trustedRedirectHosts: ['passerelle.abecedaire.tg'],
      isBrowser: false,
    });
    expect(config.logger).toBe(console);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('lit PASSERELLE_API_KEY en l absence de apiKey', () => {
    expect(resolve({}, { PASSERELLE_API_KEY: KEY }).apiKey).toBe(KEY);
  });

  it('clé absente : message explicite', () => {
    expect(configError(() => resolve({})).message).toContain('PASSERELLE_API_KEY');
    expect(configError(() => resolve({ apiKey: '' })).message).toContain('Clé API absente');
  });

  it('clé mal formée : refusée sans être affichée', () => {
    const bad = 'pk_secret_value_123';
    const error = configError(() => resolve({ apiKey: bad }));
    expect(error.message).toContain('sk_');
    expect(error.message).not.toContain(bad);
  });

  it('sk_test_ : production', () => {
    expect(resolve({ apiKey: 'sk_test_abc' }).keyEnvironment).toBe('production');
  });
});

describe('resolveConfig : baseUrl', () => {
  it.each([
    ['https://api.example.tg/', 'https://api.example.tg'],
    ['https://api.example.tg/v1//', 'https://api.example.tg/v1'],
  ])('%s devient %s', (raw, expected) => {
    expect(resolve({ apiKey: KEY, baseUrl: raw }).baseUrl).toBe(expected);
  });

  it('http autorisé pour localhost avec allowInsecureHttp', () => {
    expect(
      resolve({ apiKey: KEY, baseUrl: 'http://127.0.0.1:4010', allowInsecureHttp: true }).baseUrl,
    ).toBe('http://127.0.0.1:4010');
  });

  it.each([
    ['http sans allowInsecureHttp', { baseUrl: 'http://localhost:4010' }],
    ['http distant', { baseUrl: 'http://api.example.tg', allowInsecureHttp: true }],
    ['ftp', { baseUrl: 'ftp://api.example.tg' }],
    ['identifiants', { baseUrl: 'https://user:pass@api.example.tg' }],
    ['query string', { baseUrl: 'https://api.example.tg?x=1' }],
    ['fragment', { baseUrl: 'https://api.example.tg#x' }],
    ['URL invalide', { baseUrl: 'pas une url' }],
    ['non textuelle', { baseUrl: 42 as unknown as string }],
  ])('refuse : %s', (_name, options) => {
    expect(configError(() => resolve({ apiKey: KEY, ...options })).message).toContain('baseUrl');
  });
});

describe('resolveConfig : autres options', () => {
  it('liste tous les problèmes dans une seule erreur', () => {
    const error = configError(() =>
      resolve({
        apiKey: KEY,
        timeoutMs: 0,
        maxRetries: 11,
        logLevel: 'trace' as never,
        logger: {} as never,
        fetch: 'non' as never,
        autoIdempotency: 'oui' as never,
        defaultHeaders: { Authorization: 'Bearer x', 'X-Num': 1 as unknown as string },
        appInfo: { name: ' ' },
        trustedRedirectHosts: [],
      }),
    );
    for (const fragment of [
      'timeoutMs',
      'maxRetries',
      'logLevel',
      'logger',
      'fetch : fonction attendue',
      'autoIdempotency : booléen attendu',
      'defaultHeaders.Authorization',
      'defaultHeaders.X-Num',
      'appInfo',
      'trustedRedirectHosts',
    ]) {
      expect(error.message).toContain(fragment);
    }
  });

  it('defaultHeaders non objet', () => {
    expect(
      configError(() => resolve({ apiKey: KEY, defaultHeaders: 'x' as never })).message,
    ).toContain('defaultHeaders : objet attendu');
  });

  it('appInfo : version non textuelle, ou appInfo non objet', () => {
    expect(() => resolve({ apiKey: KEY, appInfo: { name: 'app', version: 2 as never } })).toThrow(
      PasserelleConfigError,
    );
    expect(() => resolve({ apiKey: KEY, appInfo: null as never })).toThrow(PasserelleConfigError);
  });

  it('trustedRedirectHosts normalisés', () => {
    expect(
      resolve({ apiKey: KEY, trustedRedirectHosts: [' Pay.Example.TG '] }).trustedRedirectHosts,
    ).toEqual(['pay.example.tg']);
  });

  it('options valides conservées et figées', () => {
    const fetch = () => Promise.reject(new Error('non utilisé'));
    const config = resolve({
      apiKey: KEY,
      timeoutMs: 5000,
      maxRetries: 0,
      autoIdempotency: false,
      validation: false,
      fetch,
      logLevel: 'off',
      appInfo: { name: 'boutique', version: '1.0.0' },
      defaultHeaders: { 'X-Tenant': 'a' },
    });
    expect(config).toMatchObject({
      timeoutMs: 5000,
      maxRetries: 0,
      autoIdempotency: false,
      validation: false,
      fetch,
      logLevel: 'off',
      appInfo: { name: 'boutique', version: '1.0.0' },
      defaultHeaders: { 'X-Tenant': 'a' },
    });
    expect(Object.isFrozen(config.defaultHeaders)).toBe(true);
  });

  it('logger non objet', () => {
    expect(
      configError(() => resolve({ apiKey: KEY, logger: 'console' as never })).message,
    ).toContain('logger : objet avec debug, info, warn et error');
  });
});

describe('resolveConfig : navigateur', () => {
  const browser = { window: {}, document: {} };

  it('détecte un navigateur', () => {
    expect(detectBrowser(browser)).toBe(true);
    expect(detectBrowser({ window: {} })).toBe(false);
  });

  it('refuse par défaut, avant même de lire la clé', () => {
    expect(configError(() => resolve({}, NO_ENV, browser)).message).toContain('côté serveur');
  });

  it('accepte avec dangerouslyAllowBrowser', () => {
    expect(resolve({ apiKey: KEY, dangerouslyAllowBrowser: true }, NO_ENV, browser).isBrowser).toBe(
      true,
    );
  });
});

describe('readProcessEnv', () => {
  it('lit process.env, ou rend un objet vide sans process (runtime edge)', () => {
    expect(readProcessEnv({ process: { env: { PASSERELLE_API_KEY: KEY } } })).toEqual({
      PASSERELLE_API_KEY: KEY,
    });
    expect(readProcessEnv({ process: {} })).toEqual({});
    expect(readProcessEnv({})).toEqual({});
    expect(readProcessEnv()).toBe(process.env);
  });
});
