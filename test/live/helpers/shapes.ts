import {
  anything,
  array,
  bool,
  digits14,
  iso,
  literal,
  nullable,
  num,
  object,
  oneOf,
  optional,
  record,
  str,
} from './shape';
import type { Check } from './shape';

/** Formes observées de l'API. Elles sont la référence que les types du SDK doivent suivre. */

const paymentFields: Record<string, Check> = {
  reference: str,
  code: digits14,
  status: oneOf('pending', 'succeeded', 'failed', 'expired'),
  isFinal: bool,
  livemode: bool,
  source: str,
  subscription: nullable(object({ reference: str, installment: num })),
  paymentLink: optional(anything),
  amount: num,
  currency: oneOf('XOF', 'GNF'),
  amountXOF: num,
  exchange: nullable(object({ rate: num, at: iso })),
  country: nullable(str),
  paymentMethod: nullable(oneOf('MOBILE_MONEY', 'CARD')),
  operator: nullable(str),
  customer: object({ name: str, phone: str }),
  description: nullable(str),
  metadata: nullable(record),
  redirectUrl: nullable(str),
  paymentStatusUrl: nullable(str),
  failureReason: nullable(str),
  createdAt: iso,
  paidAt: nullable(iso),
  updatedAt: iso,
};

export const payment: Check = object(paymentFields);

export const pendingPayment: Check = object({
  ...paymentFields,
  status: literal('pending'),
  isFinal: literal(false),
  redirectUrl: str,
  paymentStatusUrl: literal(null),
  paidAt: literal(null),
  failureReason: literal(null),
});

export const succeededPayment: Check = object({
  ...paymentFields,
  status: literal('succeeded'),
  isFinal: literal(true),
  redirectUrl: literal(null),
  paymentStatusUrl: str,
  paidAt: iso,
  failureReason: literal(null),
});

export const failedPayment: Check = object({
  ...paymentFields,
  status: literal('failed'),
  isFinal: literal(true),
  redirectUrl: literal(null),
  paymentStatusUrl: str,
  paidAt: literal(null),
});

export const expiredPayment: Check = object({
  ...paymentFields,
  status: literal('expired'),
  isFinal: literal(true),
  redirectUrl: literal(null),
  paymentStatusUrl: str,
  paidAt: literal(null),
  failureReason: literal(null),
});

/** Réponse de simulate : ce n'est PAS un objet Paiement. */
export const simulation: Check = object({
  reference: digits14,
  status: oneOf('succeeded', 'failed', 'expired'),
  amount: str,
  currency: str,
  description: optional(nullable(str)),
  merchantName: str,
  createdAt: iso,
  updatedAt: iso,
  isSandbox: literal(true),
  country: nullable(str),
  ussdPrompt: object({
    phone: str,
    operator: str,
    promptsSent: num,
    promptsLeft: num,
    promptEnded: bool,
    canSend: bool,
    retryAt: anything,
    relaunchUntil: anything,
  }),
});

const installment: Check = object({
  sequence: num,
  amount: num,
  status: oneOf('scheduled', 'due', 'overdue', 'paid', 'cancelled'),
  dueDate: nullable(iso),
  paidAt: nullable(iso),
  payment: nullable(payment),
});

export const subscription: Check = object({
  reference: str,
  status: oneOf('pending', 'active', 'completed', 'cancelled'),
  sandbox: bool,
  livemode: bool,
  customer: object({ name: str, phone: str, email: nullable(str) }),
  description: nullable(str),
  metadata: nullable(record),
  country: nullable(str),
  currency: oneOf('XOF', 'GNF'),
  paymentMethod: nullable(oneOf('MOBILE_MONEY', 'CARD')),
  transactionType: oneOf('REDIRECT_LINK', 'USSD_PROMPT'),
  installment: object({ amount: num, intervalDays: num, count: num }),
  reminders: object({ email: bool, sms: bool }),
  totalAmount: num,
  paidAmount: num,
  remainingAmount: num,
  paidCount: num,
  overdueCount: num,
  nextInstallment: nullable(
    object({
      sequence: num,
      amount: num,
      status: oneOf('scheduled', 'due', 'overdue', 'paid', 'cancelled'),
      dueDate: iso,
    }),
  ),
  installments: optional(array(installment)),
  createdAt: iso,
  activatedAt: nullable(iso),
  completedAt: nullable(iso),
  cancelledAt: nullable(iso),
  updatedAt: iso,
});

export const transactionSummary: Check = object({
  reference: str,
  publicCode: digits14,
  isSandbox: bool,
  country: nullable(str),
  paymentMethod: nullable(oneOf('MOBILE_MONEY', 'CARD')),
  operator: nullable(str),
  gatewayCode: str,
  status: oneOf('PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED'),
  amount: str,
  merchantNetAmount: nullable(str),
  currency: str,
  requestedAmount: nullable(str),
  requestedCurrency: nullable(str),
  exchangeRate: nullable(str),
  customerName: str,
  customerPhone: str,
  source: str,
  paymentLinkTitle: nullable(str),
  createdAt: iso,
  updatedAt: iso,
});

export const transactionDetail: Check = object({
  reference: str,
  publicCode: digits14,
  isSandbox: bool,
  country: nullable(str),
  paymentMethod: nullable(oneOf('MOBILE_MONEY', 'CARD')),
  operator: nullable(str),
  gatewayCode: str,
  status: oneOf('PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED'),
  amount: str,
  merchantNetAmount: nullable(str),
  currency: str,
  requestedAmount: nullable(str),
  requestedCurrency: nullable(str),
  exchangeRate: nullable(str),
  customerName: str,
  customerPhone: str,
  source: str,
  paymentLinkTitle: nullable(str),
  createdAt: iso,
  updatedAt: iso,
  aggregatorReference: nullable(str),
  returnUrl: nullable(str),
  webhookReceivedAt: nullable(iso),
  merchantWebhookAttempts: num,
  merchantWebhookDeliveredAt: nullable(iso),
  merchantWebhookLastError: nullable(str),
  rawRequestPayload: anything,
  rawResponsePayload: anything,
  paymentDetails: nullable(record),
  failureReason: nullable(str),
  paymentLink: optional(anything),
});

const keyRow: Check = object({ key: str, count: num, succeededCount: num, succeededVolume: str });

export const transactionStats: Check = object({
  from: nullable(iso),
  to: nullable(iso),
  totalCount: num,
  totalVolume: str,
  successRate: num,
  byGateway: array(object({ gatewayCode: str, count: num, volume: str, successRate: num })),
  statusCounts: object({
    succeeded: optional(num),
    failed: optional(num),
    pending: optional(num),
    expired: optional(num),
  }),
  succeededVolume: str,
  netVolume: str,
  byCountry: array(keyRow),
  byOperator: array(keyRow),
  byPaymentMethod: array(keyRow),
  daily: array(object({ date: str, count: num, succeededCount: num, succeededVolume: str })),
});

/** Élément de la liste des règlements (schéma de la Référence : aucun règlement observé). */
export const settlement: Check = object({
  id: str,
  periodStart: iso,
  periodEnd: iso,
  totalAmount: str,
  currency: str,
  status: oneOf('PENDING', 'PROCESSING', 'PAID', 'FAILED'),
  createdAt: iso,
  updatedAt: iso,
});

export function envelope(item: Check): Check {
  return object({ items: array(item), total: num, page: num, limit: num });
}

export const merchant: Check = object({
  id: str,
  name: str,
  email: str,
  status: str,
  originCountry: str,
  phoneVerified: bool,
  apiKeyPrefix: str,
  sandboxApiKeyPrefix: str,
  productionKeySandboxUseCount: num,
  productionKeySandboxLastUseAt: nullable(iso),
  webhookSigningSecret: nullable(str),
  createdAt: iso,
  isSandboxMode: bool,
  verificationStatus: str,
  user: object({ id: str, firstName: str, lastName: str, email: str, role: str }),
  country: optional(anything),
  additionalCountries: optional(anything),
  defaultPaymentMethods: optional(anything),
  phone: optional(anything),
  sandboxKeyRequiredFrom: optional(anything),
  webhookUrl: optional(anything),
  payoutWebhookUrl: optional(anything),
  defaultReturnUrl: optional(anything),
});

export const balance: Check = object({ currency: str, amount: num, sandboxAmount: num });

export const gatewayHealth: Check = object({
  gatewayCode: str,
  status: oneOf('UP', 'DEGRADED', 'DOWN', 'UNKNOWN'),
  latencyMsAvg: nullable(num),
  successRate: nullable(num),
  sampledAt: nullable(iso),
});
