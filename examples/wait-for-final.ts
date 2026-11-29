import { PaymentWaitTimeoutError } from '@abecedaire/passerelle-sdk';
import { passerelle } from './lib/client';

const payment = await passerelle.payments.create({
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
});

// Sandbox : on simule la validation du client au bout de 5 secondes.
setTimeout(() => {
  passerelle.payments.simulate(payment.reference, { outcome: 'succeeded' }).catch(console.error);
}, 5000);

try {
  // Préférez les webhooks : waitForFinal sert aux scripts et aux cas sans webhook.
  const final = await passerelle.payments.waitForFinal(payment.reference, { timeoutMs: 60_000 });
  // Un échec est un résultat final : lisez le statut, ne présumez pas du succès.
  console.log('Résultat final :', final.status);
} catch (error) {
  if (error instanceof PaymentWaitTimeoutError) {
    // Ce n'est PAS un échec : le client peut encore payer.
    console.log(`Toujours pending après ${error.polls} vérifications.`);
    console.log('Dernier état lu :', error.lastPayment.status);
  } else {
    throw error;
  }
}
