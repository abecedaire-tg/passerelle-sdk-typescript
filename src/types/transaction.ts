import type {
  Country,
  DateInput,
  DecimalString,
  Environment,
  GatewayCode,
  IsoDateString,
  OpenString,
  PaymentMethod,
} from './common';

/** Statut d'une transaction : MAJUSCULES (≠ objet Paiement, en minuscules). */
export type TransactionStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED';

/**
 * Détail d'une transaction (GET /transactions/:reference). Clé de production uniquement.
 * Les payloads bruts ne sont jamais journalisés par le SDK.
 */
export interface TransactionDetail {
  readonly reference: string;
  readonly publicCode: string;
  /** true : paiement simulé, jamais de l'argent réel. */
  readonly isSandbox: boolean;
  readonly country: Country | null;
  readonly paymentMethod: PaymentMethod | null;
  readonly operator: string | null;
  readonly gatewayCode: OpenString<GatewayCode>;
  readonly status: TransactionStatus;
  /** Décimale exacte en XOF. Ne jamais convertir en number. */
  readonly amount: DecimalString;
  /** Net reversé après frais, connu une fois SUCCEEDED. */
  readonly merchantNetAmount?: DecimalString | null;
  readonly currency: string;
  /** Montant demandé dans une autre devise (GNF), `amount` étant sa conversion en XOF. */
  readonly requestedAmount?: DecimalString | null;
  readonly requestedCurrency?: string | null;
  /** XOF pour 1 unité de requestedCurrency. */
  readonly exchangeRate?: DecimalString | null;
  readonly createdAt: IsoDateString;
  readonly updatedAt: IsoDateString;
  readonly aggregatorReference?: string | null;
  readonly returnUrl?: string | null;
  readonly webhookReceivedAt?: IsoDateString | null;
  /** Tentatives d'envoi du webhook vers votre serveur (maximum 3). */
  readonly merchantWebhookAttempts: number;
  readonly merchantWebhookDeliveredAt?: IsoDateString | null;
  /** Ex. `"HTTP 400"`. */
  readonly merchantWebhookLastError?: string | null;
  readonly rawRequestPayload: unknown;
  readonly rawResponsePayload: unknown;
  readonly paymentDetails?: Readonly<Record<string, unknown>> | null;
  readonly failureReason?: string | null;
}

/** Élément de GET /transactions (schéma non documenté, GAP-16). */
export type TransactionSummary = Omit<
  TransactionDetail,
  'rawRequestPayload' | 'rawResponsePayload' | 'paymentDetails'
>;

export interface TransactionListParams {
  status?: TransactionStatus;
  gatewayCode?: OpenString<GatewayCode>;
  environment?: Environment;
  country?: Country;
  paymentMethod?: PaymentMethod;
  /** Recherche exacte par code (14 chiffres) ou référence (pay_…). */
  q?: string;
  from?: DateInput;
  to?: DateInput;
  page?: number;
  limit?: number;
}

export interface TransactionStatsParams {
  environment?: Environment;
  from?: DateInput;
  to?: DateInput;
}

/** Sous-objets non documentés (GAP-17) : typés sans interprétation. */
export type StatsBreakdown = readonly Readonly<Record<string, unknown>>[];

export interface TransactionStats {
  readonly from: IsoDateString | null;
  readonly to: IsoDateString | null;
  readonly totalCount: number;
  readonly totalVolume: DecimalString;
  /** Entre 0 et 1, hors PENDING et EXPIRED. */
  readonly successRate: number;
  readonly byGateway: StatsBreakdown;
  readonly statusCounts: Readonly<Record<string, unknown>>;
  readonly succeededVolume: DecimalString;
  readonly netVolume: DecimalString;
  readonly byCountry: StatsBreakdown;
  readonly byOperator: StatsBreakdown;
  readonly byPaymentMethod: StatsBreakdown;
  readonly daily: StatsBreakdown;
}
