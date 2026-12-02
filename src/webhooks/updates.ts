import { PasserelleError } from '../core/error-base';
import type { PaymentStatus } from '../types/payment';
import type { SubscriptionStatus } from '../types/subscription';

/**
 * Sous-ensemble d'un objet Paiement nécessaire à la fusion. Un `Payment` complet convient.
 * Seules des informations fournies par l'API sont utilisées (jamais l'horloge locale).
 */
export interface PaymentUpdateState {
  readonly reference: string;
  readonly status: PaymentStatus;
  readonly isFinal: boolean;
  /** ISO 8601, tel que renvoyé par l'API. */
  readonly updatedAt: string;
}

export type PaymentUpdateReason =
  'initial' | 'terminal' | 'late_success' | 'regression' | 'newer' | 'stale';

export interface PaymentUpdateDecision {
  readonly apply: boolean;
  readonly reason: PaymentUpdateReason;
}

export interface SubscriptionUpdateState {
  readonly reference: string;
  readonly status: SubscriptionStatus;
  /** ISO 8601, tel que renvoyé par l'API. */
  readonly updatedAt: string;
}

export type SubscriptionUpdateReason = 'initial' | 'terminal' | 'regression' | 'newer' | 'stale';

export interface SubscriptionUpdateDecision {
  readonly apply: boolean;
  readonly reason: SubscriptionUpdateReason;
}

function decision<R extends string>(apply: boolean, reason: R): { apply: boolean; reason: R } {
  return Object.freeze({ apply, reason });
}

function assertSameReference(current: string, incoming: string): void {
  if (current !== incoming) {
    throw new PasserelleError(
      "Références différentes : on ne fusionne que des mises à jour d'un même objet. Erreur de programmation, vérifiez la recherche de la commande avant d'appeler ce helper.",
    );
  }
}

function toTime(field: string, value: string): number {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  if (Number.isNaN(time)) {
    throw new PasserelleError(
      `${field} n'est pas une date ISO 8601 valide : la mise à jour ne peut pas être ordonnée. Relisez l'objet avec retrieve() avant de décider.`,
    );
  }
  return time;
}

function isNewer(current: string, incoming: string): boolean {
  return toTime('incoming.updatedAt', incoming) > toTime('current.updatedAt', current);
}

/** pending < failed et expired. `succeeded` est traité avant : il ne passe jamais par ici. */
function paymentRank(status: PaymentStatus): number {
  return status === 'pending' ? 0 : 1;
}

/** pending < active < completed et cancelled. */
function subscriptionRank(status: SubscriptionStatus): number {
  if (status === 'pending') return 0;
  return status === 'active' ? 1 : 2;
}

/**
 * Décide si une mise à jour de paiement (réponse de `create`, `retrieve`, `waitForFinal` ou
 * webhook) doit remplacer l'état connu. Fonction pure : ne mute rien, ne lit aucune horloge.
 *
 * Le résultat ne dépend d'aucun ordre d'arrivée ni d'aucune propriété de `updatedAt`, sauf pour
 * départager deux états du même rang, qui n'engagent jamais d'argent. Règles, dans cet ordre :
 * 1. `current` absent : `initial` ;
 * 2. références différentes : lève ;
 * 3. `current` est `succeeded` : `terminal`, ne change plus ;
 * 4. `incoming` est `succeeded` : appliqué, même avec un `updatedAt` antérieur. `late_success`
 *    si `current` était `failed` ou `expired` (la commande a pu être annulée ou relancée
 *    entre-temps), `newer` si `current` était `pending` ;
 * 5. rang de `incoming` inférieur à celui de `current` : `regression` (un état non final ne
 *    remplace jamais un état final) ;
 * 6. rang supérieur : `newer` ;
 * 7. même rang : `updatedAt` strictement postérieur `newer`, sinon `stale`.
 *
 * Ce helper ne règle PAS la concurrence en base : appliquez le résultat par une mise à jour
 * conditionnelle atomique (voir README, « Persistance concurrente »). En cas de doute,
 * l'arbitre est `payments.retrieve()`.
 *
 * @see https://docs.passerelle.abecedaire.tg/quickstart/configurer-webhooks
 */
export function shouldApplyPaymentUpdate(
  current: PaymentUpdateState | null | undefined,
  incoming: PaymentUpdateState,
): PaymentUpdateDecision {
  if (current === undefined || current === null) return decision(true, 'initial');
  assertSameReference(current.reference, incoming.reference);
  if (current.status === 'succeeded') return decision(false, 'terminal');
  if (incoming.status === 'succeeded') {
    return decision(true, current.status === 'pending' ? 'newer' : 'late_success');
  }
  const currentRank = paymentRank(current.status);
  const incomingRank = paymentRank(incoming.status);
  if (incomingRank < currentRank) return decision(false, 'regression');
  if (incomingRank > currentRank) return decision(true, 'newer');
  return isNewer(current.updatedAt, incoming.updatedAt)
    ? decision(true, 'newer')
    : decision(false, 'stale');
}

/**
 * Équivalent pour les souscriptions : `completed` et `cancelled` sont terminaux, un statut de
 * rang inférieur ne remplace jamais un statut de rang supérieur, et seul `updatedAt` départage
 * deux statuts du même rang. Même contrat que `shouldApplyPaymentUpdate`.
 */
export function shouldApplySubscriptionUpdate(
  current: SubscriptionUpdateState | null | undefined,
  incoming: SubscriptionUpdateState,
): SubscriptionUpdateDecision {
  if (current === undefined || current === null) return decision(true, 'initial');
  assertSameReference(current.reference, incoming.reference);
  if (current.status === 'completed' || current.status === 'cancelled') {
    return decision(false, 'terminal');
  }
  const currentRank = subscriptionRank(current.status);
  const incomingRank = subscriptionRank(incoming.status);
  if (incomingRank < currentRank) return decision(false, 'regression');
  if (incomingRank > currentRank) return decision(true, 'newer');
  return isNewer(current.updatedAt, incoming.updatedAt)
    ? decision(true, 'newer')
    : decision(false, 'stale');
}
