import { PermissionDeniedError } from '@abecedaire/passerelle-sdk';
import { passerelle } from './lib/client';

try {
  const subscription = await passerelle.subscriptions.create(
    {
      customerName: 'Jane Doe',
      customerPhone: '+22890123456',
      customerEmail: 'jane.doe@example.com', // requis avec reminders.email
      description: 'Téléphone, paiement en 6 fois',
      installment: { amount: 5000, intervalDays: 30, count: 6 },
      reminders: { email: true },
      metadata: { orderId: 'cmd_42' },
    },
    // Une clé par tentative. Elle change à chaque exécution pour que l'exemple soit rejouable.
    { idempotencyKey: `sub-order-42-${String(Date.now())}` },
  );
  console.log('Souscription :', subscription.reference, subscription.status);

  // Le paiement de la première échéance démarre l'échéancier.
  const first = subscription.installments?.[0]?.payment;
  if (first === undefined || first === null) {
    throw new Error('La première échéance ne porte aucun paiement.');
  }
  console.log('Lien de la première échéance :', first.redirectUrl);

  // Sandbox : on simule le paiement du client, ce qui active la souscription.
  await passerelle.payments.simulate(first, { outcome: 'succeeded' });
  const active = await passerelle.subscriptions.retrieve(subscription.reference);
  console.log('Statut après le paiement de la première échéance :', active.status);

  // Sandbox : rend la prochaine échéance payable tout de suite, sans attendre les dates.
  // Exige une souscription active (première échéance payée), sinon l'API répond 409.
  const advanced = await passerelle.subscriptions.sandboxAdvance(subscription.reference);
  console.log('Prochaine échéance :', advanced.nextInstallment);
} catch (error) {
  if (error instanceof PermissionDeniedError) {
    // Les souscriptions doivent être activées une fois sur le compte, depuis le tableau de
    // bord (menu Souscriptions) ou avec la clé de production :
    //   passerelle.subscriptions.updateSettings({ enabled: true, webhookUrl: '...' })
    // La clé sandbox ne peut pas appeler les réglages.
    console.error(error.message);
  } else {
    throw error;
  }
}
