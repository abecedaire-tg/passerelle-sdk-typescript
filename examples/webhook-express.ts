import express from 'express';
import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';
import type { WebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';
import { getWebhookSecret, passerelle } from './lib/client';
import { processWebhook } from './lib/handle-webhook';

const secret = getWebhookSecret();
const app = express();

// express.raw et NON express.json : la signature porte sur le corps brut.
app.post(
  '/webhooks/passerelle',
  express.raw({ type: 'application/json', limit: '256kb' }),
  (req, res) => {
    let event: WebhookEvent;
    try {
      event = constructWebhookEvent({
        rawBody: req.body as Buffer,
        signature: req.get('X-Passerelle-Signature'),
        signatureV2: req.get('X-Passerelle-Signature-V2'),
        timestamp: req.get('X-Passerelle-Timestamp'),
        requireV2: true,
        secret,
      });
    } catch (error) {
      // Signature invalide : on ne traite rien et on ne journalise pas le corps.
      console.warn('Webhook rejeté :', error instanceof Error ? error.message : 'erreur');
      res.sendStatus(400);
      return;
    }

    res.sendStatus(200); // 200 exactement (un 204 compte comme un échec), et vite
    void processWebhook(passerelle, event);
  },
);

app.listen(3000, () => {
  console.log('Webhooks sur http://localhost:3000/webhooks/passerelle');
});
