import type { IsoDateString } from './common';

/** Solde dû. Objet unique : `{ currency, amount, sandboxAmount }`. */
export interface MerchantBalance {
  readonly currency: string;
  /** Net dû, argent réel, hors sandbox. */
  readonly amount: number;
  /** Indicatif uniquement : jamais réglé, jamais de l'argent réel. */
  readonly sandboxAmount: number;
}

export interface MerchantUser {
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
  /** Ex. `ADMIN`. */
  readonly role: string;
}

/**
 * Profil marchand. Les champs observés avec une valeur sont typés. Les autres (`country`,
 * `phone`, `webhookUrl`, `payoutWebhookUrl`, `defaultReturnUrl`, `additionalCountries`...)
 * n'ont été vus qu'à `null` ou vides : ils restent accessibles en `unknown`.
 */
export interface Merchant {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  /** Ex. `PENDING`. */
  readonly status: string;
  readonly originCountry: string;
  readonly phoneVerified: boolean;
  /** Début de la clé de production, jamais la clé entière. */
  readonly apiKeyPrefix: string;
  readonly sandboxApiKeyPrefix: string;
  readonly productionKeySandboxUseCount: number;
  /** `null` si la clé de production n'a jamais servi sur un compte en sandbox. */
  readonly productionKeySandboxLastUseAt: IsoDateString | null;
  /** Secret de signature des webhooks : ne jamais le journaliser. `null` si la signature est désactivée. */
  readonly webhookSigningSecret: string | null;
  readonly createdAt: IsoDateString;
  readonly isSandboxMode: boolean;
  /** Ex. `DRAFT`. */
  readonly verificationStatus: string;
  readonly user: MerchantUser;
  readonly [field: string]: unknown;
}

export interface EnvironmentUpdateParams {
  /** false : passage en production (argent réel). */
  isSandboxMode: boolean;
  /** Code reçu par email, valable 10 minutes. */
  code: string;
}
