import { Passerelle } from '@abecedaire/passerelle-sdk';
import { verifyWebhookSignature } from '@abecedaire/passerelle-sdk/webhooks';

export const environment: 'sandbox' | 'production' = new Passerelle({
  apiKey: 'sk_sandbox_example',
}).keyEnvironment;

export const verify = verifyWebhookSignature;
