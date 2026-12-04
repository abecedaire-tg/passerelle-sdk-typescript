# @abecedaire/passerelle-sdk

[🇫🇷 Français](./README.md) | 🇬🇧 English

[![npm](https://img.shields.io/npm/v/@abecedaire/passerelle-sdk)](https://www.npmjs.com/package/@abecedaire/passerelle-sdk)
[![CI](https://github.com/abecedaire-tg/passerelle-sdk-typescript/actions/workflows/ci.yml/badge.svg)](https://github.com/abecedaire-tg/passerelle-sdk-typescript/actions/workflows/ci.yml)
[![CodeQL](https://github.com/abecedaire-tg/passerelle-sdk-typescript/actions/workflows/codeql.yml/badge.svg)](https://github.com/abecedaire-tg/passerelle-sdk-typescript/actions/workflows/codeql.yml)
[![node](https://img.shields.io/node/v/@abecedaire/passerelle-sdk)](https://www.npmjs.com/package/@abecedaire/passerelle-sdk)
![dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
[![license](https://img.shields.io/npm/l/@abecedaire/passerelle-sdk)](./LICENSE)

The official TypeScript client for the [Passerelle](https://docs.passerelle.abecedaire.tg) API: accept mobile money and card payments across West Africa with a single API.

```ts
import { Passerelle, getTrustedRedirectUrl } from '@abecedaire/passerelle-sdk';

const passerelle = new Passerelle({ apiKey: process.env.PASSERELLE_API_KEY });

const payment = await passerelle.payments.create({
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
});

res.redirect(getTrustedRedirectUrl(payment)); // your customer pays, that's it
```

## Why this SDK

|                                  |                                                                                                            |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Zero dependencies**            | Nothing but Node.js in your `node_modules`: minimal attack surface for a package that handles payment keys |
| **Node.js 14.18 and above**      | ESM and CJS, TypeScript types included, no forced server upgrade                                           |
| **No double payments**           | A network failure never creates a second payment: retries reuse the same idempotency key                   |
| **Safe webhooks**                | Constant-time signature check, secret rotation, merge rules for out-of-order events                        |
| **Verification before delivery** | `assertPaid` compares status, live mode, reference, amount and currency with what **you** stored           |
| **Protected key**                | Never logged, never in an error, never in `JSON.stringify(client)`                                         |
| **Faithful types**               | Exact nullability, status unions, no API field ever modified or rounded                                    |

> Use this SDK **on the server only**. Your API key is a secret: never put it in a web page, a mobile app or a public repository.

## Installation

```bash
npm install @abecedaire/passerelle-sdk
# or: pnpm add @abecedaire/passerelle-sdk   /   yarn add @abecedaire/passerelle-sdk
```

Node.js **14.18 and above** (18 and above recommended). Two entry points:

| Import                                | Content                                                                |
| ------------------------------------- | ---------------------------------------------------------------------- |
| `@abecedaire/passerelle-sdk`          | Client, types, errors, payment verification helpers                    |
| `@abecedaire/passerelle-sdk/webhooks` | Signature check, event types, merge rules. Never loads the HTTP client |

## I want to...

| I want to                                | Go to                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Accept a first payment                   | [Quick start](#quick-start-in-5-minutes)                                                                    |
| Test without real money                  | [Testing in sandbox](#testing-in-sandbox)                                                                   |
| Receive and verify notifications         | [Webhooks](#webhooks)                                                                                       |
| Never deliver twice or on a fake payment | [Concurrent persistence](#concurrent-persistence) and [Verify before delivering](#verify-before-delivering) |
| Let customers pay in installments        | [Subscriptions](#subscriptions)                                                                             |
| Understand an error                      | [Error handling](#error-handling)                                                                           |
| Go live                                  | [Production checklist](#production-checklist)                                                               |
| Copy a complete example                  | [Runnable examples](#runnable-examples)                                                                     |

## Quick start in 5 minutes

**1. Get your sandbox key** from the dashboard (Settings, Developers) and put it in the environment:

```bash
export PASSERELLE_API_KEY=sk_sandbox_...
```

**2. Create a payment and redirect your customer:**

```ts
import { Passerelle, getTrustedRedirectUrl } from '@abecedaire/passerelle-sdk';

const passerelle = new Passerelle(); // reads PASSERELLE_API_KEY

const payment = await passerelle.payments.create(
  {
    amount: 1000,
    customerName: 'Jane Doe',
    customerPhone: '+22890123456',
    returnUrl: 'https://your-site.example/return',
    metadata: { orderId: 'cmd_42' },
  },
  { idempotencyKey: 'order-42-attempt-1' }, // one key per payment attempt
);

// Store payment.reference on your side, then:
res.redirect(getTrustedRedirectUrl(payment));
```

**3. In sandbox, resolve the payment yourself** (a simulated payment never resolves on its own):

```ts
await passerelle.payments.simulate(payment, { outcome: 'succeeded' });
```

**4. Verify on the server before delivering:**

```ts
import { assertPaid } from '@abecedaire/passerelle-sdk';

const paid = await passerelle.payments.retrieve(payment.reference);
assertPaid(paid, {
  livemode: false, // true in production
  reference: payment.reference,
  amount: 1000, // your stored values, never those of a form
  currency: 'XOF',
});
// Only now: deliver.
```

**5. Plug in webhooks** to be notified without polling the API: see [Webhooks](#webhooks).

## Runnable examples

The [`examples/`](./examples) folder contains complete scripts, all in sandbox:

| Example                                                                                                                                                                                                                            | What it shows                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [`create-payment.ts`](./examples/create-payment.ts)                                                                                                                                                                                | Create, redirect, simulate, verify before delivering |
| [`ussd-prompt.ts`](./examples/ussd-prompt.ts)                                                                                                                                                                                      | USSD prompt without a redirect link                  |
| [`wait-for-final.ts`](./examples/wait-for-final.ts)                                                                                                                                                                                | Wait for the result (scripts, no-webhook cases)      |
| [`subscription.ts`](./examples/subscription.ts)                                                                                                                                                                                    | Installment payments                                 |
| [`list-transactions.ts`](./examples/list-transactions.ts)                                                                                                                                                                          | History and statistics                               |
| [`webhook-express.ts`](./examples/webhook-express.ts), [`webhook-fastify.ts`](./examples/webhook-fastify.ts), [`webhook-nextjs/route.ts`](./examples/webhook-nextjs/route.ts), [`webhook-nestjs.ts`](./examples/webhook-nestjs.ts) | Complete webhooks for each framework                 |
| [`lib/handle-webhook.ts`](./examples/lib/handle-webhook.ts)                                                                                                                                                                        | The reference webhook processing, ready to copy      |

## Contents

1. [Keys: sandbox and production](#keys-sandbox-and-production)
2. [Payments](#payments)
3. [Idempotency](#idempotency)
4. [Webhooks](#webhooks)
5. [Concurrent persistence](#concurrent-persistence)
6. [Subscriptions](#subscriptions)
7. [Transactions, settlements, balance](#transactions-settlements-balance)
8. [Error handling](#error-handling)
9. [Retries, timeouts, rate limit, configuration](#retries-timeouts-rate-limit-configuration)
10. [Testing in sandbox](#testing-in-sandbox)
11. [Residual risks and mitigations](#residual-risks-and-mitigations)
12. [Production checklist](#production-checklist)
13. [Alternative runtimes](#alternative-runtimes)
14. [FAQ](#faq)

## Keys: sandbox and production

**The key** decides whether a payment is real or simulated.

| Prefix        | Environment                                      |
| ------------- | ------------------------------------------------ |
| `sk_sandbox_` | Sandbox: nothing is debited, nothing is credited |
| `sk_`         | Production                                       |
| `sk_test_`    | **Production**                                   |

> **Pitfall**: a `sk_test_` key is a **production** key. Keys created before 2026-09-30 start with `sk_test_` despite their name. Only the `sk_sandbox_` prefix designates the sandbox.

`passerelle.keyEnvironment` returns `'sandbox'` or `'production'`. The SDK never exposes the key itself: `JSON.stringify(client)` and `util.inspect(client)` show only its prefix and at most 4 characters.

Use the sandbox key in development and CI, and the production key only on your production server.

## Payments

> **`returnUrl` is not proof of payment.** A customer landing on this page, or any parameter in the URL, proves nothing: they can be forged. On return, re-read the payment with `payments.retrieve()` using the `reference` **stored on your side** (session, order), never a value read from the URL. Do not deliver on that basis alone.

### Payment link

```ts
const payment = await passerelle.payments.create({
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
});
```

- The **country is inferred** from `customerPhone`, which must therefore include the dialing code (`+228...`). Pass `country` to skip any inference.
- `paymentMethod`: `MOBILE_MONEY` (default), `CARD` or `ALL`.
- `amount`: strictly positive, at most 2 decimals. Compute it **server-side**, never from a form.
- `metadata` and `description` are returned everywhere (responses, webhooks, `rawRequestPayload` of the transaction detail) and `description` is shown to the customer. Put no secrets or unnecessary personal data in them: prefer an opaque order identifier.

### USSD prompt

```ts
const payment = await passerelle.payments.create({
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
  transactionType: 'USSD_PROMPT',
  operator: 'T-Money', // optional: the API infers it from the number
});
```

- Mobile money only: `USSD_PROMPT` with `CARD` or `ALL` is rejected before sending.
- At most 6 prompts per payment. The retry delay is set by Passerelle and may change: do not hard-code it, rely on the webhook or on `isFinal`.
- `redirectUrl` leads to the Passerelle page that lets the customer resend the prompt.

### Guinea-Conakry (GNF)

`currency: 'GNF'` is only accepted for a customer in Guinea-Conakry (`country: 'GN'`). The amount is converted to XOF by the API: always compare `amount` and `currency` (your request) and never recompute `amountXOF`, the exchange rate belongs to the API.

### Waiting for the result

```ts
const final = await passerelle.payments.waitForFinal(payment.reference, {
  timeoutMs: 120_000,
});
if (final.status === 'succeeded') {
  // ...
}
```

Prefer webhooks. `waitForFinal` is meant for scripts and cases without webhooks. The interval is progressive (3 s, then x1.5, capped at 30 s) and cannot go below 2 s. On timeout, `PaymentWaitTimeoutError` is thrown: it is **not** a failure, the payment is still `pending` and `error.lastPayment` holds the last state read.

### Verify before delivering

```ts
import { assertPaid } from '@abecedaire/passerelle-sdk';

const payment = await passerelle.payments.retrieve(order.paymentReference);
assertPaid(payment, {
  livemode: true, // required: sandbox webhooks hit the same address
  reference: order.paymentReference,
  amount: order.total, // values stored on your side
  currency: order.currency,
});
// Only now: deliver.
```

`assertPaid` throws a `PaymentVerificationError` listing **all** mismatches (status, `isFinal`, `livemode`, reference, amount, currency). No tolerance, no rounding. `isLivePaid(payment)` and `assertLivePaid(payment, expected)` are shortcuts for `livemode: true`.

## Idempotency

An idempotency key prevents a request resent after a network failure from creating a second payment. It applies to `payments.create` and `subscriptions.create`. Passerelle announces a 24-hour retention: do not rely on any exact duration, and persist the payment reference as well as the key.

```ts
await passerelle.payments.create(params, { idempotencyKey: 'order-42-attempt-1' });
```

If you do not provide one, the SDK generates one (`sdk_<uuid>`), **once per call**, and reuses it on each internal retry. It can be disabled with `autoIdempotency: false`.

Rules to follow:

- **One payment attempt = one key.** Use the same key for each technical resend of that attempt (network failure, timeout).
- **Pitfall: do not use "one order = one key".** If the first payment of an order fails and the customer tries again, reusing the same key within 24 h returns the original (failed) payment instead of creating a new one. Recommended format: `order-<id>-attempt-<n>`, where `n` only increases once the previous attempt is **final and unsuccessful**.
- **Persist the key in your database before the call.** The automatic key only protects against the SDK's internal retries, not against a crash or restart of your process between sending and receiving the response.
- A replayed response describes the payment **as it was at creation** (often `pending`). For the current state, use `retrieve`. `meta.idempotentReplayed` flags a replay.
- `409`: `IdempotencyConflictError`. Either the content differs (integration bug: new request, new key), or the first request is still in progress (wait a few seconds, same key). The API does not distinguish them with a code, so the SDK never retries automatically.

### Unknown result after a network failure

When a write fails at the network level, `PasserelleConnectionError.requestOutcome` is:

- `'not_sent'`: the failure is guaranteed to precede sending (DNS, connection refused, TLS). Resending is safe.
- `'unknown'`: timeout, `ECONNRESET`, cut while reading. The API may have processed the request.

For a creation with `'unknown'`: **never** start a new attempt with a new key. Resend the same request with the **same key** within 24 h. For other writes (`cancel`, `environment.update`, `simulate`...), re-read the state before any new action.

## Webhooks

Passerelle sends a `POST` to your URL when a payment leaves the `pending` state. **Always** verify the signature:

```ts
import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';

const event = constructWebhookEvent({
  rawBody: req.body, // RAW body, never a parsed object
  signature: req.get('X-Passerelle-Signature'), // "sha256=<hex>", body only
  signatureV2: req.get('X-Passerelle-Signature-V2'), // "sha256=<hex>", timestamped
  timestamp: req.get('X-Passerelle-Timestamp'), // Unix seconds
  requireV2: true, // require the timestamped signature
  secret: process.env.PASSERELLE_WEBHOOK_SECRET,
});
```

- The secret is in the dashboard or in `GET /merchants/me` (`webhookSigningSecret`). Never log it.
- The v2 signature covers `<timestamp>.<body>`: the SDK rejects a webhook whose timestamp is more than 300 s away from your server clock (`toleranceSeconds`, 0 to disable that check). Always pass `requireV2: true`: without it, stripping the v2 header falls back to the v1 signature, which cannot detect a replay. Inside the tolerance window a replay is still possible: process webhooks idempotently.
- `secret` accepts an array: useful for **rotation** without downtime (`[new, old]`).
- The comparison is constant-time. If the body is already parsed, the error points you to `express.raw`.
- Without a configured signature, no verification is possible. `parseUnverifiedWebhook` exists for local development and emits a warning in production: do not use it in production.

The four examples below are complete and runnable in [`examples/`](./examples), with the reference processing in [`examples/lib/handle-webhook.ts`](./examples/lib/handle-webhook.ts). The snippets below omit `signatureV2`, `timestamp` and `requireV2` for brevity: the files in `examples/` pass them.

### Express

```ts
import express from 'express';
import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';

const app = express();

// express.raw, not express.json: the signature covers the raw body.
app.post(
  '/webhooks/passerelle',
  express.raw({ type: 'application/json', limit: '256kb' }),
  (req, res) => {
    try {
      const event = constructWebhookEvent({
        rawBody: req.body as Buffer,
        signature: req.get('X-Passerelle-Signature'),
        secret: process.env.PASSERELLE_WEBHOOK_SECRET as string,
      });
      res.sendStatus(200);
      void handle(event); // asynchronous, idempotent processing
    } catch {
      res.sendStatus(400);
    }
  },
);
```

### Fastify

```ts
import Fastify from 'fastify';
import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';

const app = Fastify();
app.addContentTypeParser(
  'application/json',
  { parseAs: 'buffer', bodyLimit: 262_144 },
  (_req, body, done) => {
    done(null, body);
  },
);

app.post('/webhooks/passerelle', async (request, reply) => {
  try {
    const event = constructWebhookEvent({
      rawBody: request.body as Buffer,
      signature: request.headers['x-passerelle-signature'] as string | undefined,
      secret: process.env.PASSERELLE_WEBHOOK_SECRET as string,
    });
    void handle(event);
    return await reply.code(200).send();
  } catch {
    return reply.code(400).send();
  }
});
```

### Next.js (App Router)

```ts
// app/api/webhooks/passerelle/route.ts
import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';

export async function POST(req: Request): Promise<Response> {
  const rawBody = await req.text(); // raw body
  try {
    const event = constructWebhookEvent({
      rawBody,
      signature: req.headers.get('x-passerelle-signature'),
      secret: process.env.PASSERELLE_WEBHOOK_SECRET as string,
    });
    void handle(event);
    return new Response(null, { status: 200 });
  } catch {
    return new Response(null, { status: 400 });
  }
}
```

### NestJS

```ts
// main.ts
const app = await NestFactory.create(AppModule, { rawBody: true });

// controller
@Post('webhooks/passerelle')
@HttpCode(200)
receive(@Req() req: RawBodyRequest<Request>, @Headers('x-passerelle-signature') signature?: string) {
  const event = constructWebhookEvent({
    rawBody: req.rawBody as Buffer,
    signature,
    secret: process.env.PASSERELLE_WEBHOOK_SECRET as string,
  });
  void this.service.handle(event);
}
```

### Webhook processing recipe

Follow exactly this sequence:

1. Read the **raw** body with a **maximum size** (256 kB) before any processing.
2. `constructWebhookEvent()`. On failure: reply `400`, process nothing, log **without the body**.
3. Check that `livemode` matches your server's environment. On mismatch, reply `200`, ignore and log: sandbox webhooks hit the same address as production ones.
4. Find the order by `reference` in **your** database. If unknown: `200`, ignore, raise an alert.
5. Apply the update with a **conditional update** (see [Concurrent persistence](#concurrent-persistence)).
6. Reply `200` quickly. Passerelle attempts delivery up to 3 times. Only **exactly HTTP 200** counts as success (a `204` is counted as a failure). Afterwards, catch up with `payments.retrieve()`.
7. Side effects asynchronous and idempotent. Before any delivery of value: `payments.retrieve()` then `assertPaid()` with the expected values **stored on your side**.

```ts
import { isPaymentWebhook, isSubscriptionEvent } from '@abecedaire/passerelle-sdk/webhooks';

async function handle(event: WebhookEvent): Promise<void> {
  if (isSubscriptionEvent(event)) {
    // Subscription events: separate URL, same secret.
    return;
  }
  if (!isPaymentWebhook(event)) return;
  if (event.livemode !== IS_PRODUCTION) return; // step 3
  // ... steps 4 to 7
}
```

### Semantics to know

- **The last status received wins.** According to Passerelle's documentation, a `succeeded` can arrive after a `failed` or an `expired` (late confirmation from an operator), never the reverse. The SDK treats `succeeded` as terminal in every case.
- `paymentMethod` can be `null` in an authentic webhook (payment created with `ALL`): never require it to be non-null.
- The v1 signature covers the body only and cannot detect a replay. The v2 signature covers the timestamp (see above). Inside the tolerance window, process webhooks idempotently.
- The body is the Payment object without an envelope, never `pending`. Never require the absence of unknown fields: new fields may appear without notice.

## Concurrent persistence

The status of a single payment reaches you through several channels (`create` response, `retrieve`, `waitForFinal`, webhooks delivered several times, a late webhook), in any order and sometimes simultaneously. Two tools work together.

### 1. Decide: `shouldApplyPaymentUpdate`

```ts
import { shouldApplyPaymentUpdate } from '@abecedaire/passerelle-sdk/webhooks';

const decision = shouldApplyPaymentUpdate(stored, event);
// { apply: boolean, reason: 'initial' | 'terminal' | 'late_success' | 'regression' | 'newer' | 'stale' }

if (decision.reason === 'late_success') {
  // The payment succeeded AFTER being seen as failed or expired:
  // the order may have been cancelled or retried in the meantime.
  alertOps(event.reference);
}
```

Rules, in order: no state (`initial`), `succeeded` is terminal, a success is applied even with an older `updatedAt` (`late_success` after a failure or expiry), a lower-ranked state never replaces a higher-ranked one (`regression`), otherwise the API's `updatedAt` decides between two states of the same rank (`newer` or `stale`). Ranks: `pending` < `failed` and `expired` < `succeeded`. Only API information is used, never your clock. When in doubt, the arbiter is `payments.retrieve()`. `shouldApplySubscriptionUpdate` does the same for subscriptions (`completed` and `cancelled` are terminal).

### 2. Apply: atomic conditional update

The function is pure: it **does not solve concurrency in your database**. Never write with an in-memory read-modify-write. Use a conditional update:

```sql
UPDATE payments
   SET status = $1::text, api_updated_at = $2
 WHERE reference = $3
   AND status <> 'succeeded'                          -- succeeded never changes
   AND (
     CASE $1::text WHEN 'succeeded' THEN 2 WHEN 'pending' THEN 0 ELSE 1 END
       > CASE status WHEN 'succeeded' THEN 2 WHEN 'pending' THEN 0 ELSE 1 END
     OR (
       CASE $1::text WHEN 'succeeded' THEN 2 WHEN 'pending' THEN 0 ELSE 1 END
         = CASE status WHEN 'succeeded' THEN 2 WHEN 'pending' THEN 0 ELSE 1 END
       AND (api_updated_at IS NULL OR api_updated_at < $2)
     )
   );
-- 0 rows updated: stale event or duplicate, nothing to do.
```

Then make the **business action** idempotent, not only the event:

```sql
-- Unique constraint: an order can only be delivered once.
CREATE TABLE fulfillments (
  order_id   TEXT PRIMARY KEY,
  payment_reference TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Insert BEFORE the side effect. If the insert fails, delivery already happened.
INSERT INTO fulfillments (order_id, payment_reference) VALUES ($1, $2);
```

Side effects (delivery, activation, receipt) come **after** persistence, preferably in an asynchronous queue, and are themselves idempotent.

### Several attempts for the same order

Before creating attempt `n+1`, check with `retrieve()` (not your local state) that attempt `n` is `isFinal` and not `succeeded`. Keep **all** attempts of an order and raise an alert if more than one is `succeeded` (see [Residual risks](#residual-risks-and-mitigations)). The SDK deliberately provides no helper that cancels, replaces or automatically retries an attempt.

## Subscriptions

A subscription lets a customer pay in installments. **Nothing is charged automatically**: at each due date, the customer validates their own payment.

```ts
// 1. Enable once on the account (otherwise POST /subscriptions returns 403).
await passerelle.subscriptions.updateSettings({
  enabled: true,
  webhookUrl: 'https://your-site.example/webhooks/passerelle-subscriptions',
});

// 2. Create.
const subscription = await passerelle.subscriptions.create(
  {
    customerName: 'Jane Doe',
    customerPhone: '+22890123456',
    customerEmail: 'jane.doe@example.com', // required with reminders.email
    description: 'Phone, paid in 6 installments',
    installment: { amount: 5000, intervalDays: 30, count: 6 },
    reminders: { email: true },
  },
  { idempotencyKey: 'sub-order-42-attempt-1' },
);

// 3. Redirect the customer to the first installment's link.
const first = subscription.installments?.[0]?.payment;
```

- **Paying the first installment starts the schedule**; until then the subscription stays `pending`.
- `installment.intervalDays`: 1 to 365. `installment.count`: 1 to 120.
- `requestInstallmentPayment(reference, sequence)`: pay early or get a new link. Only the next unpaid installment is payable (`409` otherwise).
- `cancel(reference)`: unpaid installments will no longer be requested, paid ones are not refunded.
- `list()` filters `status` in **UPPERCASE** (`'ACTIVE'`), while the Subscription object returns lowercase (`'active'`).
- `subscription.*` events arrive at a **separate address** from payments, with the same secret.
- Paying the first installment is announced by `subscription.activated` (not `subscription.installment_paid`); the following ones by `subscription.installment_paid`.

## Transactions, settlements, balance

These routes require the **production key**.

```ts
// All pages, loaded on demand.
for await (const tx of passerelle.transactions.list({ status: 'SUCCEEDED', from: '2026-11-01' })) {
  console.log(tx.reference, tx.amount); // amount is a string: "1000.00"
}

const page = await passerelle.transactions.list({ limit: 100 });
page.data;
page.total;
page.hasNextPage();
await page.getNextPage();

const stats = await passerelle.transactions.stats({ environment: 'production' });
const settlements = await passerelle.settlements.list({ status: 'PAID' });
const balance = await passerelle.merchants.retrieveBalance();
```

- **Amounts are strings** (`"9800.00"`) for transactions and settlements: never convert them to `number`, you would lose precision.
- `/transactions` statuses are in **UPPERCASE**, the Payment object's in lowercase. The SDK does not normalize them.
- `balance.amount` is real money. `balance.sandboxAmount` is purely indicative.
- Settlements are read-only: the API can neither trigger nor confirm them.
- `transactions.retrieve()` contains the raw payloads exchanged with the payment partner. The SDK never logs them, do the same.

## Error handling

All errors extend `PasserelleError`, with a reliable `instanceof` in both ESM and CJS. For HTTP errors, test on `error.code`, never on the message text.

| Class                                        | Case                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| `PasserelleConfigError`                      | Invalid configuration (missing key, non-https `baseUrl`...)                          |
| `PasserelleValidationError`                  | Client-side validation: nothing was sent (`issues` lists the fields)                 |
| `PasserelleConnectionError`                  | Network. Read `requestOutcome` (`'not_sent'` or `'unknown'`)                         |
| `PasserelleTimeoutError`                     | Timeout, result always `'unknown'`                                                   |
| `PasserelleAbortError`                       | Cancelled by your `AbortSignal`                                                      |
| `PaymentWaitTimeoutError`                    | `waitForFinal`: payment still `pending`, not a failure                               |
| `PaymentVerificationError`                   | `assertPaid`: lists all mismatches, do not deliver                                   |
| `UntrustedRedirectError`                     | `getTrustedRedirectUrl`: unexpected host, non-https protocol or null URL             |
| `BadRequestError`                            | 400                                                                                  |
| `AuthenticationError`                        | 401                                                                                  |
| `PermissionDeniedError`                      | 403 (suspended account, sandbox key on a forbidden route, subscriptions not enabled) |
| `NotFoundError`                              | 404                                                                                  |
| `ConflictError` / `IdempotencyConflictError` | 409                                                                                  |
| `RateLimitError`                             | 429 (`retryAfterMs`)                                                                 |
| `NoGatewayAvailableError`                    | 503 on a creation: no eligible payment partner succeeded                             |
| `InternalServerError`                        | 5xx                                                                                  |
| `WebhookSignatureVerificationError`          | Invalid signature or body (`reason`)                                                 |

```ts
import {
  NoGatewayAvailableError,
  PasserelleConnectionError,
  PasserelleValidationError,
} from '@abecedaire/passerelle-sdk';

try {
  await passerelle.payments.create(params, { idempotencyKey });
} catch (error) {
  if (error instanceof PasserelleValidationError) {
    // Nothing was sent: fix the request.
  } else if (error instanceof PasserelleConnectionError && error.requestOutcome === 'unknown') {
    // Maybe created: resend with THE SAME key, never a new one.
  } else if (error instanceof NoGatewayAvailableError) {
    // No partner available: retrying later is safe with the same key.
  } else {
    throw error;
  }
}
```

Errors and logs never contain the API key, the webhook secret, or unmasked customer data (phone and email are masked).

## Retries, timeouts, rate limit, configuration

| Request                                                                                                | Automatic retry                                                   |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `GET`                                                                                                  | Yes                                                               |
| `POST /payments`, `POST /subscriptions`                                                                | Yes, **only with an idempotency key** (the same on every attempt) |
| Other writes (`cancel`, `simulate`, `sandboxAdvance`, OTP, environment, installment payment, settings) | No, unless `{ retry: true }`                                      |

Retried on: network error, timeout, `429` (per `Retry-After`, capped at 60 s), `500`, `502`, `503`, `504`. Never on `400`, `401`, `403`, `404`, `409`, `422`. Exponential backoff with jitter (500 ms base, 8 s cap).

```ts
const passerelle = new Passerelle({
  apiKey: process.env.PASSERELLE_API_KEY,
  baseUrl: 'https://api.passerelle.abecedaire.tg', // https required
  timeoutMs: 60_000, // per attempt
  maxRetries: 2, // 0 to 10
  autoIdempotency: true,
  validation: true, // false: let the server decide
  fetch: customFetch, // injection (tests, edge, proxy)
  logger: myLogger, // compatible with console, pino, winston
  logLevel: 'warn', // 'debug' | 'info' | 'warn' | 'error' | 'off'
  onWarning: (w) => {}, // API and SDK warnings
  onRequest: (info) => {}, // metrics, OpenTelemetry
  onResponse: (info) => {},
  appInfo: { name: 'my-shop', version: '1.2.0' },
  trustedRedirectHosts: ['passerelle.abecedaire.tg'],
});
```

Per-call options: `idempotencyKey`, `timeoutMs`, `maxRetries`, `retry`, `validation`, `signal`, `headers`. `passerelle.withOptions({...})` returns a **new** client, the original is unchanged.

Every method returns an `APIPromise`:

```ts
const payment = await passerelle.payments.create(params);
const { data, meta } = await passerelle.payments.create(params).withResponse();
// meta: status, requestId, idempotencyKey, idempotentReplayed, warnings, rateLimit, attempts, headers
```

The `Passerelle-Warning` header (deprecated `sandbox: true` field, production key on a sandbox account) is exposed in `meta.warnings` and passed to `onWarning`. Without `onWarning`, each distinct message is logged only once per process.

Client-side validations only block invariants written in the documentation (amount, dialing code, forbidden combinations, bounds). The server remains the source of truth. `validation: false` disables them.

## Testing in sandbox

- Use your `sk_sandbox_...` key: every payment created with it is simulated, before and after you go live.
- **A sandbox `pending` payment never resolves on its own.** Resolve it:

```ts
await passerelle.payments.simulate(payment, { outcome: 'succeeded' });
// 'succeeded' | 'failed' | 'expired'
```

- For a subscription: `passerelle.subscriptions.sandboxAdvance(reference)` makes the next installment payable right away.
- `simulate` works on the payment's 14-digit **code** (not its `reference`) and does not send your API key: the route does not ask for one. It only works on a `pending` sandbox payment, 20 calls per minute, and its response is not a Payment object. `sandboxAdvance` requires a sandbox key, unless `{ allowProductionKey: true }` (account still in sandbox with its production key).
- Sandbox webhooks go to the same address as production ones: check `livemode`.
- The `sandbox: true` parameter is deprecated: use the sandbox key.

## Residual risks and mitigations

The SDK cannot remove these risks, it names them.

| Risk                            | Origin                                                                                                         | Merchant-side mitigation                                                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Double payment of an order      | Late success of an old attempt while a new one also succeeded. There is no refund API nor payment cancellation | One key per attempt, check with `retrieve()` before any new attempt, keep all attempts, alert if more than one is `succeeded`, manual handling         |
| Replay of an old valid webhook  | v1 signature without timestamp                                                                                 | v2 signature with `requireV2: true` (rejected beyond 300 s), then conditional update, idempotent delivery, re-read with `retrieve()` before delivering |
| Payment not found after 24 h    | No search by idempotency key or `metadata`                                                                     | Persist the key and the reference before and after the call                                                                                            |
| Delivery on a simulated payment | Sandbox webhooks at the same address                                                                           | Check `livemode` (`assertPaid`)                                                                                                                        |
| Delivery on a browser return    | Forgeable `returnUrl`                                                                                          | Only deliver on a status re-read server-side                                                                                                           |
| Redirect to a fraudulent page   | Response tampered by an intermediary                                                                           | `getTrustedRedirectUrl` (host allow-list, https)                                                                                                       |

## Production checklist

- [ ] The production key is in an environment variable, never in code or in a repository.
- [ ] Development and CI environments use the **sandbox** key.
- [ ] No key is exposed to a browser or a mobile app.
- [ ] Webhook signing is enabled and verified with `constructWebhookEvent` on the **raw** body.
- [ ] The handler checks `livemode`, finds the order in your database and replies `200` quickly.
- [ ] Webhook processing is idempotent (conditional update, unique constraint on delivery).
- [ ] Before delivering: `payments.retrieve()` then `assertPaid()` with amount, currency and reference **stored on your side**.
- [ ] The amount is computed server-side, never taken from a form or a URL.
- [ ] `returnUrl` is never treated as proof of payment.
- [ ] One idempotency key **per attempt** is persisted before the call (`order-<id>-attempt-<n>`).
- [ ] `requestOutcome: 'unknown'` is handled by resending with the **same** key.
- [ ] `redirectUrl` goes through `getTrustedRedirectUrl`.
- [ ] All attempts of an order are kept and an alert flags several `succeeded`.
- [ ] Warnings (`onWarning`) are visible in your logs or monitoring.
- [ ] No secret or unnecessary personal data in `metadata` and `description`.

## Alternative runtimes

Bun, Deno and edge runtimes work by injecting `fetch` (best-effort support, not guaranteed in v1):

```ts
const passerelle = new Passerelle({ apiKey, fetch: globalThis.fetch });
```

Signature verification (`/webhooks`) uses `node:crypto`: it is not available on runtimes without that module.

Out of the SDK's scope: the MCP server (`POST /mcp`), intended for AI agents, routing preferences (dashboard), the payment QR code (not yet available), sign-up (`start-collecting`, which durably changes the account: use the dashboard) and settlement webhooks (`payoutWebhookUrl`), whose schema is not described by the documentation.

## FAQ

**Why no phone number library?**
The Passerelle API already infers the country from the number and, in Togo, the operator from the prefix. A second validation in the SDK, based on other metadata, would sooner or later diverge from the server and reject numbers the API accepts (portability, new ranges). Such a library would also add a dependency, and every security update would depend on our release cadence. The SDK therefore performs a single check: without `country`, `customerPhone` must start with `+` (international dialing code), to catch a forgotten dialing code before the network call. It does not validate that the number exists. If you want rich validation in your form, add it in your application.

**Why is my `customerPhone` rejected before sending?**
Without `country`, the international dialing code is required (`+22890123456`). Pass `country: 'TG'` for a local number.

**Can I use the SDK in a front-end application?**
No. The SDK refuses to initialize in a browser. Create the payment on your server and redirect the customer to `redirectUrl`. `dangerouslyAllowBrowser: true` exists, but the key would be readable by every visitor.

**Why does `waitForFinal` throw while my payment has not failed?**
`PaymentWaitTimeoutError` means the payment was still `pending` at the deadline. The customer can still pay: re-read it with `retrieve()` or wait for its webhook.

**Can a `failed` payment become `succeeded`?**
According to Passerelle's documentation, rarely: if an operator confirms afterwards, a second `succeeded` webhook arrives for the same reference. This case cannot be reproduced in sandbox (a resolved transaction can no longer be simulated). The SDK does not depend on it: `succeeded` is terminal and `shouldApplyPaymentUpdate` flags it as `late_success`.

**How does the SDK handle behaviors that cannot be observed?**
It does not depend on them: see [docs/adr/0002-comportements-non-observables.md](./docs/adr/0002-comportements-non-observables.md).

## Contributing and security

- Contribution guide: [CONTRIBUTING.md](./CONTRIBUTING.md)
- Security vulnerability: [SECURITY.md](./SECURITY.md)
- Release history: [CHANGELOG.md](./CHANGELOG.md)

## License

MIT
