import { APIPromise } from '../core/api-promise';
import type { APIResponse } from '../core/api-promise';
import { PasserelleValidationError } from '../core/errors';
import type { ValidationIssue } from '../core/errors';
import type { PagePromise } from '../core/pagination';
import { executeRequest, pathParam } from '../core/request';
import type { QueryValue, RequestContext, RequestOptions } from '../core/request';
import {
  COUNTRIES,
  ENVIRONMENTS,
  GATEWAY_CODES,
  PAYMENT_METHODS,
  checkOptionalDate,
  checkOptionalEnum,
  checkOptionalString,
  shouldValidate,
} from '../core/validation';
import type {
  TransactionDetail,
  TransactionListParams,
  TransactionStats,
  TransactionStatsParams,
  TransactionSummary,
} from '../types/transaction';
import { listWithFilters } from './list';

// Doc (Référence, GET /transactions) : filtre status en MAJUSCULES.
const TRANSACTION_STATUSES: readonly string[] = ['PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED'];

function validatePeriod(filters: Record<string, unknown>, issues: ValidationIssue[]): void {
  checkOptionalEnum(issues, 'environment', filters['environment'], ENVIRONMENTS);
  checkOptionalDate(issues, 'from', filters['from']);
  checkOptionalDate(issues, 'to', filters['to']);
}

function validateTransactionFilters(filters: Record<string, unknown>): ValidationIssue[] {
  // Doc (Référence, GET /transactions) : valeurs possibles de chaque filtre.
  const issues: ValidationIssue[] = [];
  checkOptionalEnum(issues, 'status', filters['status'], TRANSACTION_STATUSES);
  checkOptionalEnum(issues, 'gatewayCode', filters['gatewayCode'], GATEWAY_CODES);
  checkOptionalEnum(issues, 'country', filters['country'], COUNTRIES);
  checkOptionalEnum(issues, 'paymentMethod', filters['paymentMethod'], PAYMENT_METHODS);
  checkOptionalString(issues, 'q', filters['q']);
  validatePeriod(filters, issues);
  return issues;
}

/**
 * Historique des transactions. Clé de production uniquement.
 * Les montants sont des décimales exactes en chaîne : ne jamais les convertir en number.
 */
export class Transactions {
  readonly #ctx: RequestContext;

  constructor(ctx: RequestContext) {
    this.#ctx = ctx;
  }

  /**
   * Liste paginée et filtrable. Statuts en MAJUSCULES (≠ objet Paiement).
   * @example
   * for await (const tx of passerelle.transactions.list({ status: 'SUCCEEDED', from: '2026-11-01' })) { … }
   */
  list(
    params: TransactionListParams = {},
    options?: RequestOptions,
  ): PagePromise<TransactionSummary> {
    return listWithFilters<TransactionSummary>(
      this.#ctx,
      '/transactions',
      params,
      validateTransactionFilters,
      options,
    );
  }

  /**
   * Détail complet, payloads bruts de l'agrégateur compris (jamais de numéro de carte).
   * Le SDK ne journalise jamais ces payloads.
   */
  retrieve(reference: string, options?: RequestOptions): APIPromise<TransactionDetail> {
    return new APIPromise(this.#retrieve(reference, options));
  }

  /** Volume, net, taux de succès et répartitions sur une période. */
  stats(
    params: TransactionStatsParams = {},
    options?: RequestOptions,
  ): APIPromise<TransactionStats> {
    return new APIPromise(this.#stats(params, options));
  }

  async #retrieve(
    reference: string,
    options?: RequestOptions,
  ): Promise<APIResponse<TransactionDetail>> {
    const path = `/transactions/${pathParam('reference', reference)}`;
    return executeRequest<TransactionDetail>(this.#ctx, { method: 'GET', path }, options);
  }

  async #stats(
    params: TransactionStatsParams,
    options?: RequestOptions,
  ): Promise<APIResponse<TransactionStats>> {
    if (shouldValidate(this.#ctx, options)) {
      const issues: ValidationIssue[] = [];
      validatePeriod(params as Record<string, unknown>, issues);
      if (issues.length > 0) throw new PasserelleValidationError(issues);
    }
    return executeRequest<TransactionStats>(
      this.#ctx,
      {
        method: 'GET',
        path: '/transactions/stats',
        query: params as Readonly<Record<string, QueryValue>>,
      },
      options,
    );
  }
}
