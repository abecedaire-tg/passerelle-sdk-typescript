import { resolveConfig } from './core/config';
import type { PasserelleOptions } from './core/config';
import type { KeyEnvironment } from './core/key';
import { createLog, createWarningEmitter } from './core/logger';
import { maskApiKey } from './core/redact';
import { buildUserAgent } from './core/request';
import type { RequestContext } from './core/request';
import { sleep } from './core/retry';
import { selectTransport } from './core/transport';
import { Health } from './resources/health';
import { Merchants } from './resources/merchants';
import { Payments } from './resources/payments';
import { Settlements } from './resources/settlements';
import { Subscriptions } from './resources/subscriptions';
import { Transactions } from './resources/transactions';

const BROWSER_WARNING =
  'dangerouslyAllowBrowser est activé : la clé API est lisible par tout visiteur de la page. Créez les paiements côté serveur et redirigez le client vers redirectUrl.';

/** Forme publique et masquée du client (toJSON, util.inspect). */
export interface PasserelleSummary {
  readonly keyEnvironment: KeyEnvironment;
  readonly apiKey: string;
  readonly baseUrl: string;
}

/**
 * Client officiel de l'API Passerelle. Configuration figée à la construction.
 *
 * @example
 * const passerelle = new Passerelle({ apiKey: process.env.PASSERELLE_API_KEY });
 */
export class Passerelle {
  /**
   * Environnement déduit de la clé : c'est elle qui décide si un paiement est réel ou simulé.
   * Attention : une clé `sk_test_` est une clé de PRODUCTION (clés créées avant le 30/09/2026).
   */
  readonly keyEnvironment: KeyEnvironment;
  readonly baseUrl: string;
  readonly payments: Payments;
  readonly subscriptions: Subscriptions;
  readonly transactions: Transactions;
  readonly settlements: Settlements;
  readonly merchants: Merchants;
  readonly health: Health;

  readonly #options: Readonly<PasserelleOptions>;
  readonly #maskedKey: string;

  constructor(options: PasserelleOptions = {}) {
    const config = resolveConfig(options);
    const log = createLog(config.logger, config.logLevel, [config.apiKey]);
    const warn = createWarningEmitter(log, config.onWarning);

    const context: RequestContext = Object.freeze({
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      keyEnvironment: config.keyEnvironment,
      transport: selectTransport(config.fetch),
      timeoutMs: config.timeoutMs,
      maxRetries: config.maxRetries,
      autoIdempotency: config.autoIdempotency,
      validation: config.validation,
      // Hors navigateur uniquement : un navigateur interdit de définir User-Agent.
      userAgent: config.isBrowser ? undefined : buildUserAgent(config.appInfo),
      defaultHeaders: config.defaultHeaders,
      log,
      emitWarning: (message: string) => {
        warn({ message, source: 'api' });
      },
      emitSdkWarning: (message: string) => {
        warn({ message, source: 'sdk' });
      },
      onRequest: config.onRequest,
      onResponse: config.onResponse,
      sleep,
      random: Math.random,
      now: () => Date.now(),
    });

    this.keyEnvironment = config.keyEnvironment;
    this.baseUrl = config.baseUrl;
    this.#options = Object.freeze({ ...options, apiKey: config.apiKey });
    this.#maskedKey = maskApiKey(config.apiKey);
    this.payments = new Payments(context);
    this.subscriptions = new Subscriptions(context);
    this.transactions = new Transactions(context);
    this.settlements = new Settlements(context);
    this.merchants = new Merchants(context);
    this.health = new Health(context);

    if (config.isBrowser) warn({ message: BROWSER_WARNING, source: 'sdk' });
    Object.freeze(this);
  }

  /** Nouveau client avec des options modifiées ; le client courant reste inchangé. */
  withOptions(overrides: Partial<PasserelleOptions> = {}): Passerelle {
    return new Passerelle({ ...this.#options, ...overrides });
  }

  toJSON(): PasserelleSummary {
    return { keyEnvironment: this.keyEnvironment, apiKey: this.#maskedKey, baseUrl: this.baseUrl };
  }
}

// util.inspect(client) : jamais la clé en clair.
Object.defineProperty(Passerelle.prototype, Symbol.for('nodejs.util.inspect.custom'), {
  value: function inspectPasserelle(this: Passerelle): PasserelleSummary {
    return this.toJSON();
  },
});
