import { describe, expect, it } from 'vitest';
import { backoffDelay, isRetryableStatus, sleep } from '../../../src/core/retry';
import { TransportFailure } from '../../../src/core/transport/types';
import { createTestSignal, rejectionOf } from '../helpers/signal';

describe('backoffDelay', () => {
  it('full jitter sous une enveloppe exponentielle plafonnée', () => {
    expect(backoffDelay(0, () => 0.5)).toBe(250);
    expect(backoffDelay(1, () => 0.5)).toBe(500);
    expect(backoffDelay(10, () => 0.999)).toBe(7992);
    expect(backoffDelay(3, () => 0)).toBe(0);
  });
});

describe('isRetryableStatus', () => {
  it.each([429, 500, 502, 503, 504])('%i : relançable', (status) => {
    expect(isRetryableStatus(status)).toBe(true);
  });

  it.each([400, 401, 403, 404, 409, 422, 501])('%i : jamais relancé', (status) => {
    expect(isRetryableStatus(status)).toBe(false);
  });
});

describe('sleep', () => {
  it('attend puis retire l écouteur', async () => {
    const test = createTestSignal();
    await sleep(1, test.signal);
    expect(test.listenerCount()).toBe(0);
  });

  it('fonctionne sans signal', async () => {
    await expect(sleep(1)).resolves.toBeUndefined();
  });

  it('signal déjà annulé : rejet immédiat', async () => {
    const test = createTestSignal();
    test.abort();
    const error = await rejectionOf(sleep(10_000, test.signal));
    expect(error).toBeInstanceOf(TransportFailure);
    expect((error as TransportFailure).requestOutcome).toBe('not_sent');
  });

  it('annulation pendant l attente', async () => {
    const test = createTestSignal();
    const pending = sleep(10_000, test.signal);
    test.abort();
    expect((await rejectionOf(pending)) as TransportFailure).toMatchObject({ kind: 'aborted' });
  });
});
