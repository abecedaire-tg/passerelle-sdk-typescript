import { describe, expect, it } from 'vitest';
import type { PasserelleValidationError } from '../../../src/core/errors';
import { AuthenticationError, InternalServerError } from '../../../src/core/errors';
import { Merchants } from '../../../src/resources/merchants';
import type { EnvironmentUpdateParams } from '../../../src/types/merchant';
import { rejectionOf } from '../helpers/signal';
import { PROD_KEY, createTestContext, fakeTransport } from '../helpers/transport';
import type { FakeStep } from '../helpers/transport';

const BASE = 'https://api.passerelle.abecedaire.tg';
const SECRET = 'whsec_ne_jamais_journaliser_123';

function setup(steps: FakeStep[]) {
  const transport = fakeTransport(steps);
  const test = createTestContext(transport, { apiKey: PROD_KEY, keyEnvironment: 'production' });
  return { transport, merchants: new Merchants(test.ctx), ...test };
}

describe('merchants', () => {
  it('retrieve : profil rendu tel quel, secret jamais journalisé', async () => {
    const profile = { id: 'm_1', webhookSigningSecret: SECRET, futurChamp: true };
    const { merchants, transport, logs } = setup([{ status: 200, body: profile }]);
    const merchant = await merchants.retrieve();
    expect(transport.requests[0]?.url).toBe(`${BASE}/merchants/me`);
    expect(merchant).toEqual(profile);
    expect(JSON.stringify(logs)).not.toContain(SECRET);
  });

  it('retrieveBalance : GET /merchants/me/balance', async () => {
    const balance = { currency: 'XOF', amount: 98000, sandboxAmount: 1500 };
    const { merchants, transport } = setup([{ status: 200, body: balance }]);
    expect(await merchants.retrieveBalance()).toEqual(balance);
    expect(transport.requests[0]?.url).toBe(`${BASE}/merchants/me/balance`);
  });
});

describe('merchants.environment', () => {
  it('requestOtp : POST sans corps, jamais relancé', async () => {
    const ok = setup([{ status: 200, body: { sent: true } }]);
    expect(await ok.merchants.environment.requestOtp()).toEqual({ sent: true });
    expect(ok.transport.requests[0]?.method).toBe('POST');
    expect(ok.transport.requests[0]?.url).toBe(`${BASE}/merchants/me/environment/otp/request`);
    expect(ok.transport.requests[0]?.body).toBeUndefined();

    const failing = setup([{ status: 503 }, { status: 200 }]);
    expect(await rejectionOf(failing.merchants.environment.requestOtp())).toBeInstanceOf(
      InternalServerError,
    );
    expect(failing.transport.requests).toHaveLength(1);
  });

  it('update : PATCH avec le corps tel quel', async () => {
    const { merchants, transport } = setup([{ status: 200, body: { isSandboxMode: false } }]);
    await merchants.environment.update({ isSandboxMode: false, code: '123456' });
    expect(transport.requests[0]?.method).toBe('PATCH');
    expect(transport.requests[0]?.url).toBe(`${BASE}/merchants/me/environment`);
    expect(transport.requests[0]?.body).toBe('{"isSandboxMode":false,"code":"123456"}');
  });

  it.each([
    [{ code: '123456' }, 'isSandboxMode'],
    [{ isSandboxMode: 'false', code: '123456' }, 'isSandboxMode'],
    [{ isSandboxMode: false }, 'code'],
    [{ isSandboxMode: false, code: 123456 }, 'code'],
    [null, 'params'],
  ])('update %j : refusé avant envoi', async (params, field) => {
    const { merchants, transport } = setup([]);
    const error = await rejectionOf(
      merchants.environment.update(params as unknown as EnvironmentUpdateParams),
    );
    expect((error as PasserelleValidationError).issues[0]?.field).toBe(field);
    expect(transport.requests).toHaveLength(0);
  });

  it('update : 401 (code invalide ou expiré), jamais relancé', async () => {
    const { merchants, transport } = setup([{ status: 401 }, { status: 200 }]);
    const error = await rejectionOf(
      merchants.environment.update({ isSandboxMode: false, code: '000000' }),
    );
    expect(error).toBeInstanceOf(AuthenticationError);
    expect(transport.requests).toHaveLength(1);
  });

  it('update avec validation: false : le serveur tranche', async () => {
    const { merchants, transport } = setup([{ status: 400 }]);
    await rejectionOf(
      merchants.environment.update({ isSandboxMode: false } as unknown as EnvironmentUpdateParams, {
        validation: false,
      }),
    );
    expect(transport.requests).toHaveLength(1);
  });
});
