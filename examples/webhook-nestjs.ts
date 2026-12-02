import 'reflect-metadata';
import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Module,
  Post,
  Req,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Request } from 'express';
import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';
import type { WebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';
import { getWebhookSecret, passerelle } from './lib/client';
import { processWebhook } from './lib/handle-webhook';

@Controller('webhooks')
class WebhooksController {
  @Post('passerelle')
  @HttpCode(200)
  receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-passerelle-signature') signature?: string,
    @Headers('x-passerelle-signature-v2') signatureV2?: string,
    @Headers('x-passerelle-timestamp') timestamp?: string,
  ): void {
    let event: WebhookEvent;
    try {
      event = constructWebhookEvent({
        rawBody: req.rawBody as Buffer, // disponible grâce à { rawBody: true } plus bas
        signature,
        signatureV2,
        timestamp,
        requireV2: true,
        secret: getWebhookSecret(),
      });
    } catch {
      throw new BadRequestException();
    }
    void processWebhook(passerelle, event);
  }
}

@Module({ controllers: [WebhooksController] })
class AppModule {}

// rawBody: true conserve le corps brut en plus du corps parsé.
const app = await NestFactory.create(AppModule, { rawBody: true });
await app.listen(3000);
console.log('Webhooks sur http://localhost:3000/webhooks/passerelle');
