import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebhookSignatureVerificationError } from '../../../src/webhooks/errors';
import {
  constructWebhookEvent,
  isProductionRuntime,
  parseUnverifiedWebhook,
  verifyWebhookSignature,
} from '../../../src/webhooks/verify';
import type { VerifyWebhookParams } from '../../../src/webhooks/verify';
import { loadFixture } from '../helpers/fixtures';

const SECRET = 'whsec_secret_courant_9f2c';
const OLD_SECRET = 'whsec_secret_ancien_17ab';
const PAYMENT = loadFixture('payment-succeeded-xof');
const BODY = JSON.stringify(PAYMENT);

function sign(body: string | Buffer, secret: string = SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

function failureOf(params: VerifyWebhookParams): WebhookSignatureVerificationError {
  try {
    constructWebhookEvent(params);
  } catch (error) {
    expect(error).toBeInstanceOf(WebhookSignatureVerificationError);
    return error as WebhookSignatureVerificationError;
  }
  throw new Error('WebhookSignatureVerificationError attendue.');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('signature valide', () => {
  it('corps texte : événement rendu tel quel', () => {
    const params = { rawBody: BODY, signature: sign(BODY), secret: SECRET };
    expect(verifyWebhookSignature(params)).toBe(true);
    expect(JSON.stringify(constructWebhookEvent(params))).toBe(BODY);
  });

  it('corps Buffer et Uint8Array décalé', () => {
    const buffer = Buffer.from(BODY, 'utf8');
    expect(verifyWebhookSignature({ rawBody: buffer, signature: sign(BODY), secret: SECRET })).toBe(
      true,
    );

    const shifted = new Uint8Array(Buffer.from(`xx${BODY}`, 'utf8')).subarray(2);
    expect(shifted.byteOffset).toBe(2);
    expect(
      constructWebhookEvent({ rawBody: shifted, signature: sign(BODY), secret: SECRET }),
    ).toEqual(PAYMENT);
  });

  it('caractères UTF-8 non ASCII : signature calculée sur les octets', () => {
    const body = JSON.stringify({
      ...(PAYMENT as object),
      customer: { name: 'Afi Kossiwa Éyram', phone: '+22890123456' },
    });
    expect(
      verifyWebhookSignature({
        rawBody: body,
        signature: sign(Buffer.from(body, 'utf8')),
        secret: SECRET,
      }),
    ).toBe(true);
  });

  it('hexadécimal majuscule et espaces autour de l en-tête', () => {
    const upper = `sha256=${sign(BODY).slice(7).toUpperCase()}`;
    expect(verifyWebhookSignature({ rawBody: BODY, signature: upper, secret: SECRET })).toBe(true);
    expect(
      verifyWebhookSignature({ rawBody: BODY, signature: `  ${sign(BODY)} `, secret: SECRET }),
    ).toBe(true);
  });
});

describe('rotation des secrets', () => {
  it('accepte une signature faite avec le nouveau ou l ancien secret', () => {
    const secrets = [OLD_SECRET, SECRET];
    expect(
      verifyWebhookSignature({ rawBody: BODY, signature: sign(BODY, SECRET), secret: secrets }),
    ).toBe(true);
    expect(
      verifyWebhookSignature({ rawBody: BODY, signature: sign(BODY, OLD_SECRET), secret: secrets }),
    ).toBe(true);
  });

  it('refuse une signature faite avec un autre secret', () => {
    const params = {
      rawBody: BODY,
      signature: sign(BODY, 'whsec_autre'),
      secret: [OLD_SECRET, SECRET],
    };
    expect(verifyWebhookSignature(params)).toBe(false);
    expect(failureOf(params).reason).toBe('signature_mismatch');
  });

  it('ignore les secrets vides de la liste', () => {
    expect(
      verifyWebhookSignature({ rawBody: BODY, signature: sign(BODY), secret: ['', SECRET] }),
    ).toBe(true);
  });
});

describe('signature refusée', () => {
  it('corps modifié après signature', () => {
    const tampered = BODY.replace('"amount":1000', '"amount":100000');
    const params = { rawBody: tampered, signature: sign(BODY), secret: SECRET };
    expect(verifyWebhookSignature(params)).toBe(false);
    expect(failureOf(params).reason).toBe('signature_mismatch');
  });

  it.each([undefined, null, ''])('en-tête absent (%j)', (signature) => {
    const params = { rawBody: BODY, signature, secret: SECRET };
    expect(verifyWebhookSignature(params)).toBe(false);
    expect(failureOf(params).reason).toBe('missing_signature');
  });

  it.each([
    'abc',
    'sha256=xyz',
    `sha1=${'a'.repeat(64)}`,
    `sha256=${'a'.repeat(63)}`,
    `sha256=${'a'.repeat(65)}`,
    'a'.repeat(64),
  ])('en-tête mal formé : %s', (signature) => {
    const params = { rawBody: BODY, signature, secret: SECRET };
    expect(verifyWebhookSignature(params)).toBe(false);
    expect(failureOf(params).reason).toBe('malformed_signature');
  });

  it('en-tête non textuel (tableau)', () => {
    const params = { rawBody: BODY, signature: [sign(BODY)] as unknown as string, secret: SECRET };
    expect(failureOf(params).reason).toBe('malformed_signature');
  });

  it('aucun message ne révèle la signature attendue ni le secret', () => {
    const expected = sign(BODY).slice(7);
    for (const signature of [sign('autre'), 'mal formé', undefined]) {
      const error = failureOf({ rawBody: BODY, signature, secret: SECRET });
      expect(error.message).not.toContain(expected);
      expect(error.message).not.toContain(SECRET);
    }
  });
});

describe('erreurs d intégration : levées par les deux fonctions', () => {
  it.each([[''], [[]], [['', '']]])('secret vide (%j)', (secret) => {
    const params = { rawBody: BODY, signature: sign(BODY), secret } as VerifyWebhookParams;
    expect(() => verifyWebhookSignature(params)).toThrow(WebhookSignatureVerificationError);
    expect(failureOf(params).reason).toBe('missing_secret');
  });

  it.each([
    ['objet déjà parsé (express.json)', PAYMENT],
    ['corps absent', undefined],
  ])('%s : oriente vers express.raw', (_name, rawBody) => {
    const params = {
      rawBody,
      signature: sign(BODY),
      secret: SECRET,
    } as unknown as VerifyWebhookParams;
    expect(() => verifyWebhookSignature(params)).toThrow(/express\.raw/);
    expect(failureOf(params).reason).toBe('parsed_body');
  });
});

describe('corps signé mais illisible', () => {
  it('JSON invalide : cause conservée', () => {
    const body = '{"reference":';
    const error = failureOf({ rawBody: body, signature: sign(body), secret: SECRET });
    expect(error.reason).toBe('invalid_json');
    expect(error.cause).toBeInstanceOf(SyntaxError);
  });

  it.each(['42', '"texte"', '[1,2]', 'null'])('JSON valide mais pas un objet : %s', (body) => {
    expect(failureOf({ rawBody: body, signature: sign(body), secret: SECRET }).reason).toBe(
      'invalid_json',
    );
  });
});

describe('parseUnverifiedWebhook', () => {
  it('corps texte, Buffer ou objet déjà parsé', () => {
    vi.stubEnv('NODE_ENV', 'test');
    expect(parseUnverifiedWebhook(BODY)).toEqual(PAYMENT);
    expect(parseUnverifiedWebhook(Buffer.from(BODY))).toEqual(PAYMENT);
    const parsed = PAYMENT as Record<string, unknown>;
    expect(parseUnverifiedWebhook(parsed)).toBe(parsed);
  });

  it('corps illisible ou absent', () => {
    vi.stubEnv('NODE_ENV', 'test');
    expect(() => parseUnverifiedWebhook('pas du json')).toThrow(WebhookSignatureVerificationError);
    expect(() => parseUnverifiedWebhook(undefined as unknown as string)).toThrow(
      WebhookSignatureVerificationError,
    );
  });

  it('en production : avertit une seule fois par processus', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.resetModules();
    const fresh = await import('../../../src/webhooks/verify');
    const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    fresh.parseUnverifiedWebhook('{}');
    fresh.parseUnverifiedWebhook('{}');
    expect(emitWarning).toHaveBeenCalledOnce();
    expect(emitWarning.mock.calls[0]?.[1]).toBe('PasserelleWarning');
  });

  it('un avertissement qui échoue ne bloque pas', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.resetModules();
    const fresh = await import('../../../src/webhooks/verify');
    vi.spyOn(process, 'emitWarning').mockImplementation(() => {
      throw new Error('panne');
    });
    expect(fresh.parseUnverifiedWebhook('{"a":1}')).toEqual({ a: 1 });
  });

  it('hors production : aucun avertissement', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.resetModules();
    const fresh = await import('../../../src/webhooks/verify');
    const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    fresh.parseUnverifiedWebhook('{}');
    expect(emitWarning).not.toHaveBeenCalled();
  });

  it('isProductionRuntime : runtime sans process ou sans env', () => {
    expect(isProductionRuntime({})).toBe(false);
    expect(isProductionRuntime({ process: {} })).toBe(false);
    expect(isProductionRuntime({ process: { env: { NODE_ENV: 'production' } } })).toBe(true);
  });
});

describe('signature v2 horodatée', () => {
  const TS = '1796164208';
  const AT = Number(TS) * 1000;
  const signV2 = (body: string, timestamp: string = TS, secret: string = SECRET): string =>
    `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
  const base: VerifyWebhookParams = {
    rawBody: BODY,
    signature: undefined,
    secret: SECRET,
    signatureV2: signV2(BODY),
    timestamp: TS,
    now: AT,
  };

  it('valide : acceptée, événement rendu tel quel', () => {
    expect(verifyWebhookSignature(base)).toBe(true);
    expect(JSON.stringify(constructWebhookEvent(base))).toBe(BODY);
  });

  it('la v2 est vérifiée à la place de la v1, même si la v1 est fausse', () => {
    expect(verifyWebhookSignature({ ...base, signature: sign('autre') })).toBe(true);
  });

  it('v2 signée avec un autre horodatage : refusée même si la v1 est valide', () => {
    const params = { ...base, signature: sign(BODY), signatureV2: signV2(BODY, '1796164209') };
    expect(verifyWebhookSignature(params)).toBe(false);
    expect(failureOf(params).reason).toBe('signature_mismatch');
  });

  it('tolérance par défaut de 300 s, dans les deux sens', () => {
    expect(verifyWebhookSignature({ ...base, now: AT + 299_000 })).toBe(true);
    expect(verifyWebhookSignature({ ...base, now: AT - 299_000 })).toBe(true);
    for (const now of [AT + 301_000, AT - 301_000]) {
      expect(verifyWebhookSignature({ ...base, now })).toBe(false);
      expect(failureOf({ ...base, now }).reason).toBe('timestamp_out_of_tolerance');
    }
  });

  it('tolérance personnalisée, et 0 désactive le contrôle de l âge', () => {
    expect(verifyWebhookSignature({ ...base, now: AT + 60_000, toleranceSeconds: 30 })).toBe(false);
    expect(verifyWebhookSignature({ ...base, now: AT + 1e10, toleranceSeconds: 0 })).toBe(true);
  });

  it.each([undefined, null, ''])('horodatage absent (%j)', (timestamp) => {
    const params = { ...base, timestamp };
    expect(verifyWebhookSignature(params)).toBe(false);
    expect(failureOf(params).reason).toBe('missing_timestamp');
  });

  it.each(['abc', '12.5', '-5', '1796164208000000'])('horodatage mal formé : %s', (timestamp) => {
    expect(failureOf({ ...base, timestamp }).reason).toBe('malformed_timestamp');
  });

  it('requireV2 refuse une signature v1 valide seule', () => {
    const v1Only: VerifyWebhookParams = { rawBody: BODY, signature: sign(BODY), secret: SECRET };
    expect(verifyWebhookSignature(v1Only)).toBe(true);
    const required = { ...v1Only, requireV2: true };
    expect(verifyWebhookSignature(required)).toBe(false);
    expect(failureOf(required).reason).toBe('missing_signature');
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, '300'])(
    'tolérance invalide (%j) : erreur d intégration',
    (bad) => {
      const params = { ...base, toleranceSeconds: bad as unknown as number };
      expect(() => verifyWebhookSignature(params)).toThrow(WebhookSignatureVerificationError);
      expect(() => constructWebhookEvent(params)).toThrow(WebhookSignatureVerificationError);
    },
  );

  it('horodatage non textuel (appel JavaScript) : mal formé', () => {
    const params = { ...base, timestamp: 1796164208 as unknown as string };
    expect(verifyWebhookSignature(params)).toBe(false);
    expect(failureOf(params).reason).toBe('malformed_timestamp');
  });

  it('sans now injecté : utilise l horloge réelle', () => {
    const fresh = String(Math.floor(Date.now() / 1000));
    const live = (timestamp: string): VerifyWebhookParams => ({
      rawBody: BODY,
      signature: undefined,
      secret: SECRET,
      signatureV2: signV2(BODY, timestamp),
      timestamp,
    });
    expect(verifyWebhookSignature(live(fresh))).toBe(true);
    expect(verifyWebhookSignature(live(TS))).toBe(false);
  });
});
