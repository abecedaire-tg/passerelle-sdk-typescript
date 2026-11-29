import { inspect } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Passerelle } from '../../src/client';
import { PasserelleConfigError } from '../../src/core/errors';
import type { Logger } from '../../src/core/logger';
import type { FetchLike, FetchLikeInit } from '../../src/core/transport/types';
import { VERSION } from '../../src/core/version';

const KEY = `sk_sandbox_${'s'.repeat(30)}CLE1`;
const PROD_KEY = `sk_${'p'.repeat(40)}PRD1`;
const HEALTH = [
  {
    gatewayCode: 'PAYGATE_GLOBAL',
    status: 'UP',
    latencyMsAvg: 320,
    successRate: 0.98,
    sampledAt: null,
  },
];

function jsonFetch(body: unknown, headers: Record<string, string> = {}) {
  return vi.fn<FetchLike>(() =>
    Promise.resolve({
      status: 200,
      headers: {
        forEach: (callback) => {
          for (const [k, v] of Object.entries(headers)) callback(v, k);
        },
      },
      text: () => Promise.resolve(JSON.stringify(body)),
    }),
  );
}

function sentInit(fetch: ReturnType<typeof jsonFetch>, call = 0): FetchLikeInit {
  return (fetch.mock.calls[call] as [string, FetchLikeInit])[1];
}

function silentLogger(): Logger & { all: unknown[][] } {
  const all: unknown[][] = [];
  const push = (...args: unknown[]): void => {
    all.push(args);
  };
  return { all, debug: push, info: push, warn: push, error: push };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Passerelle', () => {
  it('appelle l API avec la clé, le User-Agent et le fetch injecté', async () => {
    const fetch = jsonFetch(HEALTH);
    const client = new Passerelle({
      apiKey: PROD_KEY,
      fetch,
      appInfo: { name: 'boutique', version: '2.0.0' },
    });

    expect(await client.health.gateways()).toEqual(HEALTH);
    const [url] = fetch.mock.calls[0] as [string, FetchLikeInit];
    expect(url).toBe('https://api.passerelle.abecedaire.tg/health/gateways');
    expect(sentInit(fetch).headers['authorization']).toBe(`Bearer ${PROD_KEY}`);
    expect(sentInit(fetch).headers['user-agent']).toBe(
      `passerelle-sdk-typescript/${VERSION} node/${process.versions.node} boutique/2.0.0`,
    );
  });

  it('keyEnvironment déduit de la clé', () => {
    expect(new Passerelle({ apiKey: KEY }).keyEnvironment).toBe('sandbox');
    expect(new Passerelle({ apiKey: 'sk_test_abc' }).keyEnvironment).toBe('production');
  });

  it('configuration invalide : PasserelleConfigError', () => {
    expect(() => new Passerelle({ apiKey: KEY, timeoutMs: -1 })).toThrow(PasserelleConfigError);
  });

  it('client figé', () => {
    const client = new Passerelle({ apiKey: KEY });
    expect(Object.isFrozen(client)).toBe(true);
    expect(() => {
      (client as { keyEnvironment: string }).keyEnvironment = 'production';
    }).toThrow(TypeError);
  });

  it('withOptions renvoie un nouveau client, l original est inchangé', async () => {
    const fetch = jsonFetch(HEALTH);
    const client = new Passerelle({ apiKey: KEY, fetch, baseUrl: 'https://a.example.tg' });
    const other = client.withOptions({ apiKey: PROD_KEY });

    expect(other).not.toBe(client);
    expect(other.keyEnvironment).toBe('production');
    expect(other.baseUrl).toBe('https://a.example.tg');
    expect(client.keyEnvironment).toBe('sandbox');
    await other.health.gateways();
    expect(sentInit(fetch).headers['authorization']).toBe(`Bearer ${PROD_KEY}`);
    expect(client.withOptions().keyEnvironment).toBe('sandbox');
  });

  it('la clé n apparaît dans aucune sérialisation', () => {
    const client = new Passerelle({ apiKey: PROD_KEY });
    const outputs = [
      JSON.stringify(client),
      inspect(client, { showHidden: true, depth: null }),
      inspect(client.health, { showHidden: true, depth: null }),
      JSON.stringify(Object.keys(client)),
    ];
    for (const output of outputs) expect(output).not.toContain(PROD_KEY);
    expect(client.toJSON()).toEqual({
      keyEnvironment: 'production',
      apiKey: 'sk_****PRD1',
      baseUrl: 'https://api.passerelle.abecedaire.tg',
    });
  });

  it('aucun log debug ne contient la clé', async () => {
    const logger = silentLogger();
    const client = new Passerelle({
      apiKey: PROD_KEY,
      fetch: jsonFetch(HEALTH),
      logger,
      logLevel: 'debug',
    });
    await client.health.gateways();
    expect(logger.all.length).toBeGreaterThan(0);
    expect(JSON.stringify(logger.all)).not.toContain(PROD_KEY);
  });

  it('Passerelle-Warning : onWarning à chaque réponse', async () => {
    const onWarning = vi.fn();
    const fetch = jsonFetch(HEALTH, { 'passerelle-warning': 'client-test-warning-1' });
    const client = new Passerelle({ apiKey: PROD_KEY, fetch, onWarning });
    await client.health.gateways();
    await client.health.gateways();
    expect(onWarning).toHaveBeenCalledTimes(2);
    expect(onWarning).toHaveBeenCalledWith({ message: 'client-test-warning-1', source: 'api' });
  });

  it('Passerelle-Warning sans onWarning : journalisé une seule fois', async () => {
    const logger = silentLogger();
    const fetch = jsonFetch(HEALTH, { 'passerelle-warning': 'client-test-warning-2' });
    const client = new Passerelle({ apiKey: PROD_KEY, fetch, logger });
    await client.health.gateways();
    await client.health.gateways();
    const matching = logger.all.filter((call) =>
      JSON.stringify(call).includes('client-test-warning-2'),
    );
    expect(matching).toHaveLength(1);
  });

  it('navigateur : refusé par défaut', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {});
    expect(() => new Passerelle({ apiKey: KEY })).toThrow(PasserelleConfigError);
  });

  it('navigateur avec dangerouslyAllowBrowser : avertissement, pas de User-Agent', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {});
    const logger = silentLogger();
    const fetch = jsonFetch(HEALTH);
    const client = new Passerelle({
      apiKey: PROD_KEY,
      fetch,
      logger,
      dangerouslyAllowBrowser: true,
    });
    await client.health.gateways();
    expect(JSON.stringify(logger.all)).toContain('dangerouslyAllowBrowser');
    expect(sentInit(fetch).headers['user-agent']).toBeUndefined();
  });

  it('avertissement du SDK (incohérence livemode) : onWarning avec source sdk', async () => {
    const onWarning = vi.fn();
    const fetch = jsonFetch({ reference: 'pay_1', status: 'pending', livemode: false });
    const client = new Passerelle({ apiKey: PROD_KEY, fetch, onWarning });
    await client.payments.retrieve('pay_1');
    expect(onWarning).toHaveBeenCalledWith({
      message: expect.stringContaining('livemode: false') as unknown,
      source: 'sdk',
    });
  });
});
