/**
 * Clés d'idempotence.
 * @see https://docs.passerelle.abecedaire.tg/guides/idempotence
 */

// Doc (Idempotence) : « 1 à 255 caractères visibles (lettres, chiffres, tirets, soulignés…), sans espace ».
const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7E]{1,255}$/;

export function isValidIdempotencyKey(key: unknown): key is string {
  return typeof key === 'string' && IDEMPOTENCY_KEY_PATTERN.test(key);
}

interface WebCryptoLike {
  getRandomValues?: (array: Uint8Array) => Uint8Array;
}

async function randomBytes16(): Promise<Uint8Array> {
  /* eslint-disable n/no-unsupported-features/node-builtins -- Web Crypto si présent (Node 19+, edge), protégé par typeof, sinon repli node:crypto */
  const webCrypto = (globalThis as { crypto?: WebCryptoLike }).crypto;
  if (typeof webCrypto?.getRandomValues === 'function') {
    // Appel en méthode : getRandomValues exige this === crypto.
    return webCrypto.getRandomValues(new Uint8Array(16));
  }
  /* eslint-enable n/no-unsupported-features/node-builtins */
  const nodeCrypto = await import('node:crypto');
  return nodeCrypto.randomBytes(16);
}

/** Formate 16 octets aléatoires en UUID v4 (RFC 4122 : version 4, variante 10xx). */
export function formatUuidV4(bytes: Uint8Array): string {
  const hex = Array.from(bytes.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
  const variant = ((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Clé générée par le SDK quand le marchand n'en fournit pas : `sdk_<uuid v4>`. */
export async function generateIdempotencyKey(): Promise<string> {
  return `sdk_${formatUuidV4(await randomBytes16())}`;
}
