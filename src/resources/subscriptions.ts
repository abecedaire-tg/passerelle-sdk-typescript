import { APIPromise } from '../core/api-promise';
import type { APIResponse } from '../core/api-promise';
import { PasserelleValidationError } from '../core/errors';
import type { ValidationIssue } from '../core/errors';
import { paginate } from '../core/pagination';
import type { PagePromise } from '../core/pagination';
import { executeRequest, pathParam, sequenceParam } from '../core/request';
import type { RequestContext, RequestOptions } from '../core/request';
import {
  checkAmount,
  checkIntegerRange,
  checkOptionalBoolean,
  checkOptionalEnum,
  checkOptionalPlainObject,
  checkOptionalString,
  checkPaymentRouting,
  isPlainObject,
  shouldValidate,
} from '../core/validation';
import type { Payment } from '../types/payment';
import type {
  Subscription,
  SubscriptionCancelParams,
  SubscriptionCreateParams,
  SubscriptionListParams,
  SubscriptionSettings,
  SubscriptionSettingsUpdateParams,
  SubscriptionSummary,
} from '../types/subscription';
import { assertSandboxKey, warnOnInsecureUrls, warnOnLivemodeMismatch } from './guards';
import type { SandboxOnlyOptions } from './guards';

// Doc (Référence, GET /subscriptions) : filtre status en MAJUSCULES.
const LIST_STATUSES: readonly string[] = ['PENDING', 'ACTIVE', 'COMPLETED', 'CANCELLED'];
const ENVIRONMENTS: readonly string[] = ['production', 'sandbox'];

export function validateSubscriptionCreate(params: unknown): ValidationIssue[] {
  if (!isPlainObject(params)) return [{ field: 'params', message: 'objet attendu' }];
  const issues: ValidationIssue[] = [];

  const installment = params['installment'];
  if (!isPlainObject(installment)) {
    issues.push({ field: 'installment', message: 'objet { amount, intervalDays, count } requis' });
  } else {
    // Chaque échéance crée un paiement (doc Souscriptions) : règles de amount de POST /payments.
    checkAmount(issues, 'installment.amount', installment['amount']);
    // Doc (Souscriptions, « Créer une souscription ») : intervalDays de 1 à 365, count de 1 à 120.
    checkIntegerRange(issues, 'installment.intervalDays', installment['intervalDays'], 1, 365);
    checkIntegerRange(issues, 'installment.count', installment['count'], 1, 120);
  }

  const reminders = params['reminders'];
  checkOptionalPlainObject(issues, 'reminders', reminders);
  if (isPlainObject(reminders)) {
    checkOptionalBoolean(issues, 'reminders.email', reminders['email']);
    checkOptionalBoolean(issues, 'reminders.sms', reminders['sms']);
    // Doc (Souscriptions) : customerEmail « obligatoire si vous demandez les rappels par email ».
    if (reminders['email'] === true && params['customerEmail'] === undefined) {
      issues.push({ field: 'customerEmail', message: 'requis avec reminders.email: true' });
    }
  }

  // Doc (Souscriptions) : client et routage suivent « les mêmes règles que pour un paiement ».
  checkPaymentRouting(issues, params);
  return issues;
}

function validateSettingsUpdate(params: unknown): ValidationIssue[] {
  if (!isPlainObject(params)) return [{ field: 'params', message: 'objet attendu' }];
  const issues: ValidationIssue[] = [];
  checkOptionalBoolean(issues, 'enabled', params['enabled']);
  // Doc (Souscriptions) : webhookUrl facultative, `null` pour la retirer.
  const webhookUrl = params['webhookUrl'];
  if (webhookUrl !== undefined && webhookUrl !== null && typeof webhookUrl !== 'string') {
    issues.push({ field: 'webhookUrl', message: 'chaîne ou null attendu' });
  }
  return issues;
}

function validateListFilters(params: Record<string, unknown>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  checkOptionalEnum(issues, 'status', params['status'], LIST_STATUSES);
  checkOptionalEnum(issues, 'environment', params['environment'], ENVIRONMENTS);
  checkOptionalBoolean(issues, 'overdue', params['overdue']);
  checkOptionalString(issues, 'q', params['q']);
  return issues;
}

function throwIfInvalid(issues: ValidationIssue[]): void {
  if (issues.length > 0) throw new PasserelleValidationError(issues);
}

/**
 * Souscriptions à paiement échelonné. Rien n'est prélevé automatiquement : à chaque échéance,
 * le client valide lui-même son paiement.
 * @see https://docs.passerelle.abecedaire.tg/guides/souscriptions
 */
export class Subscriptions {
  readonly #ctx: RequestContext;

  constructor(ctx: RequestContext) {
    this.#ctx = ctx;
  }

  /** Réglages du service (activé, adresse des événements). Clé de production uniquement. */
  retrieveSettings(options?: RequestOptions): APIPromise<SubscriptionSettings> {
    return new APIPromise(
      executeRequest<SubscriptionSettings>(
        this.#ctx,
        { method: 'GET', path: '/subscriptions/settings' },
        options,
      ),
    );
  }

  /**
   * Active les souscriptions et règle l'adresse des événements, distincte de celle des paiements.
   * Un champ absent garde sa valeur ; `webhookUrl: null` retire l'adresse.
   * Désactiver n'arrête que les nouvelles souscriptions. Jamais relancé automatiquement.
   */
  updateSettings(
    params: SubscriptionSettingsUpdateParams,
    options?: RequestOptions,
  ): APIPromise<SubscriptionSettings> {
    return new APIPromise(this.#updateSettings(params, options));
  }

  /**
   * Crée une souscription. La réponse contient le lien de la 1re échéance
   * (`installments[0].payment.redirectUrl`) ; l'échéancier démarre quand elle est payée.
   * `403` tant que les souscriptions ne sont pas activées (voir `updateSettings`).
   * Idempotence : mêmes règles que `payments.create`.
   */
  create(params: SubscriptionCreateParams, options?: RequestOptions): APIPromise<Subscription> {
    return new APIPromise(this.#create(params, options));
  }

  /** Détail d'une souscription, avec son échéancier et ses paiements. */
  retrieve(reference: string, options?: RequestOptions): APIPromise<Subscription> {
    return new APIPromise(this.#retrieve(reference, options));
  }

  /**
   * Liste paginée, sans le détail des échéances. Filtre `status` en MAJUSCULES.
   * Exige la clé de production : la clé sandbox répond 403.
   * @example
   * for await (const sub of passerelle.subscriptions.list({ overdue: true })) { … }
   */
  list(
    params: SubscriptionListParams = {},
    options?: RequestOptions,
  ): PagePromise<SubscriptionSummary> {
    return paginate<SubscriptionSummary>('/subscriptions', params, async ({ page, limit }) => {
      if (shouldValidate(this.#ctx, options)) {
        throwIfInvalid(validateListFilters(params as Record<string, unknown>));
      }
      return executeRequest<unknown>(
        this.#ctx,
        {
          method: 'GET',
          path: '/subscriptions',
          query: {
            status: params.status,
            environment: params.environment,
            overdue: params.overdue,
            q: params.q,
            page,
            limit,
          },
        },
        options,
      );
    });
  }

  /**
   * Lien de paiement d'une échéance : payer en avance, ou nouveau lien pour une échéance en retard.
   * Seule la prochaine échéance non payée est payable (`409` sinon). Si un lien récent est
   * encore en attente, l'API le renvoie : le SDK n'ajoute aucune déduplication.
   * Jamais relancé automatiquement.
   */
  requestInstallmentPayment(
    reference: string,
    sequence: number,
    options?: RequestOptions,
  ): APIPromise<Payment> {
    return new APIPromise(this.#requestInstallmentPayment(reference, sequence, options));
  }

  /**
   * Annule une souscription : les échéances non payées ne seront plus demandées, celles déjà
   * payées ne sont pas remboursées. Avec la clé API, aucun code n'est demandé.
   * Jamais relancé automatiquement : en cas de résultat inconnu, relisez avec `retrieve`.
   */
  cancel(
    reference: string,
    params: SubscriptionCancelParams = {},
    options?: RequestOptions,
  ): APIPromise<Subscription> {
    return new APIPromise(this.#cancel(reference, params, options));
  }

  /**
   * Sandbox : rend la prochaine échéance payable tout de suite (webhook installment_due, rappel).
   * Exige une clé sandbox, sauf `allowProductionKey: true`. Refusé par l'API pour une
   * souscription de production.
   */
  sandboxAdvance(reference: string, options?: SandboxOnlyOptions): APIPromise<Subscription> {
    return new APIPromise(this.#sandboxAdvance(reference, options));
  }

  async #updateSettings(
    params: SubscriptionSettingsUpdateParams,
    options?: RequestOptions,
  ): Promise<APIResponse<SubscriptionSettings>> {
    if (shouldValidate(this.#ctx, options)) throwIfInvalid(validateSettingsUpdate(params));
    warnOnInsecureUrls(this.#ctx, params, ['webhookUrl']);
    return executeRequest<SubscriptionSettings>(
      this.#ctx,
      { method: 'PUT', path: '/subscriptions/settings', body: params },
      options,
    );
  }

  async #create(
    params: SubscriptionCreateParams,
    options?: RequestOptions,
  ): Promise<APIResponse<Subscription>> {
    if (shouldValidate(this.#ctx, options)) throwIfInvalid(validateSubscriptionCreate(params));
    warnOnInsecureUrls(this.#ctx, params, ['returnUrl', 'webhookUrl']);
    // Corps envoyé tel quel : aucune valeur ajoutée, retirée ou réordonnée par le SDK.
    const response = await executeRequest<Subscription>(
      this.#ctx,
      { method: 'POST', path: '/subscriptions', body: params, idempotent: true },
      options,
    );
    warnOnLivemodeMismatch(this.#ctx, response.data);
    return response;
  }

  async #retrieve(reference: string, options?: RequestOptions): Promise<APIResponse<Subscription>> {
    const path = `/subscriptions/${pathParam('reference', reference)}`;
    const response = await executeRequest<Subscription>(
      this.#ctx,
      { method: 'GET', path },
      options,
    );
    warnOnLivemodeMismatch(this.#ctx, response.data);
    return response;
  }

  async #requestInstallmentPayment(
    reference: string,
    sequence: number,
    options?: RequestOptions,
  ): Promise<APIResponse<Payment>> {
    const path = `/subscriptions/${pathParam('reference', reference)}/installments/${sequenceParam('sequence', sequence)}/payment`;
    const response = await executeRequest<Payment>(this.#ctx, { method: 'POST', path }, options);
    warnOnLivemodeMismatch(this.#ctx, response.data);
    return response;
  }

  async #cancel(
    reference: string,
    params: SubscriptionCancelParams,
    options?: RequestOptions,
  ): Promise<APIResponse<Subscription>> {
    const path = `/subscriptions/${pathParam('reference', reference)}/cancel`;
    if (shouldValidate(this.#ctx, options)) {
      const issues: ValidationIssue[] = [];
      if (!isPlainObject(params)) issues.push({ field: 'params', message: 'objet attendu' });
      else checkOptionalString(issues, 'code', params['code']);
      throwIfInvalid(issues);
    }
    // Doc (Souscriptions, « Annuler ») : corps `{}` avec la clé API.
    return executeRequest<Subscription>(this.#ctx, { method: 'POST', path, body: params }, options);
  }

  async #sandboxAdvance(
    reference: string,
    options?: SandboxOnlyOptions,
  ): Promise<APIResponse<Subscription>> {
    const path = `/subscriptions/${pathParam('reference', reference)}/sandbox/advance`;
    assertSandboxKey(this.#ctx, options, 'sandboxAdvance');
    return executeRequest<Subscription>(this.#ctx, { method: 'POST', path }, options);
  }
}
