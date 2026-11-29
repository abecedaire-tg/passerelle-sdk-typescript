import { APIPromise } from './api-promise';
import type { APIResponse, ResponseMeta } from './api-promise';
import { PasserelleAPIError, PasserelleError, PasserelleValidationError } from './errors';
import type { ValidationIssue } from './errors';

export interface PaginationParams {
  /** Entier ≥ 1. Défaut côté API : 1. */
  page?: number | undefined;
  /** Entier de 1 à 100. Défaut côté API : 20. */
  limit?: number | undefined;
}

export interface PageRequest {
  readonly page: number | undefined;
  readonly limit: number | undefined;
}

/** Charge une page : la ressource y branche executeRequest avec ses filtres et ses options. */
export type PageLoader = (request: PageRequest) => Promise<APIResponse<unknown>>;

const MAX_LIMIT = 100;

// Doc (Référence, GET /transactions, /settlements, /subscriptions) : page ≥ 1, limit entre 1 et 100.
export function validatePagination(params: PaginationParams): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { page, limit } = params;
  if (page !== undefined && !(Number.isInteger(page) && page >= 1)) {
    issues.push({ field: 'page', message: 'entier supérieur ou égal à 1' });
  }
  if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1 && limit <= MAX_LIMIT)) {
    issues.push({ field: 'limit', message: `entier entre 1 et ${MAX_LIMIT}` });
  }
  return issues;
}

interface RawList {
  items: unknown[];
  total: number;
  page: number;
  limit: number;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// Doc (Référence) : items, total, page et limit sont requis dans toute réponse de liste.
function isRawList(value: unknown): value is RawList {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    Array.isArray(record['items']) &&
    isFiniteNumber(record['total']) &&
    isFiniteNumber(record['page']) &&
    isFiniteNumber(record['limit'])
  );
}

function invalidList(path: string, meta: ResponseMeta, detail: string): PasserelleAPIError {
  return new PasserelleAPIError({
    status: meta.status,
    code: 'invalid_response',
    messages: [`Réponse de liste inattendue : ${detail}.`],
    method: 'GET',
    path,
    attempts: meta.attempts,
    headers: meta.headers,
  });
}

/** Une page de résultats. `data` est le tableau `items` de l'API, tel quel. */
export class Page<T> {
  readonly data: readonly T[];
  /** Nombre total d'éléments correspondant aux filtres, toutes pages confondues. */
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly meta: ResponseMeta;
  private readonly loadNext: () => Promise<Page<T>>;

  constructor(raw: RawList, meta: ResponseMeta, loadNext: () => Promise<Page<T>>) {
    this.data = raw.items as readonly T[];
    this.total = raw.total;
    this.page = raw.page;
    this.limit = raw.limit;
    this.meta = meta;
    this.loadNext = loadNext;
  }

  /** Une page vide arrête toujours la pagination, même si `total` annonce davantage. */
  hasNextPage(): boolean {
    return this.data.length > 0 && this.page * this.limit < this.total;
  }

  getNextPage(): Promise<Page<T>> {
    if (!this.hasNextPage()) {
      return Promise.reject(
        new PasserelleError('Aucune page suivante : vérifiez hasNextPage() avant getNextPage().'),
      );
    }
    return this.loadNext();
  }
}

/**
 * Résultat de `list()` : `await` donne la première page, `for await` parcourt tous les éléments.
 * Chaque page est chargée avec les mêmes filtres et options (retries, timeout, AbortSignal).
 *
 * @example
 * const page = await passerelle.transactions.list({ status: 'SUCCEEDED', limit: 100 });
 * for await (const tx of passerelle.transactions.list({ from: '2026-11-01' })) {
 *   // toutes les pages, chargées à la demande
 * }
 */
export class PagePromise<T> extends APIPromise<Page<T>> implements AsyncIterable<T> {
  async *[Symbol.asyncIterator](): AsyncGenerator<T, void, undefined> {
    let current: Page<T> = (await this.withResponse()).data;
    for (;;) {
      for (const item of current.data) yield item;
      if (!current.hasNextPage()) return;
      current = await current.getNextPage();
    }
  }
}

async function loadPage<T>(
  path: string,
  params: PaginationParams,
  load: PageLoader,
  page: number | undefined,
): Promise<APIResponse<Page<T>>> {
  const issues = validatePagination(params);
  if (issues.length > 0) throw new PasserelleValidationError(issues);

  const response = await load({ page, limit: params.limit });
  const raw = response.data;
  if (!isRawList(raw)) {
    throw invalidList(path, response.meta, 'items, total, page ou limit absent ou mal typé');
  }
  // Sans ce contrôle, une API qui renverrait toujours la même page ferait boucler l'itération.
  if (page !== undefined && raw.page !== page) {
    throw invalidList(path, response.meta, `page ${raw.page} reçue au lieu de ${page}`);
  }

  const next = (): Promise<Page<T>> =>
    loadPage<T>(path, params, load, raw.page + 1).then((r) => r.data);
  return { data: new Page<T>(raw, response.meta, next), meta: response.meta };
}

/** Construit la PagePromise d'une liste. `path` sert uniquement aux messages d'erreur. */
export function paginate<T>(
  path: string,
  params: PaginationParams,
  load: PageLoader,
): PagePromise<T> {
  return new PagePromise<T>(loadPage<T>(path, params, load, params.page));
}
