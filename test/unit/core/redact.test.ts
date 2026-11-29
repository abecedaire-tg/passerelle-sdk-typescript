import { describe, expect, it } from 'vitest';
import {
  REDACTED,
  maskApiKey,
  maskEmail,
  maskPhone,
  redactHeaders,
  redactString,
  redactValue,
  truncate,
} from '../../../src/core/redact';

const LONG_SANDBOX = `sk_sandbox_${'a'.repeat(20)}WXYZ`;
const LONG_PROD = `sk_${'b'.repeat(40)}LAST`;

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    const children: unknown[] = Object.values(value);
    for (const child of children) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

describe('maskApiKey', () => {
  it('garde le préfixe et les 4 derniers caractères d une clé longue', () => {
    expect(maskApiKey(LONG_SANDBOX)).toBe('sk_sandbox_****WXYZ');
    expect(maskApiKey(LONG_PROD)).toBe('sk_****LAST');
    expect(maskApiKey(`sk_test_${'c'.repeat(20)}9876`)).toBe('sk_test_****9876');
  });

  it('ne montre aucun caractère d une clé courte', () => {
    expect(maskApiKey('sk_test_short')).toBe('sk_test_****');
  });

  it('masque entièrement une valeur qui n est pas une clé', () => {
    expect(maskApiKey('autre-chose')).toBe('****');
  });
});

describe('redactString', () => {
  it('masque une clé dans un texte libre', () => {
    expect(redactString(`clé ${LONG_PROD} refusée`)).toBe('clé sk_****LAST refusée');
  });

  it('masque une clé contenant un tiret', () => {
    expect(redactString('sk_abc-def')).toBe('sk_****');
  });

  it('ne touche pas un identifiant qui contient sk_ au milieu', () => {
    expect(redactString('task_name')).toBe('task_name');
  });

  it('masque un jeton Bearer quelconque et une clé Bearer', () => {
    expect(redactString('Authorization: Bearer abc.def')).toBe('Authorization: Bearer ****');
    expect(redactString(`Bearer ${LONG_SANDBOX}`)).toBe('Bearer sk_sandbox_****WXYZ');
  });

  it('masque une clé suivie de ** (markdown)', () => {
    expect(redactString(`**${LONG_PROD}**`)).toBe('**sk_****LAST**');
  });

  it('est idempotent', () => {
    const once = redactString(`${LONG_SANDBOX} et Bearer xyz et sk_test_short`);
    expect(redactString(once)).toBe(once);
  });

  it('laisse intact un texte sans secret', () => {
    expect(redactString('amount must be a positive number')).toBe(
      'amount must be a positive number',
    );
  });
});

describe('maskPhone / maskEmail', () => {
  it('masque un téléphone international', () => {
    expect(maskPhone(' +22890123456 ')).toBe('+228****3456');
  });

  it('masque entièrement un numéro court', () => {
    expect(maskPhone('901234')).toBe('****');
  });

  it('masque un email', () => {
    expect(maskEmail('jane.doe@example.com')).toBe('j***@example.com');
  });

  it('masque entièrement un email invalide', () => {
    expect(maskEmail('pas-un-email')).toBe('***');
    expect(maskEmail('@example.com')).toBe('***');
  });
});

describe('redactValue', () => {
  it('masque secrets, PII et clés sans muter l entrée', () => {
    const input = deepFreeze({
      reference: 'pay_1',
      customer: { name: 'Jane Doe', phone: '+22890123456', email: 'jane@example.com' },
      customerPhone: '+22890123456',
      webhookSigningSecret: 'whsec_x',
      Authorization: `Bearer ${LONG_PROD}`,
      'x-api-key': 'nope',
      password: 'p',
      note: `clé ${LONG_PROD}`,
      list: [{ customerEmail: 'a@b.co' }, 'Bearer abc'],
      count: 3,
      ok: true,
      nothing: null,
    });

    expect(redactValue(input)).toEqual({
      reference: 'pay_1',
      customer: { name: 'Jane Doe', phone: '+228****3456', email: 'j***@example.com' },
      customerPhone: '+228****3456',
      webhookSigningSecret: REDACTED,
      Authorization: REDACTED,
      'x-api-key': REDACTED,
      password: REDACTED,
      note: 'clé sk_****LAST',
      list: [{ customerEmail: 'a***@b.co' }, 'Bearer ****'],
      count: 3,
      ok: true,
      nothing: null,
    });
  });

  it('garde une valeur non textuelle sous une clé de téléphone', () => {
    expect(redactValue({ phone: 22890123456 })).toEqual({ phone: 22890123456 });
  });

  it('signale les références circulaires', () => {
    const a: Record<string, unknown> = { name: 'a' };
    a['self'] = a;
    const arr: unknown[] = [];
    arr.push(arr);
    expect(redactValue(a)).toEqual({ name: 'a', self: '[Circular]' });
    expect(redactValue(arr)).toEqual(['[Circular]']);
  });

  it('ne confond pas une référence partagée avec un cycle', () => {
    const shared = { v: 1 };
    expect(redactValue({ a: shared, b: shared })).toEqual({ a: { v: 1 }, b: { v: 1 } });
  });

  it('tronque au-delà de la profondeur maximale', () => {
    let deep: unknown = 'fond';
    for (let i = 0; i < 12; i += 1) deep = { d: deep };
    expect(JSON.stringify(redactValue(deep))).toContain('[Truncated]');
  });

  it('résume les objets non simples', () => {
    expect(redactValue({ at: new Date(0), m: new Map() })).toEqual({ at: '[Date]', m: '[Map]' });
  });

  it('accepte un objet sans prototype et neutralise __proto__', () => {
    const bare = Object.create(null) as Record<string, unknown>;
    bare['k'] = 'v';
    expect(redactValue(bare)).toEqual({ k: 'v' });

    const parsed = JSON.parse('{"__proto__":{"polluted":true}}') as unknown;
    const out = redactValue(parsed) as Record<string, unknown>;
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('masque les variantes de noms sensibles', () => {
    expect(
      redactValue({
        'x-api-key': 'a',
        refresh_token: 'b',
        'Proxy-Authorization': 'c',
        clientSecret: 'd',
        idempotencyKey: 'order-1-attempt-1',
        paymentStatusUrl: 'https://passerelle.abecedaire.tg/pay/1',
      }),
    ).toEqual({
      'x-api-key': REDACTED,
      refresh_token: REDACTED,
      'Proxy-Authorization': REDACTED,
      clientSecret: REDACTED,
      idempotencyKey: 'order-1-attempt-1',
      paymentStatusUrl: 'https://passerelle.abecedaire.tg/pay/1',
    });
  });

  it('masque la valeur exacte des secrets fournis, quel que soit leur alphabet', () => {
    const odd = 'sk_live+abc/def=ghijklmnop';
    expect(redactString(`clé ${odd} et court`, [odd, 'court'])).toBe('clé sk_****mnop et court');
    expect(redactValue({ note: `x ${odd}` }, [odd])).toEqual({ note: 'x sk_****mnop' });
    expect(JSON.stringify(redactValue({ note: odd }, [odd]))).not.toContain('def=ghij');
  });
});

describe('redactHeaders', () => {
  it('masque les en-têtes sensibles et met les noms en minuscules', () => {
    expect(
      redactHeaders({
        Authorization: `Bearer ${LONG_PROD}`,
        'X-Passerelle-Signature': 'sha256=abc',
        Cookie: 'a=b',
        'Set-Cookie': 'c=d',
        'Idempotency-Key': 'sdk_123',
        'X-Debug': `clé ${LONG_PROD}`,
      }),
    ).toEqual({
      authorization: 'Bearer sk_****LAST',
      'x-passerelle-signature': REDACTED,
      cookie: REDACTED,
      'set-cookie': REDACTED,
      'idempotency-key': 'sdk_123',
      'x-debug': 'clé sk_****LAST',
    });
  });

  it('masque entièrement proxy-authorization', () => {
    expect(redactHeaders({ 'Proxy-Authorization': 'Basic abc' })).toEqual({
      'proxy-authorization': REDACTED,
    });
  });
});

describe('truncate', () => {
  it('laisse un texte court intact', () => {
    expect(truncate('abc', 5)).toBe('abc');
  });

  it('tronque et indique le nombre de caractères retirés', () => {
    expect(truncate('abcdefgh', 3)).toBe('abc… [5 caractères tronqués]');
  });

  it('tronque à 500 caractères par défaut', () => {
    expect(truncate('x'.repeat(600))).toContain('[100 caractères tronqués]');
  });
});
