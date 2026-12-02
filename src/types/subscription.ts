import type {
  Country,
  Currency,
  Environment,
  IsoDateString,
  PaymentMethod,
  PaymentMethodInput,
  TransactionType,
} from './common';
import type { Payment } from './payment';

/** Statut d'une souscription (minuscules dans l'objet). */
export type SubscriptionStatus = 'pending' | 'active' | 'completed' | 'cancelled';

/** Filtre de GET /subscriptions : MAJUSCULES, comme la Référence. */
export type SubscriptionListStatus = 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export type InstallmentStatus = 'scheduled' | 'due' | 'overdue' | 'paid' | 'cancelled';

export interface InstallmentPlan {
  readonly amount: number;
  /** Jours entre deux échéances (1 à 365). */
  readonly intervalDays: number;
  /** Nombre total d'échéances (1 à 120). */
  readonly count: number;
}

export interface SubscriptionReminders {
  readonly email: boolean;
  readonly sms: boolean;
}

export interface SubscriptionCustomer {
  readonly name: string;
  readonly phone: string;
  readonly email?: string | null;
}

export interface NextInstallment {
  readonly sequence: number;
  readonly amount: number;
  readonly status: InstallmentStatus;
  readonly dueDate: IsoDateString;
}

export interface SubscriptionInstallment {
  readonly sequence: number;
  readonly amount: number;
  readonly status: InstallmentStatus;
  readonly dueDate: IsoDateString | null;
  readonly paidAt: IsoDateString | null;
  /** Paiement qui a réglé l'échéance, sinon le dernier lien émis, sinon null. */
  readonly payment: Payment | null;
}

/**
 * Objet Souscription. De nouveaux champs pourront s'ajouter sans préavis.
 * @see https://docs.passerelle.abecedaire.tg/guides/souscriptions#lobjet-souscription
 */
export interface Subscription {
  readonly reference: string;
  readonly status: SubscriptionStatus;
  /** Fixé à la création, vaut pour toutes les échéances. */
  readonly sandbox: boolean;
  /** Inverse de `sandbox`. */
  readonly livemode: boolean;
  readonly customer: SubscriptionCustomer;
  readonly description: string | null;
  readonly metadata: Readonly<Record<string, unknown>> | null;
  readonly country: Country | null;
  readonly currency: Currency;
  readonly paymentMethod: PaymentMethod | null;
  readonly transactionType: TransactionType;
  readonly installment: InstallmentPlan;
  readonly reminders: SubscriptionReminders;
  readonly totalAmount: number;
  readonly paidAmount: number;
  readonly remainingAmount: number;
  readonly paidCount: number;
  readonly overdueCount: number;
  readonly nextInstallment: NextInstallment | null;
  /** Absent des listes (GET /subscriptions). */
  readonly installments?: readonly SubscriptionInstallment[];
  readonly createdAt: IsoDateString;
  readonly activatedAt: IsoDateString | null;
  readonly completedAt: IsoDateString | null;
  readonly cancelledAt: IsoDateString | null;
  readonly updatedAt: IsoDateString;
}

/** Élément de GET /subscriptions : sans le détail des échéances. */
export type SubscriptionSummary = Omit<Subscription, 'installments'>;

export interface SubscriptionSettings {
  /** false : POST /subscriptions répond 403. */
  readonly enabled: boolean;
  /** Adresse des événements subscription.*, distincte de celle des paiements. */
  readonly webhookUrl: string | null;
  readonly enabledAt: IsoDateString | null;
}

export interface SubscriptionSettingsUpdateParams {
  /** false : plus de nouvelles souscriptions, celles en cours continuent. */
  enabled?: boolean;
  /** null retire l'adresse ; absent : inchangée. */
  webhookUrl?: string | null;
}

export interface SubscriptionCreateParams {
  customerName: string;
  customerPhone: string;
  /** Obligatoire si `reminders.email` vaut true. */
  customerEmail?: string;
  description?: string;
  currency?: 'XOF' | 'GNF';
  installment: {
    amount: number;
    intervalDays: number;
    count: number;
  };
  reminders?: {
    email?: boolean;
    sms?: boolean;
  };
  returnUrl?: string;
  webhookUrl?: string;
  metadata?: Record<string, unknown>;
  country?: Country;
  paymentMethod?: PaymentMethodInput;
  transactionType?: TransactionType;
  operator?: string;
  /** @deprecated Utilisez votre clé sandbox (`sk_sandbox_…`). */
  sandbox?: boolean;
}

export interface SubscriptionListParams {
  status?: SubscriptionListStatus;
  environment?: Environment;
  /** true : au moins une échéance en retard. */
  overdue?: boolean;
  /** Référence (sub_…), nom, téléphone ou email du client. */
  q?: string;
  page?: number;
  limit?: number;
}

export interface SubscriptionCancelParams {
  /** Exigé depuis le tableau de bord seulement, jamais avec la clé API. */
  code?: string;
}
