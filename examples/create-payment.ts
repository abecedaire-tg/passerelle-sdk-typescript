import { assertPaid, getTrustedRedirectUrl } from '@abecedaire/passerelle-sdk';
import { passerelle } from './lib/client';
import { createOrder } from './lib/orders';

// Votre commande. Le montant est calculé côté serveur, jamais repris d'un formulaire.
const order = createOrder({ total: 1000, currency: 'XOF' });

// Une clé par TENTATIVE de paiement. En production, persistez-la avant l'appel.
const idempotencyKey = `order-${order.id}-attempt-1`;

const payment = await passerelle.payments.create(
  {
    amount: order.total,
    currency: order.currency,
    customerName: 'Jane Doe',
    customerPhone: '+22890123456',
    description: `Commande ${order.id}`,
    returnUrl: 'https://votre-site.example/retour',
    metadata: { orderId: order.id },
  },
  { idempotencyKey },
);

// Stockez la référence chez vous : c'est elle qui fait foi, pas l'URL de retour du client.
const reference = payment.reference;
order.paymentReference = reference;

// Redirigez votre client ici (hôte vérifié, https obligatoire).
console.log('Lien de paiement :', getTrustedRedirectUrl(payment));

// --- Sandbox uniquement : un paiement simulé ne se résout jamais seul. ---
await passerelle.payments.simulate(reference, { outcome: 'succeeded' });

// Avant de livrer : relire côté serveur et comparer à vos valeurs stockées.
const paid = await passerelle.payments.retrieve(reference);
assertPaid(paid, {
  livemode: false, // sandbox ; true en production
  reference,
  amount: order.total,
  currency: order.currency,
});
console.log('Paiement vérifié, livraison possible :', paid.status);
