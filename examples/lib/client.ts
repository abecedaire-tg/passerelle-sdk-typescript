import { Passerelle } from '@abecedaire/passerelle-sdk';

// La clé est lue depuis PASSERELLE_API_KEY. Ici : une clé sandbox.
export const passerelle = new Passerelle({
  appInfo: { name: 'passerelle-examples', version: '0.0.0' },
});

export function getWebhookSecret(): string {
  const secret = process.env.PASSERELLE_WEBHOOK_SECRET;
  if (secret === undefined || secret === '') {
    throw new Error('Définissez PASSERELLE_WEBHOOK_SECRET (voir .env.example).');
  }
  return secret;
}
