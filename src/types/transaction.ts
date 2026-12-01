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
 * Élément de GET /transactions. Les montants sont des chaînes décimales de longueur variable
 * (`"1000"`, `"965"`, `"1000.50"`) : ne jamais les convertir en `number`.
 */
export interface TransactionSummary {
  readonly reference: string;
  /** Code numérique à 14 chiffres. */
  readonly publicCode: string;
  /** true : paiement simulé, jamais de l'argent réel. */
  readonly isSandbox: boolean;
  readonly country: Country | null;
  readonly paymentMethod: PaymentMethod | null;
  readonly operator: string | null;
  /** Valeur libre : l'API renvoie des partenaires absents de sa Référence (ex. FEDAPAY). */
  readonly gatewayCode: OpenString<GatewayCode>;
  readonly status: TransactionStatus;
  /** Décimale exacte en XOF. */
  readonly amount: DecimalString;
  /** Net reversé après frais, `null` tant que la transaction n'est pas SUCCEEDED. */
  readonly merchantNetAmount: DecimalString | null;
  readonly currency: string;
  /** Montant demandé dans une autre devise (GNF), `amount` étant sa conversion en XOF. */
  readonly requestedAmount: DecimalString | null;
  readonly requestedCurrency: string | null;
  /** XOF pour 1 unité de requestedCurrency. */
  readonly exchangeRate: DecimalString | null;
  readonly customerName: string;
  readonly customerPhone: string;
  /** `DIRECT` pour un paiement créé par l'API. D'autres valeurs pourront s'ajouter. */
  readonly source: OpenString<'DIRECT'>;
  readonly paymentLinkTitle: string | null;
  readonly createdAt: IsoDateString;
  readonly updatedAt: IsoDateString;
}

/**
 * Détail d'une transaction (GET /transactions/:reference). Clé de production uniquement.
 * Les payloads bruts ne sont jamais journalisés par le SDK.
 */
export interface TransactionDetail extends TransactionSummary {
  readonly aggregatorReference: string | null;
  readonly returnUrl: string | null;
  readonly webhookReceivedAt: IsoDateString | null;
  /** Tentatives d'envoi du webhook vers votre serveur (maximum 3). */
  readonly merchantWebhookAttempts: number;
  readonly merchantWebhookDeliveredAt: IsoDateString | null;
  /** Ex. `"HTTP 400"`. */
  readonly merchantWebhookLastError: string | null;
  readonly rawRequestPayload: unknown;
  readonly rawResponsePayload: unknown;
  readonly paymentDetails: Readonly<Record<string, unknown>> | null;
  readonly failureReason: string | null;
  /** Absent de la Référence. Toujours `null` dans les réponses observées. */
  readonly paymentLink: unknown;
}

export interface TransactionListParams {
  status?: TransactionStatus;
  /** Valeur libre : l'API renvoie des partenaires absents de sa Référence (ex. FEDAPAY). */
  gatewayCode?: OpenString<GatewayCode>;
  environment?: Environment;
  country?: Country;
  paymentMethod?: PaymentMethod;
  /** Recherche exacte par code (14 chiffres) ou référence (pay_...). */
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

export interface StatsGatewayBreakdown {
  readonly gatewayCode: OpenString<GatewayCode>;
  readonly count: number;
  readonly volume: DecimalString;
  readonly successRate: number;
}

/** Répartition par pays, opérateur ou moyen de paiement. `UNKNOWN` regroupe les valeurs nulles. */
export interface StatsKeyBreakdown {
  readonly key: string;
  readonly count: number;
  readonly succeededCount: number;
  readonly succeededVolume: DecimalString;
}

export interface StatsDailyBreakdown {
  /** Jour au format AAAA-MM-JJ. */
  readonly date: string;
  readonly count: number;
  readonly succeededCount: number;
  readonly succeededVolume: DecimalString;
}

export interface TransactionStats {
  readonly from: IsoDateString | null;
  readonly to: IsoDateString | null;
  readonly totalCount: number;
  readonly totalVolume: DecimalString;
  /** Entre 0 et 1, hors PENDING et EXPIRED. */
  readonly successRate: number;
  readonly byGateway: readonly StatsGatewayBreakdown[];
  /** Clés en MINUSCULES (`succeeded`, `failed`, `pending`, `expired`), contrairement aux statuts de transactions. */
  readonly statusCounts: Readonly<
    Partial<Record<'succeeded' | 'failed' | 'pending' | 'expired', number>>
  >;
  readonly succeededVolume: DecimalString;
  readonly netVolume: DecimalString;
  readonly byCountry: readonly StatsKeyBreakdown[];
  readonly byOperator: readonly StatsKeyBreakdown[];
  readonly byPaymentMethod: readonly StatsKeyBreakdown[];
  readonly daily: readonly StatsDailyBreakdown[];
}
