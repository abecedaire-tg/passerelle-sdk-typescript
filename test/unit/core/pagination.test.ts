import { describe, expect, it } from 'vitest';
import type { APIResponse, ResponseMeta } from '../../../src/core/api-promise';
import {
  PasserelleAPIError,
  PasserelleAbortError,
  PasserelleError,
  PasserelleValidationError,
} from '../../../src/core/errors';
import { Page, PagePromise, paginate, validatePagination } from '../../../src/core/pagination';
import type { PageLoader, PageRequest } from '../../../src/core/pagination';
import { rejectionOf } from '../helpers/signal';

interface Item {
  id: number;
}

const meta: ResponseMeta = {
  status: 200,
  requestId: undefined,
  idempotencyKey: undefined,
  idempotentReplayed: false,
  warnings: [],
  rateLimit: { limit: undefined, remaining: undefined, resetAt: undefined },
  attempts: 1,
  headers: {},
};

const reply = (data: unknown): Promise<APIResponse<unknown>> => Promise.resolve({ data, meta });

/** API simulée : `total` éléments numérotés, `limit` par page. */
function fakeLoader(total: number, limit: number): { load: PageLoader; requests: PageRequest[] } {
  const requests: PageRequest[] = [];
  const load: PageLoader = (request) => {
    requests.push(request);
    const page = request.page ?? 1;
    const start = (page - 1) * limit;
    const count = Math.max(0, Math.min(limit, total - start));
    const items = Array.from({ length: count }, (_, i): Item => ({ id: start + i + 1 }));
    return reply({ items, total, page, limit });
  };
  return { load, requests };
}

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iterable) out.push(item);
  return out;
}

describe('paginate', () => {
  it('await donne la première page', async () => {
    const { load, requests } = fakeLoader(5, 2);
    const page = await paginate<Item>('/transactions', { limit: 2 }, load);

    expect(page).toBeInstanceOf(Page);
    expect(page.data).toEqual([{ id: 1 }, { id: 2 }]);
    expect(page.total).toBe(5);
    expect(page.page).toBe(1);
    expect(page.limit).toBe(2);
    expect(page.meta).toBe(meta);
    expect(page.hasNextPage()).toBe(true);
    expect(requests).toEqual([{ page: undefined, limit: 2 }]);
  });

  it('renvoie une PagePromise utilisable avec withResponse', async () => {
    const { load } = fakeLoader(1, 20);
    const promise = paginate<Item>('/transactions', {}, load);
    expect(promise).toBeInstanceOf(PagePromise);
    const { data, meta: received } = await promise.withResponse();
    expect(data.data).toEqual([{ id: 1 }]);
    expect(received).toBe(meta);
  });

  it('getNextPage charge la page suivante avec les mêmes paramètres', async () => {
    const { load, requests } = fakeLoader(5, 2);
    const first = await paginate<Item>('/transactions', { limit: 2 }, load);
    const second = await first.getNextPage();
    const third = await second.getNextPage();

    expect(second.data).toEqual([{ id: 3 }, { id: 4 }]);
    expect(third.data).toEqual([{ id: 5 }]);
    expect(third.hasNextPage()).toBe(false);
    expect(requests).toEqual([
      { page: undefined, limit: 2 },
      { page: 2, limit: 2 },
      { page: 3, limit: 2 },
    ]);
  });

  it('getNextPage sur la dernière page : rejet explicite, aucun appel', async () => {
    const { load, requests } = fakeLoader(2, 2);
    const page = await paginate<Item>('/transactions', { limit: 2 }, load);
    const error = await rejectionOf(page.getNextPage());
    expect(error).toBeInstanceOf(PasserelleError);
    expect((error as Error).message).toContain('hasNextPage()');
    expect(requests).toHaveLength(1);
  });

  it('for await parcourt toutes les pages', async () => {
    const { load, requests } = fakeLoader(5, 2);
    const items = await collect(paginate<Item>('/transactions', { limit: 2 }, load));
    expect(items.map((i) => i.id)).toEqual([1, 2, 3, 4, 5]);
    expect(requests.map((r) => r.page)).toEqual([undefined, 2, 3]);
  });

  it('un break arrête le chargement', async () => {
    const { load, requests } = fakeLoader(10, 2);
    for await (const item of paginate<Item>('/transactions', { limit: 2 }, load)) {
      if (item.id === 1) break;
    }
    expect(requests).toHaveLength(1);
  });

  it('démarre à la page demandée', async () => {
    const { load, requests } = fakeLoader(5, 2);
    const items = await collect(paginate<Item>('/transactions', { page: 2, limit: 2 }, load));
    expect(items.map((i) => i.id)).toEqual([3, 4, 5]);
    expect(requests.map((r) => r.page)).toEqual([2, 3]);
  });

  it('liste vide', async () => {
    const { load } = fakeLoader(0, 20);
    const page = await paginate<Item>('/transactions', {}, load);
    expect(page.data).toEqual([]);
    expect(page.hasNextPage()).toBe(false);
    expect(await collect(paginate<Item>('/transactions', {}, load))).toEqual([]);
  });

  it('ne copie pas les éléments de l API', async () => {
    const items = [{ id: 1 }];
    const page = await paginate<Item>('/transactions', {}, () =>
      reply({ items, total: 1, page: 1, limit: 20 }),
    );
    expect(page.data).toBe(items);
  });

  it('page vide malgré un total supérieur : arrêt, pas de boucle', async () => {
    const page = await paginate<Item>('/transactions', {}, () =>
      reply({ items: [], total: 50, page: 1, limit: 20 }),
    );
    expect(page.hasNextPage()).toBe(false);
  });
});

describe('paginate : validation', () => {
  it.each([
    [{ page: 0 }, 'page'],
    [{ page: 1.5 }, 'page'],
    [{ limit: 0 }, 'limit'],
    [{ limit: 101 }, 'limit'],
    [{ limit: 2.5 }, 'limit'],
  ])('%j : PasserelleValidationError, aucun appel', async (params, field) => {
    const { load, requests } = fakeLoader(5, 2);
    const error = await rejectionOf(paginate<Item>('/transactions', params, load).withResponse());
    expect(error).toBeInstanceOf(PasserelleValidationError);
    expect((error as PasserelleValidationError).issues[0]?.field).toBe(field);
    expect(requests).toHaveLength(0);
  });

  it('accepte les bornes', () => {
    expect(validatePagination({ page: 1, limit: 1 })).toEqual([]);
    expect(validatePagination({ limit: 100 })).toEqual([]);
    expect(validatePagination({})).toEqual([]);
  });
});

describe('paginate : réponses inattendues', () => {
  it.each([
    ['corps absent', undefined],
    ['corps non objet', 'texte'],
    ['items absent', { total: 1, page: 1, limit: 20 }],
    ['items non tableau', { items: {}, total: 1, page: 1, limit: 20 }],
    ['total textuel', { items: [], total: '1', page: 1, limit: 20 }],
    ['limit absent', { items: [], total: 1, page: 1 }],
  ])('%s : invalid_response', async (_name, data) => {
    const error = await rejectionOf(
      paginate<Item>('/settlements', {}, () => reply(data)).withResponse(),
    );
    expect(error).toBeInstanceOf(PasserelleAPIError);
    expect((error as PasserelleAPIError).code).toBe('invalid_response');
    expect((error as PasserelleAPIError).path).toBe('/settlements');
  });

  it('API qui renvoie toujours la même page : erreur au lieu d une boucle infinie', async () => {
    const load: PageLoader = () => reply({ items: [{ id: 1 }], total: 10, page: 1, limit: 1 });
    const iterate = collect(paginate<Item>('/transactions', { limit: 1 }, load));
    const error = await rejectionOf(iterate);
    expect(error).toBeInstanceOf(PasserelleAPIError);
    expect((error as Error).message).toContain('page 1 reçue au lieu de 2');
  });
});

describe('paginate : annulation', () => {
  it('une annulation pendant le chargement d une page interrompt l itération', async () => {
    const seen: number[] = [];
    const load: PageLoader = (request) => {
      if (request.page === 2) {
        return Promise.reject(
          new PasserelleAbortError({
            method: 'GET',
            path: '/transactions',
            attempts: 1,
            requestOutcome: 'not_sent',
          }),
        );
      }
      return reply({ items: [{ id: 1 }, { id: 2 }], total: 4, page: 1, limit: 2 });
    };

    const error = await rejectionOf(
      (async () => {
        for await (const item of paginate<Item>('/transactions', { limit: 2 }, load)) {
          seen.push(item.id);
        }
      })(),
    );
    expect(error).toBeInstanceOf(PasserelleAbortError);
    expect(seen).toEqual([1, 2]);
  });
});
