/**
 * Masquage des secrets et des données personnelles avant toute sortie
 * (logs, messages d'erreur, rawBody). Aucune fonction ne modifie son entrée.
 */

// Clé API dans un texte libre. Le groupe capturé dans une assertion avant (atomique en JS)
// interdit le retour arrière : une clé déjà masquée (`sk_sandbox_****abcd`) n'est jamais
// remasquée, ce qui rend redactString idempotent.
const API_KEY_PATTERN = /(?<![A-Za-z0-9_-])sk_(?=([A-Za-z0-9_-]+))\1(?!\*{4})/g;

// Jeton Bearer qui n'est pas une clé `sk_` (celles-ci sont traitées par API_KEY_PATTERN).
const BEARER_PATTERN = /\bBearer\s+(?!sk_)[^\s,;"']+/gi;

// Toute clé dont le nom normalisé contient l'un de ces fragments est masquée
// (x-api-key, refresh_token, proxy-authorization, set-cookie, webhookSigningSecret…).
const SECRET_FRAGMENTS: readonly string[] = [
  'authorization',
  'apikey',
  'secret',
  'password',
  'token',
  'cookie',
  'signature',
];
const PHONE_KEYS: ReadonlySet<string> = new Set(['phone', 'customerphone']);
const EMAIL_KEYS: ReadonlySet<string> = new Set(['email', 'customeremail']);

const MAX_DEPTH = 10;
const DEFAULT_EXCERPT = 500;

export const REDACTED = '[REDACTED]';

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSecretKey(normalized: string): boolean {
  return SECRET_FRAGMENTS.some((fragment) => normalized.includes(fragment));
}

/**
 * Masque une clé API : préfixe conservé, 4 derniers caractères au plus.
 * `sk_sandbox_abc…wxyz` devient `sk_sandbox_****wxyz`.
 */
export function maskApiKey(key: string): string {
  if (!key.startsWith('sk_')) return '****';
  const prefix = key.startsWith('sk_sandbox_')
    ? 'sk_sandbox_'
    : key.startsWith('sk_test_')
      ? 'sk_test_'
      : 'sk_';
  const rest = key.slice(prefix.length);
  // Les 4 derniers caractères ne sont montrés que si la partie secrète est longue.
  return rest.length >= 16 ? `${prefix}****${rest.slice(-4)}` : `${prefix}****`;
}

/** `+22890123456` devient `+228****3456`. */
export function maskPhone(phone: string): string {
  const value = phone.trim();
  return value.length < 9 ? '****' : `${value.slice(0, 4)}****${value.slice(-4)}`;
}

/** `jane.doe@example.com` devient `j***@example.com`. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at < 1 ? '***' : `${email.charAt(0)}***${email.slice(at)}`;
}

/** Masque toute clé API, tout jeton Bearer et chaque secret exact fourni (≥ 8 caractères). */
export function redactString(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 8) out = out.split(secret).join(maskApiKey(secret));
  }
  return out
    .replace(BEARER_PATTERN, 'Bearer ****')
    .replace(API_KEY_PATTERN, (match) => maskApiKey(match));
}

export function truncate(text: string, max: number = DEFAULT_EXCERPT): string {
  return text.length <= max
    ? text
    : `${text.slice(0, max)}… [${text.length - max} caractères tronqués]`;
}

/** Copie profonde masquée d'une valeur JSON (clés sensibles, téléphones, emails, clés API). */
export function redactValue(value: unknown, secrets: readonly string[] = []): unknown {
  return redactInner(value, 0, new WeakSet(), secrets);
}

function redactInner(
  value: unknown,
  depth: number,
  ancestors: WeakSet<object>,
  secrets: readonly string[],
): unknown {
  if (typeof value === 'string') return redactString(value, secrets);
  if (typeof value !== 'object' || value === null) return value;
  if (ancestors.has(value)) return '[Circular]';
  if (depth >= MAX_DEPTH) return '[Truncated]';

  if (Array.isArray(value)) {
    ancestors.add(value);
    const out = (value as unknown[]).map((item) =>
      redactInner(item, depth + 1, ancestors, secrets),
    );
    ancestors.delete(value);
    return out;
  }

  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return `[${Object.prototype.toString.call(value).slice(8, -1)}]`;
  }

  ancestors.add(value);
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    // defineProperty : une clé `__proto__` issue de JSON.parse ne doit pas changer le prototype.
    Object.defineProperty(out, key, {
      value: redactEntry(key, item, depth, ancestors, secrets),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  ancestors.delete(value);
  return out;
}

function redactEntry(
  key: string,
  item: unknown,
  depth: number,
  ancestors: WeakSet<object>,
  secrets: readonly string[],
): unknown {
  const normalized = normalizeKey(key);
  if (isSecretKey(normalized)) return REDACTED;
  if (typeof item === 'string' && PHONE_KEYS.has(normalized)) return maskPhone(item);
  if (typeof item === 'string' && EMAIL_KEYS.has(normalized)) return maskEmail(item);
  return redactInner(item, depth + 1, ancestors, secrets);
}

/** En-têtes HTTP masqués, noms en minuscules. `Authorization` garde la clé masquée. */
export function redactHeaders(headers: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    const normalized = normalizeKey(lower);
    out[lower] =
      normalized !== 'authorization' && isSecretKey(normalized) ? REDACTED : redactString(value);
  }
  return out;
}
