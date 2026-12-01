import { APIPromise } from '../core/api-promise';
import type { APIResponse } from '../core/api-promise';
import type { ValidationIssue } from '../core/errors';
import {
  PasserelleAbortError,
  PasserelleValidationError,
  PaymentWaitTimeoutError,
} from '../core/errors';
import { executeRequest, isValidTimeout, pathParam } from '../core/request';
import type { RequestContext, RequestOptions } from '../core/request';
import {
  checkAmount,
  checkMaxAmount,
  checkPaymentRouting,
  isPlainObject,
  shouldValidate,
} from '../core/validation';
import type {
  Payment,
  PaymentCreateParams,
  PaymentSimulateParams,
  PaymentSimulation,
} from '../types/payment';
import { warnOnInsecureUrls, warnOnLivemodeMismatch } from './guards';

const SIMULATION_OUTCOMES: readonly string[] = ['succeeded', 'failed', 'expired'];

/** Options de `payments.simulate`. */
export type SimulateOptions = RequestOptions;

/** Ce que `simulate` accepte : le code à 14 chiffres, ou le paiement qui le porte. */
export type SimulateTarget = string | Pick<Payment, 'code'>;

// Une vérification ponctuelle suffit, pas de polling agressif.
const MIN_POLL_INTERVAL_MS = 2_000;
const DEFAULT_WAIT_TIMEOUT_MS = 10 * 60_000;
const DEFAULT_INITIAL_INTERVAL_MS = 3_000;
const DEFAULT_MAX_INTERVAL_MS = 30_000;
const BACKOFF_FACTOR = 1.5;

/** Options de `payments.waitForFinal`. */
export interface WaitForFinalOptions extends Omit<
  RequestOptions,
  'timeoutMs' | 'idempotencyKey' | 'retry' | 'validation'
> {
  /** Durée totale d'attente. Défaut : 10 minutes. */
  timeoutMs?: number | undefined;
  /** Délai avant la deuxième lecture, au moins 2000. Défaut : 3000. */
  initialIntervalMs?: number | undefined;
  /** Plafond de l'intervalle, au moins `initialIntervalMs`. Défaut : 30 000 (ou l'intervalle initial s'il est plus grand). */
  maxIntervalMs?: number | undefined;
  /** Délai de chaque requête de lecture. Défaut : celui du client. */
  requestTimeoutMs?: number | undefined;
}

function isMilliseconds(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min;
}

function validateWaitOptions(
  timeoutMs: unknown,
  initialMs: unknown,
  maxMs: unknown,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isValidTimeout(timeoutMs)) {
    issues.push({ field: 'timeoutMs', message: 'nombre de millisecondes strictement positif' });
  }
  if (!isMilliseconds(initialMs, MIN_POLL_INTERVAL_MS)) {
    issues.push({
      field: 'initialIntervalMs',
      message: `au moins ${MIN_POLL_INTERVAL_MS} ms : le polling agressif est inutile, préférez les webhooks`,
    });
  }
  if (!isMilliseconds(maxMs, MIN_POLL_INTERVAL_MS) || maxMs < (initialMs as number)) {
    issues.push({
      field: 'maxIntervalMs',
      message: `au moins ${MIN_POLL_INTERVAL_MS} ms et au moins initialIntervalMs`,
    });
  }
  return issues;
}

export function validatePaymentCreate(params: unknown): ValidationIssue[] {
  if (!isPlainObject(params)) return [{ field: 'params', message: 'objet attendu' }];
  const issues: ValidationIssue[] = [];
  checkAmount(issues, 'amount', params['amount']);
  checkMaxAmount(issues, 'amount', params['amount']);
  checkPaymentRouting(issues, params);
  return issues;
}

// L'API identifie un paiement sandbox par son code, pas par sa référence pay_... (404).
function simulationCode(target: unknown): string {
  const code =
    typeof target === 'string' ? target : isPlainObject(target) ? target['code'] : undefined;
  if (typeof code !== 'string' || code.trim() === '') {
    throw new PasserelleValidationError([
      {
        field: 'target',
        message: 'code à 14 chiffres (payment.code) ou paiement portant un code requis',
      },
    ]);
  }
  if (code.startsWith('pay_')) {
    throw new PasserelleValidationError([
      {
        field: 'target',
        message:
          "simulate attend le code à 14 chiffres (payment.code), pas la référence pay_... : l'API répond 404 pour une référence. Passez le paiement lui-même ou son code",
      },
    ]);
  }
  return code;
}

/**
 * Paiements.
 * @see https://docs.passerelle.abecedaire.tg/guides/payments
 */
export class Payments {
  readonly #ctx: RequestContext;

  constructor(ctx: RequestContext) {
    this.#ctx = ctx;
  }

  /**
   * Crée un paiement. Passerelle choisit le partenaire et bascule en cas d'échec.
   *
   * Idempotence : sans `idempotencyKey`, le SDK en génère une et la réutilise à chaque retry.
   * Recommandé : fournir votre propre clé par tentative (`order-<id>-attempt-<n>`),
   * persistée avant l'appel.
   *
   * Le retour du client sur `returnUrl` n'est jamais une preuve de paiement.
   *
   * @example
   * const payment = await passerelle.payments.create(
   *   { amount: 1000, customerName: 'Jane Doe', customerPhone: '+22890123456' },
   *   { idempotencyKey: 'order-42-attempt-1' },
   * );
   */
  create(params: PaymentCreateParams, options?: RequestOptions): APIPromise<Payment> {
    return new APIPromise(this.#create(params, options));
  }

  /**
   * Statut d'un paiement. Si le paiement est `pending`, l'API re-vérifie activement auprès
   * du partenaire : une vérification ponctuelle suffit, préférez les webhooks au polling.
   *
   * Un paiement sandbox `pending` ne se résout jamais seul (voir `simulate`).
   */
  retrieve(reference: string, options?: RequestOptions): APIPromise<Payment> {
    return new APIPromise(this.#retrieve(reference, options));
  }

  /**
   * Résout un paiement sandbox encore `pending` (CI, tests automatisés).
   *
   * L'API attend le `code` à 14 chiffres, pas la `reference` (`pay_...`) : passez le paiement
   * lui-même ou son `code`. La route n'exige pas d'authentification : la clé API n'est pas
   * envoyée. Limite : 20 appels par minute. Une transaction déjà résolue répond 400.
   *
   * La réponse n'est PAS un objet Paiement (`amount` est une chaîne, `reference` vaut le code) :
   * relisez le paiement avec `retrieve` pour son état complet. Jamais relancé automatiquement.
   *
   * @example
   * const result = await passerelle.payments.simulate(payment, { outcome: 'succeeded' });
   * @see https://docs.passerelle.abecedaire.tg/quickstart/mode-sandbox
   */
  simulate(
    target: SimulateTarget,
    params: PaymentSimulateParams,
    options?: SimulateOptions,
  ): APIPromise<PaymentSimulation> {
    return new APIPromise(this.#simulate(target, params, options));
  }

  /**
   * Attend qu'un paiement devienne final (`isFinal: true`) en le relisant avec un intervalle
   * progressif (3 s puis x1,5, plafonné à 30 s, minimum imposé 2 s). Renvoie le paiement final,
   * qu'il soit `succeeded`, `failed` ou `expired` : lisez `status`, ne présumez pas du succès.
   *
   * Préférez les webhooks : cette méthode sert aux scripts et aux cas sans webhook.
   * Au délai, lève `PaymentWaitTimeoutError` (le paiement reste `pending`, ce n'est pas un échec)
   * avec le dernier état lu. Un paiement sandbox `pending` ne se résout jamais seul : résolvez-le
   * avec `simulate` pendant l'attente, sinon vous atteindrez le délai.
   *
   * @example
   * const final = await passerelle.payments.waitForFinal(payment.reference, { timeoutMs: 120_000 });
   * if (final.status === 'succeeded') { ... }
   */
  waitForFinal(reference: string, options: WaitForFinalOptions = {}): APIPromise<Payment> {
    return new APIPromise(this.#waitForFinal(reference, options));
  }

  async #create(
    params: PaymentCreateParams,
    options?: RequestOptions,
  ): Promise<APIResponse<Payment>> {
    if (shouldValidate(this.#ctx, options)) {
      const issues = validatePaymentCreate(params);
      if (issues.length > 0) throw new PasserelleValidationError(issues);
    }
    warnOnInsecureUrls(this.#ctx, params, ['returnUrl', 'webhookUrl']);
    // Corps envoyé tel quel : aucune valeur ajoutée, retirée ou réordonnée par le SDK.
    const response = await executeRequest<Payment>(
      this.#ctx,
      { method: 'POST', path: '/payments', body: params, idempotent: true },
      options,
    );
    warnOnLivemodeMismatch(this.#ctx, response.data);
    return response;
  }

  async #retrieve(reference: string, options?: RequestOptions): Promise<APIResponse<Payment>> {
    const path = `/payments/${pathParam('reference', reference)}`;
    const response = await executeRequest<Payment>(this.#ctx, { method: 'GET', path }, options);
    warnOnLivemodeMismatch(this.#ctx, response.data);
    return response;
  }

  async #waitForFinal(
    reference: string,
    options: WaitForFinalOptions,
  ): Promise<APIResponse<Payment>> {
    const path = `/payments/${pathParam('reference', reference)}`;
    const timeoutMs = options.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS;
    const initialMs = options.initialIntervalMs ?? DEFAULT_INITIAL_INTERVAL_MS;
    const maxMs = options.maxIntervalMs ?? Math.max(DEFAULT_MAX_INTERVAL_MS, initialMs);
    const issues = validateWaitOptions(timeoutMs, initialMs, maxMs);
    if (issues.length > 0) throw new PasserelleValidationError(issues);

    const pollOptions: RequestOptions = {
      timeoutMs: options.requestTimeoutMs,
      maxRetries: options.maxRetries,
      signal: options.signal,
      headers: options.headers,
    };
    const deadline = this.#ctx.now() + timeoutMs;
    let interval = initialMs;
    let polls = 0;
    let warned = false;

    for (;;) {
      const response = await this.#retrieve(reference, pollOptions);
      polls += 1;
      const payment = response.data;
      if (payment.isFinal) return response;

      if (!warned && !payment.livemode) {
        warned = true;
        this.#ctx.emitSdkWarning(
          `Le paiement simulé ${payment.reference} reste pending tant que vous ne le résolvez pas : appelez payments.simulate() pendant l'attente.`,
        );
      }

      const remaining = deadline - this.#ctx.now();
      if (remaining <= 0) {
        throw new PaymentWaitTimeoutError({ reference, timeoutMs, polls, lastPayment: payment });
      }
      await this.#pause(Math.min(interval, remaining), options.signal, path, polls);
      interval = Math.min(maxMs, Math.round(interval * BACKOFF_FACTOR));
    }
  }

  async #pause(
    ms: number,
    signal: WaitForFinalOptions['signal'],
    path: string,
    polls: number,
  ): Promise<void> {
    try {
      await this.#ctx.sleep(ms, signal);
    } catch (error) {
      throw new PasserelleAbortError({
        method: 'GET',
        path,
        attempts: polls,
        requestOutcome: 'not_sent',
        cause: error,
      });
    }
  }

  async #simulate(
    target: SimulateTarget,
    params: PaymentSimulateParams,
    options?: SimulateOptions,
  ): Promise<APIResponse<PaymentSimulation>> {
    const code = simulationCode(target);
    const path = `/payments/${pathParam('code', code)}/simulate`;
    const outcome = isPlainObject(params) ? params.outcome : undefined;
    // L'API refuse tout autre outcome (400).
    if (shouldValidate(this.#ctx, options) && !SIMULATION_OUTCOMES.includes(outcome as string)) {
      throw new PasserelleValidationError([
        { field: 'outcome', message: `valeur attendue : ${SIMULATION_OUTCOMES.join(', ')}` },
      ]);
    }
    // Route publique : aucune authentification envoyée.
    return executeRequest<PaymentSimulation>(
      this.#ctx,
      { method: 'POST', path, body: { outcome }, authenticated: false },
      options,
    );
  }
}
