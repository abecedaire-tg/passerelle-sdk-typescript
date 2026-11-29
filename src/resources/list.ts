import { PasserelleValidationError } from '../core/errors';
import type { ValidationIssue } from '../core/errors';
import { paginate } from '../core/pagination';
import type { PagePromise } from '../core/pagination';
import { executeRequest } from '../core/request';
import type { QueryValue, RequestContext, RequestOptions } from '../core/request';
import { shouldValidate } from '../core/validation';

/**
 * Liste paginée dont les filtres partent en query string, tels quels.
 * La validation des filtres s'exécute avant le premier appel (rejet de la PagePromise).
 */
export function listWithFilters<T>(
  ctx: RequestContext,
  path: string,
  params: object,
  validateFilters: (filters: Record<string, unknown>) => ValidationIssue[],
  options: RequestOptions | undefined,
): PagePromise<T> {
  const filters = params as Readonly<Record<string, QueryValue>>;
  return paginate<T>(path, params, async ({ page, limit }) => {
    if (shouldValidate(ctx, options)) {
      const issues = validateFilters(params as Record<string, unknown>);
      if (issues.length > 0) throw new PasserelleValidationError(issues);
    }
    return executeRequest<unknown>(
      ctx,
      { method: 'GET', path, query: { ...filters, page, limit } },
      options,
    );
  });
}
