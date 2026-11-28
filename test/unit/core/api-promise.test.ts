import { describe, expect, it } from 'vitest';
import { APIPromise } from '../../../src/core/api-promise';
import type { APIResponse, ResponseMeta } from '../../../src/core/api-promise';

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

const ok = (): APIPromise<{ id: string }> =>
  new APIPromise(Promise.resolve<APIResponse<{ id: string }>>({ data: { id: 'pay_1' }, meta }));

describe('APIPromise', () => {
  it('await donne les données', async () => {
    expect(await ok()).toEqual({ id: 'pay_1' });
  });

  it('withResponse donne données et métadonnées', async () => {
    expect(await ok().withResponse()).toEqual({ data: { id: 'pay_1' }, meta });
  });

  it('then enchaîne', async () => {
    expect(await ok().then((p) => p.id.toUpperCase())).toBe('PAY_1');
  });

  it('catch et withResponse propagent le rejet', async () => {
    const failing = new APIPromise<unknown>(Promise.reject(new Error('boom')));
    expect(await failing.catch((e: unknown) => (e as Error).message)).toBe('boom');
    await expect(failing.withResponse()).rejects.toThrow('boom');
  });

  it('finally s exécute et conserve la valeur', async () => {
    let called = false;
    expect(
      await ok().finally(() => {
        called = true;
      }),
    ).toEqual({ id: 'pay_1' });
    expect(called).toBe(true);
  });

  it('se présente comme APIPromise', () => {
    expect(Object.prototype.toString.call(ok())).toBe('[object APIPromise]');
  });
});
