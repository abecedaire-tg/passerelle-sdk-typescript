import type { DateInput, DecimalString, IsoDateString } from './common';

/** PENDING (généré) → PROCESSING (demandé) → PAID (confirmé) ou FAILED. */
export type SettlementStatus = 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED';

/** Règlement (lecture seule : l'API ne permet ni de déclencher ni de confirmer). */
export interface Settlement {
  readonly id: string;
  readonly periodStart: IsoDateString;
  readonly periodEnd: IsoDateString;
  /** Décimale exacte. Ne jamais convertir en number. */
  readonly totalAmount: DecimalString;
  readonly currency: string;
  readonly status: SettlementStatus;
  readonly createdAt: IsoDateString;
  readonly updatedAt: IsoDateString;
}

export interface SettlementDetail extends Settlement {
  /** Nombre de transactions couvertes par ce règlement. */
  readonly transactionCount: number;
}

export interface SettlementListParams {
  status?: SettlementStatus;
  /** Borne basse incluse, sur createdAt. */
  from?: DateInput;
  /** Borne haute incluse, sur createdAt. */
  to?: DateInput;
  page?: number;
  limit?: number;
}
