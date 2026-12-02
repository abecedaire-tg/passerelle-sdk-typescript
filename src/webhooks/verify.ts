import { createHmac, timingSafeEqual } from 'node:crypto';
import { WebhookSignatureVerificationError } from './errors';
import type { WebhookEvent } from './events';

/** Corps brut du webhook, avant tout parsing. */
export type RawBody = string | Uint8Array;

export interface VerifyWebhookParams {
  /** Corps brut : string, Buffer ou Uint8Array. JAMAIS un objet parsé. */
  rawBody: RawBody;
  /**
   * Valeur de l'en-tête X-Passerelle-Signature (`sha256=<hex>`) : HMAC-SHA256 du corps seul,
   * sans horodatage, donc sans protection contre le rejeu.
   */
  signature: string | null | undefined;
  /** Secret de signature, ou plusieurs pendant une rotation. */
  secret: string | readonly string[];
  /**
   * Valeur de l'en-tête X-Passerelle-Signature-V2 (`sha256=<hex>`) : HMAC-SHA256 du texte
   * `<timestamp>.<corps>`. Quand elle est fournie, elle est vérifiée À LA PLACE de `signature`.
   */
  signatureV2?: string | null | undefined;
  /** Valeur de l'en-tête X-Passerelle-Timestamp (secondes Unix). Requise avec `signatureV2`. */
  timestamp?: string | null | undefined;
  /**
   * Écart maximal accepté entre l'horodatage et l'horloge locale, en secondes (dans les deux
   * sens). Défaut : 300. 0 désactive ce contrôle (la signature reste vérifiée).
   */
  toleranceSeconds?: number | undefined;
  /**
   * Exige la signature v2 : sans elle, le webhook est refusé même si la signature v1 est valide.
   * Recommandé : l'API envoie les deux en-têtes. Sans lui, un attaquant qui retire l'en-tête v2
   * retombe sur la signature v1, qui ne protège pas du rejeu.
   */
  requireV2?: boolean | undefined;
  /** Horloge injectable en millisecondes : tests uniquement. */
  now?: number | undefined;
}

type SignatureFailure =
  | 'missing_signature'
  | 'malformed_signature'
  | 'signature_mismatch'
  | 'missing_timestamp'
  | 'malformed_timestamp'
  | 'timestamp_out_of_tolerance';

const PREFIX = 'sha256=';
const SIGNATURE_PATTERN = /^sha256=[0-9a-fA-F]{64}$/;
const TIMESTAMP_PATTERN = /^\d{1,12}$/;
const DEFAULT_TOLERANCE_SECONDS = 300;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function normalizeSecrets(secret: unknown): string[] {
  const list = Array.isArray(secret) ? (secret as unknown[]) : [secret];
  return list.filter((s): s is string => typeof s === 'string' && s !== '');
}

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
  signed: Buffer,
): SignatureFailure | undefined {
  if (isBlank(header)) return 'missing_signature';
  if (typeof header !== 'string' || !SIGNATURE_PATTERN.test(header.trim())) {
    return 'malformed_signature';
  }
  const received = Buffer.from(header.trim().slice(PREFIX.length), 'hex');
  let matched = false;
  for (const secret of secrets) {
    const expected = createHmac('sha256', secret).update(signed).digest();
    // Temps constant sur deux tampons de 32 octets ; aucun arrêt anticipé entre les secrets.
    matched = timingSafeEqual(expected, received) || matched;
  }
  return matched ? undefined : 'signature_mismatch';
}

function verificationFailure(
  params: VerifyWebhookParams,
  secrets: readonly string[],
  body: Buffer,
): SignatureFailure | undefined {
  if (isBlank(params.signatureV2)) {
    return params.requireV2 === true
      ? 'missing_signature'
      : signatureFailure(params.signature, secrets, body);
  }
  if (isBlank(params.timestamp)) return 'missing_timestamp';
  const timestamp = typeof params.timestamp === 'string' ? params.timestamp.trim() : '';
  if (!TIMESTAMP_PATTERN.test(timestamp)) return 'malformed_timestamp';
  const signed = Buffer.concat([Buffer.from(`${timestamp}.`, 'utf8'), body]);
  const failure = signatureFailure(params.signatureV2, secrets, signed);
  if (failure !== undefined) return failure;
  const tolerance = params.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  const now = params.now ?? Date.now();
  if (tolerance > 0 && Math.abs(now / 1000 - Number(timestamp)) > tolerance) {
    return 'timestamp_out_of_tolerance';
  }
  return undefined;
}

function requireSecrets(secret: unknown): string[] {
  const secrets = normalizeSecrets(secret);
  if (secrets.length === 0) throw new WebhookSignatureVerificationError('missing_secret');
  return secrets;
}

function requireTolerance(value: unknown): void {
  if (value !== undefined && !(typeof value === 'number' && Number.isFinite(value) && value >= 0)) {
    throw new WebhookSignatureVerificationError('invalid_tolerance');
  }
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
 * Renvoie `false` pour un en-tête absent, mal formé, une signature fausse ou un horodatage hors
 * tolérance (entrées contrôlées par l'expéditeur). Lève une `WebhookSignatureVerificationError`
 * pour une erreur d'intégration : secret vide, corps absent ou déjà parsé, tolérance invalide.
 */
export function verifyWebhookSignature(params: VerifyWebhookParams): boolean {
  const secrets = requireSecrets(params.secret);
  requireTolerance(params.toleranceSeconds);
  return verificationFailure(params, secrets, toBuffer(params.rawBody)) === undefined;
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
 *     signatureV2: req.get('X-Passerelle-Signature-V2'),
 *     timestamp: req.get('X-Passerelle-Timestamp'),
 *     requireV2: true,
 *     secret: process.env.PASSERELLE_WEBHOOK_SECRET,
 *   });
 *   res.sendStatus(200);
 * });
 */
export function constructWebhookEvent(params: VerifyWebhookParams): WebhookEvent {
  const secrets = requireSecrets(params.secret);
  requireTolerance(params.toleranceSeconds);
  const body = toBuffer(params.rawBody);
  const failure = verificationFailure(params, secrets, body);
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
