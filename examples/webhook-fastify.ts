import Fastify from 'fastify';
import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';
import type { WebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';
import { getWebhookSecret, passerelle } from './lib/client';
import { processWebhook } from './lib/handle-webhook';

const secret = getWebhookSecret();
const app = Fastify();

// Garder le corps brut (Buffer) : la signature porte dessus. Taille maximale : 256 kB.
app.addContentTypeParser(
  'application/json',
  { parseAs: 'buffer', bodyLimit: 262_144 },
  (_request, body, done) => {
    done(null, body);
  },
);

app.post('/webhooks/passerelle', async (request, reply) => {
  let event: WebhookEvent;
  try {
    event = constructWebhookEvent({
      rawBody: request.body as Buffer,
      signature: request.headers['x-passerelle-signature'] as string | undefined,
      signatureV2: request.headers['x-passerelle-signature-v2'] as string | undefined,
      timestamp: request.headers['x-passerelle-timestamp'] as string | undefined,
      requireV2: true,
      secret,
    });
  } catch {
    return reply.code(400).send();
  }

  void processWebhook(passerelle, event);
  return reply.code(200).send();
});

await app.listen({ port: 3000 });
console.log('Webhooks sur http://localhost:3000/webhooks/passerelle');
