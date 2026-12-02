import { PasserelleError } from '../core/error-base';
import type { PasserelleErrorOptions } from '../core/error-base';

export type WebhookVerificationFailure =
  | 'missing_secret'
  | 'missing_signature'
  | 'malformed_signature'
  | 'missing_timestamp'
  | 'malformed_timestamp'
  | 'timestamp_out_of_tolerance'
  | 'invalid_tolerance'
  | 'parsed_body'
  | 'signature_mismatch'
  | 'invalid_json';

// Aucun message ne révèle la signature attendue ni le secret.
const MESSAGES: Readonly<Record<WebhookVerificationFailure, string>> = {
  missing_secret:
    'Secret de signature absent : passez le secret webhook (tableau de bord, ou GET /merchants/me champ webhookSigningSecret).',
  missing_signature: 'En-tête de signature absent : webhook rejeté.',
  malformed_signature:
    'En-tête de signature mal formé (format attendu : sha256=<hex>) : webhook rejeté.',
  missing_timestamp:
    'En-tête X-Passerelle-Timestamp absent alors que la signature v2 est présente : webhook rejeté.',
  malformed_timestamp:
    'En-tête X-Passerelle-Timestamp mal formé (secondes Unix attendues) : webhook rejeté.',
  timestamp_out_of_tolerance:
    'Horodatage du webhook hors tolérance : webhook rejeté (rejeu possible, ou horloge de votre serveur décalée).',
  invalid_tolerance:
    "toleranceSeconds doit être un nombre fini supérieur ou égal à 0 (0 désactive le contrôle de l'âge).",
  parsed_body:
    "Corps du webhook absent ou déjà parsé : la signature se calcule sur le corps brut. Avec Express, utilisez express.raw({ type: 'application/json' }) et non express.json().",
  signature_mismatch: 'Signature du webhook invalide : webhook rejeté.',
  invalid_json: "Corps du webhook illisible : JSON invalide ou autre chose qu'un objet.",
};

export class WebhookSignatureVerificationError extends PasserelleError {
  static override get errorName(): string {
    return 'WebhookSignatureVerificationError';
  }

  readonly reason: WebhookVerificationFailure;

  constructor(reason: WebhookVerificationFailure, options?: PasserelleErrorOptions) {
    super(MESSAGES[reason], options);
    this.reason = reason;
  }
}
