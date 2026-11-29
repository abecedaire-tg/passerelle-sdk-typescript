import { APIPromise } from '../core/api-promise';
import type { PagePromise } from '../core/pagination';
import { executeRequest, pathParam } from '../core/request';
import type { RequestContext, RequestOptions } from '../core/request';
import type { ValidationIssue } from '../core/errors';
import { checkOptionalDate, checkOptionalEnum } from '../core/validation';
import type { Settlement, SettlementDetail, SettlementListParams } from '../types/settlement';
import { listWithFilters } from './list';

// Doc (Règlements) : PENDING → PROCESSING → PAID ou FAILED.
const SETTLEMENT_STATUSES: readonly string[] = ['PENDING', 'PROCESSING', 'PAID', 'FAILED'];

function validateSettlementFilters(filters: Record<string, unknown>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  checkOptionalEnum(issues, 'status', filters['status'], SETTLEMENT_STATUSES);
  checkOptionalDate(issues, 'from', filters['from']);
  checkOptionalDate(issues, 'to', filters['to']);
  return issues;
}

/**
 * Règlements, en lecture seule : l'API ne permet ni de déclencher ni de confirmer un règlement.
 * Clé de production uniquement.
 * @see https://docs.passerelle.abecedaire.tg/guides/settlements
 */
export class Settlements {
  readonly #ctx: RequestContext;

  constructor(ctx: RequestContext) {
    this.#ctx = ctx;
  }

  /** Liste paginée. `totalAmount` est une décimale exacte en chaîne. */
  list(params: SettlementListParams = {}, options?: RequestOptions): PagePromise<Settlement> {
    return listWithFilters<Settlement>(
      this.#ctx,
      '/settlements',
      params,
      validateSettlementFilters,
      options,
    );
  }

  /** Détail, avec le nombre de transactions couvertes. `404` s'il n'appartient pas au compte. */
  retrieve(id: string, options?: RequestOptions): APIPromise<SettlementDetail> {
    return new APIPromise(
      Promise.resolve().then(() =>
        executeRequest<SettlementDetail>(
          this.#ctx,
          { method: 'GET', path: `/settlements/${pathParam('id', id)}` },
          options,
        ),
      ),
    );
  }
}
