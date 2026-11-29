import { createHmac, timingSafeEqual } from 'node:crypto';
import { WebhookSignatureVerificationError } from './errors';
import type { WebhookEvent } from './events';

/** Corps brut du webhook, avant tout parsing. */
export type RawBody = string | Uint8Array;

export interface VerifyWebhookParams {
  /** Corps brut : string, Buffer ou Uint8Array. JAMAIS un objet parsé. */
  rawBody: RawBody;
  /** Valeur de l'en-tête X-Passerelle-Signature (`sha256=<hex>`). */
  signature: string | null | undefined;
  /** Secret de signature, ou plusieurs pendant une rotation. */
  secret: string | readonly string[];
}

type SignatureFailure = 'missing_signature' | 'malformed_signature' | 'signature_mismatch';

const PREFIX = 'sha256=';
// Doc (Webhooks) : `X-Passerelle-Signature: sha256=<signature>`, HMAC-SHA256 en hexadécimal.
const SIGNATURE_PATTERN = /^sha256=[0-9a-fA-F]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeSecrets(secret: unknown): string[] {
  const list = Array.isArray(secret) ? (secret as unknown[]) : [secret];
  return list.filter((s): s is string => typeof s === 'string' && s !== '');
}

// Doc (Webhooks) : HMAC-SHA256 du corps JSON brut, avant tout parsing.
function toBuffer(rawBody: unknown): Buffer {
  if (typeof rawBody === 'string') return Buffer.from(rawBody, 'utf8');
  if (rawBody instanceof Uint8Array) {
    return Buffer.from(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength);
  }
  throw new WebhookSignatureVerificationError('parsed_body');
}

function signatureFailure(
  header: unknown,
  secrets: readonly string[],
  body: Buffer,
): SignatureFailure | undefined {
  if (header === undefined || header === null || header === '') return 'missing_signature';
  if (typeof header !== 'string' || !SIGNATURE_PATTERN.test(header.trim())) {
    return 'malformed_signature';
  }
  const received = Buffer.from(header.trim().slice(PREFIX.length), 'hex');
  let matched = false;
  for (const secret of secrets) {
    const expected = createHmac('sha256', secret).update(body).digest();
    // Temps constant sur deux tampons de 32 octets ; aucun arrêt anticipé entre les secrets.
    matched = timingSafeEqual(expected, received) || matched;
  }
  return matched ? undefined : 'signature_mismatch';
}

function requireSecrets(secret: unknown): string[] {
  const secrets = normalizeSecrets(secret);
  if (secrets.length === 0) throw new WebhookSignatureVerificationError('missing_secret');
  return secrets;
}

function parseEvent(text: string): WebhookEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new WebhookSignatureVerificationError('invalid_json', { cause: error });
  }
  if (!isRecord(parsed)) throw new WebhookSignatureVerificationError('invalid_json');
  // Aucune validation stricte : de nouveaux champs pourront s'ajouter sans préavis.
  return parsed as unknown as WebhookEvent;
}

/**
 * Vérifie la signature sans parser le corps.
 *
 * Renvoie `false` pour un en-tête absent, mal formé ou une signature fausse (entrées
 * contrôlées par l'expéditeur). Lève une `WebhookSignatureVerificationError` pour une erreur
 * d'intégration : secret vide, corps absent ou déjà parsé.
 */
export function verifyWebhookSignature(params: VerifyWebhookParams): boolean {
  const secrets = requireSecrets(params.secret);
  return signatureFailure(params.signature, secrets, toBuffer(params.rawBody)) === undefined;
}

/**
 * Vérifie la signature puis renvoie l'événement typé. Lève une
 * `WebhookSignatureVerificationError` (voir `reason`) dans tous les autres cas : répondez
 * alors `400` sans rien traiter.
 *
 * @example
 * app.post('/webhooks/passerelle', express.raw({ type: 'application/json' }), (req, res) => {
 *   const event = constructWebhookEvent({
 *     rawBody: req.body,
 *     signature: req.get('X-Passerelle-Signature'),
 *     secret: process.env.PASSERELLE_WEBHOOK_SECRET,
 *   });
 *   res.sendStatus(200);
 * });
 */
export function constructWebhookEvent(params: VerifyWebhookParams): WebhookEvent {
  const secrets = requireSecrets(params.secret);
  const body = toBuffer(params.rawBody);
  const failure = signatureFailure(params.signature, secrets, body);
  if (failure !== undefined) throw new WebhookSignatureVerificationError(failure);
  return parseEvent(body.toString('utf8'));
}

const UNVERIFIED_WARNING =
  'parseUnverifiedWebhook : webhook non signé accepté en production. Toute personne connaissant votre URL peut simuler un paiement : activez la signature dans le tableau de bord.';

/** true si NODE_ENV vaut production. `scope` n'est injecté que par les tests. */
export function isProductionRuntime(scope: unknown = globalThis): boolean {
  const runtime = scope as { process?: { env?: Record<string, string | undefined> } };
  return runtime.process?.env?.['NODE_ENV'] === 'production';
}

let unverifiedWarned = false;

function warnUnverifiedInProduction(): void {
  if (unverifiedWarned || !isProductionRuntime()) return;
  unverifiedWarned = true;
  try {
    process.emitWarning(UNVERIFIED_WARNING, 'PasserelleWarning');
  } catch {
    // Un avertissement ne doit jamais interrompre le traitement.
  }
}

/**
 * Lit un webhook SANS vérifier sa provenance. Déconseillé en production : n'importe qui
 * connaissant votre URL peut vous faire croire à un paiement. À réserver au développement
 * local, le temps d'activer la signature. Accepte le corps brut ou un objet déjà parsé.
 */
export function parseUnverifiedWebhook(body: RawBody | Record<string, unknown>): WebhookEvent {
  warnUnverifiedInProduction();
  if (typeof body === 'string' || body instanceof Uint8Array) {
    return parseEvent(toBuffer(body).toString('utf8'));
  }
  if (isRecord(body)) return body as unknown as WebhookEvent;
  throw new WebhookSignatureVerificationError('invalid_json');
}
