import { DEFAULT_TRUSTED_REDIRECT_HOSTS } from '../core/config';
import {
  PasserelleValidationError,
  PaymentVerificationError,
  UntrustedRedirectError,
} from '../core/errors';
import type { PaymentField, PaymentMismatch, ValidationIssue } from '../core/errors';
import { CURRENCIES, isPlainObject } from '../core/validation';
import type { Currency } from '../types/common';
import type { Payment, SucceededPayment } from '../types/payment';

/**
 * Ce que le marchand attend, relu dans SA base : jamais depuis un formulaire, un paramètre
 * d'URL ou le webhook lui-même. Le montant se calcule côté serveur marchand.
 */
export interface PaymentExpectation {
  /**
   * `true` en production. Exigé explicitement : les webhooks sandbox arrivent à la même
   * adresse que ceux de production.
   */
  readonly livemode: boolean;
  /** Référence stockée chez vous. */
  readonly reference: string;
  /** Montant demandé, dans `currency`. Comparé par égalité stricte. */
  readonly amount: number;
  readonly currency: Currency;
}

/** Attentes de `assertLivePaid` : `livemode` y est toujours `true`. */
export type LivePaymentExpectation = Omit<PaymentExpectation, 'livemode'>;

export interface TrustedRedirectOptions {
  /** Hôtes acceptés, comparaison exacte. Défaut : `['passerelle.abecedaire.tg']`. */
  readonly trustedRedirectHosts?: readonly string[] | undefined;
}

/** `true` si le paiement est `succeeded` et réel. Ne vérifie ni le montant ni la référence. */
export function isLivePaid(
  payment: Payment,
): payment is SucceededPayment & { readonly livemode: true } {
  return isPlainObject(payment) && payment.status === 'succeeded' && payment.livemode;
}

function checkExpectation(expected: unknown): void {
  const issues: ValidationIssue[] = [];
  if (!isPlainObject(expected)) {
    issues.push({
      field: 'expected',
      message: 'objet { livemode, reference, amount, currency } requis',
    });
  } else {
    if (typeof expected['livemode'] !== 'boolean') {
      issues.push({ field: 'expected.livemode', message: 'booléen requis' });
    }
    const reference = expected['reference'];
    if (typeof reference !== 'string' || reference === '') {
      issues.push({ field: 'expected.reference', message: 'chaîne non vide requise' });
    }
    const amount = expected['amount'];
    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      issues.push({ field: 'expected.amount', message: 'nombre fini requis' });
    }
    const currency = expected['currency'];
    if (typeof currency !== 'string' || !CURRENCIES.includes(currency)) {
      issues.push({
        field: 'expected.currency',
        message: `valeur attendue : ${CURRENCIES.join(', ')}`,
      });
    }
  }
  if (issues.length > 0) throw new PasserelleValidationError(issues);
}

/**
 * Vérifie qu'un paiement autorise la livraison : `succeeded`, final, réel ou simulé comme
 * attendu, même référence, même montant et même devise que votre demande. Lève une
 * `PaymentVerificationError` listant TOUS les écarts. Aucune tolérance, aucun arrondi.
 *
 * Pour un paiement en GNF, comparez `amount` et `currency` (la demande) : `amountXOF` est
 * calculé par l'API avec son taux, ne le recalculez jamais.
 *
 * Appelez-le sur un paiement relu par `payments.retrieve()`, pas sur le corps d'un webhook seul.
 *
 * @example
 * const payment = await passerelle.payments.retrieve(order.paymentReference);
 * assertPaid(payment, {
 *   livemode: true,
 *   reference: order.paymentReference,
 *   amount: order.total,
 *   currency: order.currency,
 * });
 */
export function assertPaid(
  payment: Payment,
  expected: PaymentExpectation,
): asserts payment is SucceededPayment {
  checkExpectation(expected);
  const actual: Record<string, unknown> = isPlainObject(payment) ? payment : {};
  const mismatches: PaymentMismatch[] = [];
  const check = (field: PaymentField, wanted: unknown): void => {
    if (actual[field] !== wanted)
      mismatches.push({ field, expected: wanted, actual: actual[field] });
  };
  check('status', 'succeeded');
  check('isFinal', true);
  check('livemode', expected.livemode);
  check('reference', expected.reference);
  check('amount', expected.amount);
  check('currency', expected.currency);
  if (mismatches.length > 0) throw new PaymentVerificationError(mismatches);
}

/** Raccourci de `assertPaid` avec `livemode: true`. */
export function assertLivePaid(
  payment: Payment,
  expected: LivePaymentExpectation,
): asserts payment is SucceededPayment {
  assertPaid(payment, { ...expected, livemode: true });
}

/**
 * Renvoie `redirectUrl` tel quel si elle est en `https:` et si son hôte figure dans la liste
 * blanche (comparaison exacte : un sous-domaine n'est pas accepté). Sinon lève une
 * `UntrustedRedirectError` : défense en profondeur contre une réponse altérée qui
 * transformerait la redirection en phishing. Ne modifie jamais le paiement.
 *
 * @example
 * res.redirect(getTrustedRedirectUrl(payment));
 */
export function getTrustedRedirectUrl(
  payment: Pick<Payment, 'redirectUrl'>,
  options: TrustedRedirectOptions = {},
): string {
  const raw = isPlainObject(payment) ? payment.redirectUrl : undefined;
  if (typeof raw !== 'string' || raw.trim() === '') throw new UntrustedRedirectError('missing_url');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UntrustedRedirectError('invalid_url');
  }
  if (url.protocol !== 'https:') throw new UntrustedRedirectError('insecure_protocol');
  const trusted = (options.trustedRedirectHosts ?? DEFAULT_TRUSTED_REDIRECT_HOSTS).map((host) =>
    host.trim().toLowerCase(),
  );
  if (!trusted.includes(url.hostname))
    throw new UntrustedRedirectError('untrusted_host', url.hostname);
  return raw;
}
