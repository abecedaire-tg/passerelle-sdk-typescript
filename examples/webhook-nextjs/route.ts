import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';
import type { WebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';
import { getWebhookSecret, passerelle } from '../lib/client';
import { processWebhook } from '../lib/handle-webhook';

export async function POST(request: Request): Promise<Response> {
  // text() donne le corps brut : n'utilisez jamais request.json() ici.
  const rawBody = await request.text();

  let event: WebhookEvent;
  try {
    event = constructWebhookEvent({
      rawBody,
      signature: request.headers.get('x-passerelle-signature'),
      signatureV2: request.headers.get('x-passerelle-signature-v2'),
      timestamp: request.headers.get('x-passerelle-timestamp'),
      requireV2: true,
      secret: getWebhookSecret(),
    });
  } catch {
    return new Response(null, { status: 400 });
  }

  // Sur un hébergement serverless, le traitement doit être placé dans une file durable
  // avant de répondre : le processus peut être gelé dès la réponse envoyée.
  void processWebhook(passerelle, event);
  return new Response(null, { status: 200 });
}
