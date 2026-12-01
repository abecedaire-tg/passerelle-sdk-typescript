/** Lecture des en-têtes de réponse (noms en minuscules). */

export interface RateLimitInfo {
  readonly limit: number | undefined;
  readonly remaining: number | undefined;
  /** Date ISO 8601 de réinitialisation, si l'en-tête est lisible. */
  readonly resetAt: string | undefined;
}

type Headers = Readonly<Record<string, string>>;

const MAX_WAIT_MS = 60_000;

function toNumber(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function clampWait(ms: number): number {
  return Math.min(MAX_WAIT_MS, Math.max(0, Math.round(ms)));
}

/**
 * Délai d'attente conseillé sur un 429, plafonné à 60 s. `Retry-After` (secondes, ou date HTTP
 * par norme) est prioritaire ; sinon `X-RateLimit-Reset`, qui est un nombre de secondes restantes.
 */
export function parseRetryAfter(headers: Headers, nowMs: number): number | undefined {
  const retryAfter = headers['retry-after'];
  if (retryAfter !== undefined) {
    const seconds = toNumber(retryAfter);
    const ms = seconds !== undefined ? seconds * 1000 : Date.parse(retryAfter) - nowMs;
    if (Number.isFinite(ms)) return clampWait(ms);
  }
  const reset = toNumber(headers['x-ratelimit-reset']);
  return reset === undefined ? undefined : clampWait(reset * 1000);
}

export function parseRateLimit(headers: Headers, nowMs: number): RateLimitInfo {
  const reset = toNumber(headers['x-ratelimit-reset']);
  let resetAt: string | undefined;
  if (reset !== undefined) {
    const date = new Date(nowMs + reset * 1000);
    resetAt = Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  return {
    limit: toNumber(headers['x-ratelimit-limit']),
    remaining: toNumber(headers['x-ratelimit-remaining']),
    resetAt,
  };
}

/**
 * En-tête `Passerelle-Warning` (champ `sandbox: true`, clé de production sur compte sandbox).
 * Le texte peut contenir des virgules : il n'est jamais découpé.
 */
export function parseWarnings(headers: Headers): readonly string[] {
  const value = headers['passerelle-warning']?.trim();
  return value === undefined || value === '' ? [] : [value];
}
