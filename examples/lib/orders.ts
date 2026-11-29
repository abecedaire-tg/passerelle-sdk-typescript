import { randomUUID } from 'node:crypto';
import type { Currency, PaymentUpdateState } from '@abecedaire/passerelle-sdk';

/**
 * Stockage en mémoire, uniquement pour que les exemples tournent seuls.
 * En production : une vraie base, avec les requêtes SQL du README (« Persistance concurrente »).
 */
export interface Order {
  readonly id: string;
  /** Calculé côté serveur, jamais repris d'un formulaire. */
  readonly total: number;
  readonly currency: Currency;
  paymentReference?: string;
  /** Dernier état de paiement connu (reference, status, isFinal, updatedAt de l'API). */
  payment?: PaymentUpdateState;
  delivered: boolean;
}

const orders = new Map<string, Order>();

export function createOrder(input: { total: number; currency: Currency }): Order {
  const order: Order = { id: randomUUID(), ...input, delivered: false };
  orders.set(order.id, order);
  return order;
}

export function findOrderByReference(reference: string): Order | undefined {
  for (const order of orders.values()) {
    if (order.paymentReference === reference) return order;
  }
  return undefined;
}

/**
 * Équivalent de : INSERT INTO fulfillments (order_id) ... avec une contrainte UNIQUE.
 * Renvoie false si la commande a déjà été livrée.
 */
export function markDelivered(order: Order): boolean {
  if (order.delivered) return false;
  order.delivered = true;
  return true;
}
