import { APIPromise } from '../core/api-promise';
import type { APIResponse } from '../core/api-promise';
import { PasserelleValidationError } from '../core/errors';
import type { ValidationIssue } from '../core/errors';
import { executeRequest, pathParam } from '../core/request';
import type { RequestContext, RequestOptions } from '../core/request';
import {
  checkAmount,
  checkPaymentRouting,
  isPlainObject,
  shouldValidate,
} from '../core/validation';
import type { Payment, PaymentCreateParams, PaymentSimulateParams } from '../types/payment';
import { warnOnInsecureUrls, warnOnLivemodeMismatch } from './guards';

const SIMULATION_OUTCOMES: readonly string[] = ['succeeded', 'failed', 'expired'];

export interface SimulateOptions extends RequestOptions {
  /**
   * Autorise l'appel avec une clé de production, pour un compte encore en sandbox.
   * Par défaut, simulate exige une clé sandbox.
   */
  allowProductionKey?: boolean | undefined;
}

export function validatePaymentCreate(params: unknown): ValidationIssue[] {
  if (!isPlainObject(params)) return [{ field: 'params', message: 'objet attendu' }];
  const issues: ValidationIssue[] = [];
  checkAmount(issues, 'amount', params['amount']);
  checkPaymentRouting(issues, params);
  return issues;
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
   * Exige une clé sandbox, sauf `allowProductionKey: true`. Jamais relancé automatiquement.
   * @see https://docs.passerelle.abecedaire.tg/quickstart/mode-sandbox
   */
  simulate(
    reference: string,
    params: PaymentSimulateParams,
    options?: SimulateOptions,
  ): APIPromise<Payment> {
    return new APIPromise(this.#simulate(reference, params, options));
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

  async #simulate(
    reference: string,
    params: PaymentSimulateParams,
    options?: SimulateOptions,
  ): Promise<APIResponse<Payment>> {
    const path = `/payments/${pathParam('reference', reference)}/simulate`;
    if (this.#ctx.keyEnvironment === 'production' && options?.allowProductionKey !== true) {
      throw new PasserelleValidationError([
        {
          field: 'apiKey',
          message:
            'simulate exige une clé sandbox (sk_sandbox_…). Compte encore en sandbox avec la clé de production : passez { allowProductionKey: true }',
        },
      ]);
    }
    const outcome = isPlainObject(params) ? params.outcome : undefined;
    // Doc (Mode sandbox) : « outcome vaut succeeded, failed ou expired ».
    if (shouldValidate(this.#ctx, options) && !SIMULATION_OUTCOMES.includes(outcome as string)) {
      throw new PasserelleValidationError([
        { field: 'outcome', message: `valeur attendue : ${SIMULATION_OUTCOMES.join(', ')}` },
      ]);
    }
    // GAP-01 : l'exemple de la doc n'envoie pas d'authentification ; le SDK l'envoie toujours.
    const response = await executeRequest<Payment>(
      this.#ctx,
      { method: 'POST', path, body: { outcome } },
      options,
    );
    warnOnLivemodeMismatch(this.#ctx, response.data);
    return response;
  }
}
