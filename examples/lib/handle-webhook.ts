import { assertPaid } from '@abecedaire/passerelle-sdk';
import type { Passerelle } from '@abecedaire/passerelle-sdk';
import {
  isPaymentWebhook,
  isSubscriptionEvent,
  shouldApplyPaymentUpdate,
} from '@abecedaire/passerelle-sdk/webhooks';
import type { WebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';
import { findOrderByReference, markDelivered } from './orders';

/**
 * Traitement d'un webhook DÉJÀ vérifié (signature contrôlée par constructWebhookEvent).
 * À appeler après avoir répondu 200. Ne lève jamais : un échec ici ne déclenche aucun retry de
 * Passerelle, donc en production placez l'événement dans une file durable avant de répondre 200.
 */
export async function processWebhook(passerelle: Passerelle, event: WebhookEvent): Promise<void> {
  try {
    await handle(passerelle, event);
  } catch (error) {
    // Jamais le corps de l'événement dans les logs : il contient des données client.
    console.error('Webhook non traité :', error instanceof Error ? error.message : 'erreur');
  }
}

async function handle(passerelle: Passerelle, event: WebhookEvent): Promise<void> {
  if (isSubscriptionEvent(event)) {
    // Événements de souscription : adresse distincte de celle des paiements, même secret.
    console.log(`Souscription ${event.subscription.reference} : ${event.event}`);
    return;
  }
  if (!isPaymentWebhook(event)) return;

  // 3. Les webhooks sandbox arrivent à la même adresse que ceux de production.
  const expectLive = passerelle.keyEnvironment === 'production';
  if (event.livemode !== expectLive) {
    console.warn(`Webhook ${event.reference} ignoré : livemode ${String(event.livemode)}.`);
    return;
  }

  // 4. La commande vient de VOTRE base, retrouvée par la référence stockée.
  const order = findOrderByReference(event.reference);
  if (order === undefined) {
    console.error(`ALERTE : paiement ${event.reference} sans commande connue.`);
    return;
  }

  // 5. Décider, puis appliquer. En SQL : UPDATE conditionnel sur le rang du statut puis sur
  // api_updated_at (voir le README, « Persistance concurrente »). Ici, aucun await entre la
  // décision et l'écriture, donc l'opération est atomique dans ce processus.
  const decision = shouldApplyPaymentUpdate(order.payment, event);
  if (!decision.apply) {
    console.log(`Webhook ${event.reference} écarté (${decision.reason}).`);
    return;
  }
  order.payment = {
    reference: event.reference,
    status: event.status,
    isFinal: event.isFinal,
    updatedAt: event.updatedAt,
  };
  if (decision.reason === 'late_success') {
    // Réussi APRES avoir été vu échoué ou expiré : la commande a pu être annulée ou relancée.
    console.warn(
      `ALERTE : succès tardif pour ${event.reference}, vérifiez la commande ${order.id}.`,
    );
  }
  if (event.status !== 'succeeded') return;

  // 7. Avant toute livraison : relire le paiement et comparer à VOS valeurs stockées.
  const payment = await passerelle.payments.retrieve(event.reference);
  assertPaid(payment, {
    livemode: expectLive,
    reference: event.reference,
    amount: order.total,
    currency: order.currency,
  });

  // Insertion avant l'effet de bord : si elle échoue, la livraison a déjà eu lieu.
  if (!markDelivered(order)) return;
  console.log(`Livraison de la commande ${order.id}.`);
}
