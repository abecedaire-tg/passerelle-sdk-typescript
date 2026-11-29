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
    { idempotencyKey: 'sub-order-42-attempt-1' },
  );
  console.log('Souscription :', subscription.reference, subscription.status);

  // Le paiement de la première échéance démarre l'échéancier.
  const first = subscription.installments?.[0]?.payment;
  console.log('Lien de la première échéance :', first?.redirectUrl);

  // Sandbox : rend la prochaine échéance payable tout de suite, sans attendre les dates.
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
