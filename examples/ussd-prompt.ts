import { passerelle } from './lib/client';

// Un prompt USSD s'affiche directement sur le téléphone du client, sans lien à ouvrir.
// Au Togo, l'opérateur est déduit du numéro. Hors Togo, `operator` est requis, par exemple :
//   { country: 'BJ', customerPhone: '+22997000000', operator: 'MTN', ... }
const payment = await passerelle.payments.create({
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
  transactionType: 'USSD_PROMPT',
});

console.log('Statut :', payment.status);

// Si le client manque le prompt, le paiement reste pending : redirectUrl mène à une page
// Passerelle qui lui permet de le renvoyer (6 prompts au plus par paiement).
console.log('Page pour renvoyer le prompt :', payment.redirectUrl);

// Sandbox : aucun prompt n'est envoyé, on résout le paiement soi-même.
await passerelle.payments.simulate(payment.reference, { outcome: 'succeeded' });
const final = await passerelle.payments.retrieve(payment.reference);
console.log('Statut final :', final.status, '| isFinal :', final.isFinal);

// Ne codez jamais en dur le délai de relance des prompts : il est fixé par Passerelle et peut
// évoluer. Fiez-vous au webhook ou à isFinal.
