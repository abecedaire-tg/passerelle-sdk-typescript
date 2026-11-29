/** Solde dû (forme à confirmer, GAP-18). */
export interface MerchantBalance {
  readonly currency: string;
  /** Net dû, argent réel, hors sandbox. */
  readonly amount: number;
  /** Indicatif uniquement : jamais réglé, jamais de l'argent réel. */
  readonly sandboxAmount: number;
}

/** Profil marchand (schéma partiel, GAP-03). */
export interface Merchant {
  /** Secret de signature des webhooks : ne jamais le journaliser. */
  readonly webhookSigningSecret?: string | null;
  readonly [field: string]: unknown;
}

export interface EnvironmentUpdateParams {
  /** false : passage en production (argent réel). */
  isSandboxMode: boolean;
  /** Code reçu par email, valable 10 minutes. */
  code: string;
}
