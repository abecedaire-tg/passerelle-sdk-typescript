import type {
  Country,
  Currency,
  IsoDateString,
  OpenString,
  PaymentMethod,
  PaymentMethodInput,
  TransactionType,
} from './common';

/**
 * Statut d'un paiement, toujours en minuscules.
 * @see https://docs.passerelle.abecedaire.tg/quickstart/verifier-statut#lobjet-paiement
 */
export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'expired';

export type FinalPaymentStatus = Exclude<PaymentStatus, 'pending'>;

/** `direct` (POST /payments) ou `subscription` (échéance). D'autres valeurs pourront s'ajouter. */
export type PaymentSource = OpenString<'direct' | 'subscription'>;

export interface PaymentCustomer {
  /** Renvoyé exactement tel que vous l'avez envoyé. */
  readonly name: string;
  readonly phone: string;
}

export interface PaymentExchange {
  /** XOF pour 1 unité de `currency`. Le taux appartient à l'API : ne jamais le recalculer. */
  readonly rate: number;
  readonly at: IsoDateString;
}

export interface PaymentSubscriptionRef {
  readonly reference: string;
  /** Numéro de l'échéance. */
  readonly installment: number;
}

/** Champs communs à tous les statuts. */
export interface PaymentBase {
  /** Identifiant du paiement, à conserver de votre côté. */
  readonly reference: string;
  /** Code numérique court (14 chiffres), à communiquer au client ou au support. */
  readonly code: string;
  /**
   * `false` : paiement simulé, aucun argent n'a circulé. Vérifiez-le avant de livrer :
   * les webhooks sandbox arrivent à la même adresse que ceux de production.
   */
  readonly livemode: boolean;
  readonly source: PaymentSource;
  /** Échéance de souscription, `null` pour un paiement direct. */
  readonly subscription: PaymentSubscriptionRef | null;
  /** Absent de la Référence. Toujours `null` dans les réponses observées. */
  readonly paymentLink?: unknown;
  /** Montant demandé, dans `currency`. */
  readonly amount: number;
  readonly currency: Currency;
  /** Montant réellement encaissé, en XOF (égal à `amount` pour un paiement en XOF). */
  readonly amountXOF: number;
  /** `null` pour un paiement en XOF. */
  readonly exchange: PaymentExchange | null;
  readonly country: Country | null;
  /** `null` si vous avez demandé `ALL` et que le moyen réel n'est pas encore connu. Ce n'est pas une erreur. */
  readonly paymentMethod: PaymentMethod | null;
  /**
   * Opérateur associé au paiement : celui que vous avez envoyé tel quel, sinon celui que l'API
   * déduit du numéro à la création (ex. `TMONEY`, `MTN`, `MOOV`, `ORANGE`), y compris pour un
   * paiement par carte. `null` quand rien n'est déduit.
   */
  readonly operator: string | null;
  readonly customer: PaymentCustomer;
  readonly description: string | null;
  readonly metadata: Readonly<Record<string, unknown>> | null;
  readonly createdAt: IsoDateString;
  readonly updatedAt: IsoDateString;
}

export interface PendingPayment extends PaymentBase {
  readonly status: 'pending';
  readonly isFinal: false;
  /** Page de paiement Passerelle. Pour un prompt USSD, elle sert à renvoyer le prompt. */
  readonly redirectUrl: string | null;
  readonly paymentStatusUrl: null;
  readonly paidAt: null;
  readonly failureReason: null;
}

export interface SucceededPayment extends PaymentBase {
  readonly status: 'succeeded';
  readonly isFinal: true;
  readonly redirectUrl: null;
  /** Page de statut à montrer au client comme preuve. */
  readonly paymentStatusUrl: string;
  readonly paidAt: IsoDateString;
  readonly failureReason: null;
}

export interface FailedPayment extends PaymentBase {
  readonly status: 'failed';
  readonly isFinal: true;
  readonly redirectUrl: null;
  readonly paymentStatusUrl: string;
  readonly paidAt: null;
  readonly failureReason: string | null;
}

export interface ExpiredPayment extends PaymentBase {
  readonly status: 'expired';
  readonly isFinal: true;
  readonly redirectUrl: null;
  readonly paymentStatusUrl: string;
  readonly paidAt: null;
  readonly failureReason: null;
}

/**
 * Objet Paiement, identique dans POST /payments, GET /payments/:reference et les webhooks.
 * Union discriminée sur `status`. De nouveaux champs pourront s'ajouter sans préavis.
 */
export type Payment = PendingPayment | SucceededPayment | FailedPayment | ExpiredPayment;

export interface PaymentCreateParams {
  /** Strictement positif, 2 décimales maximum. Calculé côté serveur, jamais repris d'un formulaire. */
  amount: number;
  customerName: string;
  /** Format international (`+228…`) : le pays en est déduit si `country` est absent. */
  customerPhone: string;
  customerEmail?: string;
  /** Affichée au client. Pas de secret ni de donnée personnelle inutile. */
  description?: string;
  /**
   * Page de retour du client. Le retour sur cette page N'EST PAS une preuve de paiement :
   * relisez toujours le paiement côté serveur avec la référence stockée chez vous.
   */
  returnUrl?: string;
  /** Renvoyé partout (réponses, webhooks) : identifiant de commande opaque recommandé. */
  metadata?: Record<string, unknown>;
  /** XOF par défaut ; GNF uniquement avec un client en Guinée-Conakry. */
  currency?: 'XOF' | 'GNF';
  /** Prime sur la déduction depuis le numéro de téléphone. */
  country?: Country;
  /** MOBILE_MONEY par défaut. */
  paymentMethod?: PaymentMethodInput;
  /** Remplace l'URL de webhook du compte pour ce paiement. */
  webhookUrl?: string;
  /** REDIRECT_LINK par défaut. USSD_PROMPT : mobile money uniquement. */
  transactionType?: TransactionType;
  /** Réseau mobile money (ex. `TMONEY`, `Flooz`). Facultatif : l'API le déduit du numéro. Transmis tel quel, sans contrôle. */
  operator?: string;
  /**
   * @deprecated Utilisez votre clé sandbox (`sk_sandbox_…`) : ce champ sera retiré.
   * @see https://docs.passerelle.abecedaire.tg/quickstart/mode-sandbox
   */
  sandbox?: boolean;
}

export type SimulationOutcome = 'succeeded' | 'failed' | 'expired';

export interface PaymentSimulateParams {
  outcome: SimulationOutcome;
}

/** Prompt USSD tel que décrit par `simulate`. Le numéro est déjà masqué par l'API. */
export interface SimulationUssdPrompt {
  readonly phone: string;
  readonly operator: string;
  readonly promptsSent: number;
  readonly promptsLeft: number;
  readonly promptEnded: boolean;
  readonly canSend: boolean;
  /** `null` dans toutes les réponses observées. */
  readonly retryAt: unknown;
  /** `null` dans toutes les réponses observées. */
  readonly relaunchUntil: unknown;
}

/** Réponse de `payments.simulate`. Ce n'est PAS un objet Paiement. */
export interface PaymentSimulation {
  /** Le code à 14 chiffres du paiement, et non sa référence `pay_...`. */
  readonly reference: string;
  readonly status: SimulationOutcome;
  /** Chaîne, contrairement à l'objet Paiement. */
  readonly amount: string;
  readonly currency: string;
  readonly description?: string | null;
  readonly merchantName: string;
  readonly createdAt: IsoDateString;
  readonly updatedAt: IsoDateString;
  readonly isSandbox: boolean;
  readonly country: Country | null;
  readonly ussdPrompt: SimulationUssdPrompt;
}
