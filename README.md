# @abecedaire/passerelle-sdk

🇫🇷 Français | [🇬🇧 English](./README.en.md)

[![npm](https://img.shields.io/npm/v/@abecedaire/passerelle-sdk)](https://www.npmjs.com/package/@abecedaire/passerelle-sdk)
[![CI](https://github.com/abecedaire-tg/passerelle-sdk-typescript/actions/workflows/ci.yml/badge.svg)](https://github.com/abecedaire-tg/passerelle-sdk-typescript/actions/workflows/ci.yml)
[![CodeQL](https://github.com/abecedaire-tg/passerelle-sdk-typescript/actions/workflows/codeql.yml/badge.svg)](https://github.com/abecedaire-tg/passerelle-sdk-typescript/actions/workflows/codeql.yml)
[![node](https://img.shields.io/node/v/@abecedaire/passerelle-sdk)](https://www.npmjs.com/package/@abecedaire/passerelle-sdk)
![dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
[![license](https://img.shields.io/npm/l/@abecedaire/passerelle-sdk)](./LICENSE)

Le client TypeScript officiel de l'API [Passerelle](https://docs.passerelle.abecedaire.tg) : encaissez par mobile money et carte en Afrique de l'Ouest avec une seule API.

```ts
import { Passerelle, getTrustedRedirectUrl } from '@abecedaire/passerelle-sdk';

const passerelle = new Passerelle({ apiKey: process.env.PASSERELLE_API_KEY });

const payment = await passerelle.payments.create({
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
});

res.redirect(getTrustedRedirectUrl(payment)); // votre client paie, c'est tout
```

## Pourquoi ce SDK

|                                  |                                                                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Zéro dépendance**              | Rien d'autre que Node.js dans votre `node_modules` : surface d'attaque minimale pour un paquet qui manipule des clés de paiement |
| **Node.js 14.18 et plus**        | ESM et CJS, types TypeScript inclus, aucune mise à jour forcée de votre serveur                                                  |
| **Pas de double paiement**       | Une coupure réseau ne crée jamais un second paiement : les retries réutilisent la même clé d'idempotence                         |
| **Webhooks sûrs**                | Signature vérifiée en temps constant, rotation de secrets, règles de fusion pour les événements en désordre                      |
| **Vérification avant livraison** | `assertPaid` compare statut, mode réel, référence, montant et devise à ce que **vous** avez stocké                               |
| **Clé protégée**                 | Jamais journalisée, jamais dans une erreur, jamais dans `JSON.stringify(client)`                                                 |
| **Types fidèles**                | Nullabilité exacte, unions sur le statut, aucun champ de l'API modifié ou arrondi                                                |

> Ce SDK s'utilise **côté serveur uniquement**. Votre clé API est secrète : ne la placez jamais dans une page web, une application mobile ou un dépôt public.

## Installation

```bash
npm install @abecedaire/passerelle-sdk
# ou : pnpm add @abecedaire/passerelle-sdk   /   yarn add @abecedaire/passerelle-sdk
```

Node.js **14.18 et plus** (18 et plus recommandé). Deux points d'entrée :

| Import                                | Contenu                                                                          |
| ------------------------------------- | -------------------------------------------------------------------------------- |
| `@abecedaire/passerelle-sdk`          | Client, types, erreurs, helpers de vérification de paiement                      |
| `@abecedaire/passerelle-sdk/webhooks` | Signature, types d'événements, règles de fusion. Ne charge jamais le client HTTP |

## Je veux...

| Je veux                                            | Aller à                                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Encaisser un premier paiement                      | [Démarrage en 5 minutes](#démarrage-en-5-minutes)                                                            |
| Tester sans argent réel                            | [Tester en sandbox](#tester-en-sandbox)                                                                      |
| Recevoir et vérifier les notifications             | [Webhooks](#webhooks)                                                                                        |
| Ne jamais livrer deux fois ni sur un faux paiement | [Persistance concurrente](#persistance-concurrente) et [Vérifier avant de livrer](#vérifier-avant-de-livrer) |
| Faire payer en plusieurs fois                      | [Souscriptions](#souscriptions)                                                                              |
| Comprendre une erreur                              | [Gestion des erreurs](#gestion-des-erreurs)                                                                  |
| Passer en production                               | [Checklist de mise en production](#checklist-de-mise-en-production)                                          |
| Copier un exemple complet                          | [Exemples exécutables](#exemples-exécutables)                                                                |

## Démarrage en 5 minutes

**1. Récupérez votre clé sandbox** dans le tableau de bord (Paramètres, Développeurs) et mettez-la dans l'environnement :

```bash
export PASSERELLE_API_KEY=sk_sandbox_...
```

**2. Créez un paiement et redirigez votre client :**

```ts
import { Passerelle, getTrustedRedirectUrl } from '@abecedaire/passerelle-sdk';

const passerelle = new Passerelle(); // lit PASSERELLE_API_KEY

const payment = await passerelle.payments.create(
  {
    amount: 1000,
    customerName: 'Jane Doe',
    customerPhone: '+22890123456',
    returnUrl: 'https://votre-site.example/retour',
    metadata: { orderId: 'cmd_42' },
  },
  { idempotencyKey: 'order-42-attempt-1' }, // une clé par tentative de paiement
);

// Stockez payment.reference chez vous, puis :
res.redirect(getTrustedRedirectUrl(payment));
```

**3. En sandbox, résolvez le paiement vous-même** (un paiement simulé ne se résout jamais seul) :

```ts
await passerelle.payments.simulate(payment, { outcome: 'succeeded' });
```

**4. Vérifiez côté serveur avant de livrer :**

```ts
import { assertPaid } from '@abecedaire/passerelle-sdk';

const paid = await passerelle.payments.retrieve(payment.reference);
assertPaid(paid, {
  livemode: false, // true en production
  reference: payment.reference,
  amount: 1000, // vos valeurs stockées, jamais celles d'un formulaire
  currency: 'XOF',
});
// Ici seulement : livrer.
```

**5. Branchez les webhooks** pour être notifié sans interroger l'API : voir [Webhooks](#webhooks).

## Exemples exécutables

Le dossier [`examples/`](./examples) contient des scripts complets, tous en sandbox :

| Exemple                                                                                                                                                                                                                            | Ce qu'il montre                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| [`create-payment.ts`](./examples/create-payment.ts)                                                                                                                                                                                | Création, redirection, simulation, vérification avant livraison |
| [`ussd-prompt.ts`](./examples/ussd-prompt.ts)                                                                                                                                                                                      | Prompt USSD sans lien de redirection                            |
| [`wait-for-final.ts`](./examples/wait-for-final.ts)                                                                                                                                                                                | Attendre le résultat (scripts, cas sans webhook)                |
| [`subscription.ts`](./examples/subscription.ts)                                                                                                                                                                                    | Paiement échelonné                                              |
| [`list-transactions.ts`](./examples/list-transactions.ts)                                                                                                                                                                          | Historique et statistiques                                      |
| [`webhook-express.ts`](./examples/webhook-express.ts), [`webhook-fastify.ts`](./examples/webhook-fastify.ts), [`webhook-nextjs/route.ts`](./examples/webhook-nextjs/route.ts), [`webhook-nestjs.ts`](./examples/webhook-nestjs.ts) | Webhooks complets pour chaque framework                         |
| [`lib/handle-webhook.ts`](./examples/lib/handle-webhook.ts)                                                                                                                                                                        | Le traitement de référence d'un webhook, à copier               |

## Sommaire

1. [Clés : sandbox et production](#clés--sandbox-et-production)
2. [Paiements](#paiements)
3. [Idempotence](#idempotence)
4. [Webhooks](#webhooks)
5. [Persistance concurrente](#persistance-concurrente)
6. [Souscriptions](#souscriptions)
7. [Transactions, règlements, solde](#transactions-règlements-solde)
8. [Gestion des erreurs](#gestion-des-erreurs)
9. [Retries, timeouts, rate limit, configuration](#retries-timeouts-rate-limit-configuration)
10. [Tester en sandbox](#tester-en-sandbox)
11. [Risques résiduels et parades](#risques-résiduels-et-parades)
12. [Checklist de mise en production](#checklist-de-mise-en-production)
13. [Runtimes alternatifs](#runtimes-alternatifs)
14. [FAQ](#faq)

## Clés : sandbox et production

C'est **la clé** qui décide si un paiement est réel ou simulé.

| Préfixe       | Environnement                                   |
| ------------- | ----------------------------------------------- |
| `sk_sandbox_` | Sandbox : rien n'est débité, rien n'est crédité |
| `sk_`         | Production                                      |
| `sk_test_`    | **Production**                                  |

> **Piège** : une clé `sk_test_` est une clé de **production**. Les clés créées avant le 30/09/2026 commencent par `sk_test_` malgré leur nom. Seul le préfixe `sk_sandbox_` désigne la sandbox.

`passerelle.keyEnvironment` renvoie `'sandbox'` ou `'production'`. Le SDK n'expose jamais la clé elle-même : `JSON.stringify(client)` et `util.inspect(client)` n'en montrent que le préfixe et 4 caractères au plus.

Utilisez la clé sandbox en développement et en CI, la clé de production uniquement sur votre serveur de production.

## Paiements

> **`returnUrl` n'est pas une preuve de paiement.** Un client qui revient sur cette page, ou les paramètres présents dans l'URL, ne prouvent rien : ils sont forgeables. Au retour, relisez le paiement avec `payments.retrieve()` à partir de la `reference` **stockée chez vous** (session, commande), jamais d'une valeur lue dans l'URL. Ne livrez pas sur cette seule base.

### Lien de paiement

```ts
const payment = await passerelle.payments.create({
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
});
```

- Le **pays est déduit** de `customerPhone`, qui doit donc inclure l'indicatif (`+228...`). Passez `country` pour éviter toute déduction.
- `paymentMethod` : `MOBILE_MONEY` (défaut), `CARD` ou `ALL`.
- `amount` : strictement positif, 2 décimales maximum. Calculez-le **côté serveur**, jamais depuis un formulaire.
- `metadata` et `description` sont renvoyées partout (réponses, webhooks, `rawRequestPayload` du détail de transaction) et `description` s'affiche au client. N'y mettez ni secret ni donnée personnelle inutile : préférez un identifiant de commande opaque.

### Prompt USSD

```ts
const payment = await passerelle.payments.create({
  amount: 1000,
  customerName: 'Jane Doe',
  customerPhone: '+22890123456',
  transactionType: 'USSD_PROMPT',
  operator: 'T-Money', // facultatif : l'API le déduit du numéro
});
```

- Mobile money uniquement : `USSD_PROMPT` avec `CARD` ou `ALL` est refusé avant envoi.
- Au plus 6 prompts par paiement. Le délai de relance est fixé par Passerelle et peut évoluer : ne le codez pas en dur, fiez-vous au webhook ou à `isFinal`.
- `redirectUrl` mène à la page Passerelle qui permet au client de renvoyer le prompt.

### Guinée-Conakry (GNF)

`currency: 'GNF'` n'est accepté que pour un client en Guinée-Conakry (`country: 'GN'`). Le montant est converti en XOF par l'API : comparez toujours `amount` et `currency` (votre demande) et ne recalculez jamais `amountXOF`, le taux appartient à l'API.

### Attendre le résultat

```ts
const final = await passerelle.payments.waitForFinal(payment.reference, {
  timeoutMs: 120_000,
});
if (final.status === 'succeeded') {
  // ...
}
```

Préférez les webhooks. `waitForFinal` sert aux scripts et aux cas sans webhook. L'intervalle est progressif (3 s, puis x1,5, plafonné à 30 s) et ne peut pas descendre sous 2 s. Au délai, `PaymentWaitTimeoutError` est levée : ce n'est **pas** un échec, le paiement est toujours `pending` et `error.lastPayment` contient le dernier état lu.

### Vérifier avant de livrer

```ts
import { assertPaid } from '@abecedaire/passerelle-sdk';

const payment = await passerelle.payments.retrieve(order.paymentReference);
assertPaid(payment, {
  livemode: true, // exigé : les webhooks sandbox arrivent à la même adresse
  reference: order.paymentReference,
  amount: order.total, // valeurs stockées chez vous
  currency: order.currency,
});
// Ici seulement : livrer.
```

`assertPaid` lève une `PaymentVerificationError` qui liste **tous** les écarts (statut, `isFinal`, `livemode`, référence, montant, devise). Aucune tolérance ni arrondi. `isLivePaid(payment)` et `assertLivePaid(payment, expected)` sont des raccourcis pour `livemode: true`.

## Idempotence

Une clé d'idempotence évite qu'une requête renvoyée après une coupure crée un second paiement. Elle s'applique à `payments.create` et `subscriptions.create`. Passerelle annonce une conservation de 24 heures : ne comptez sur aucune durée précise, et persistez la référence du paiement en plus de la clé.

```ts
await passerelle.payments.create(params, { idempotencyKey: 'order-42-attempt-1' });
```

Si vous n'en fournissez pas, le SDK en génère une (`sdk_<uuid>`), **une fois par appel**, et la réutilise à chaque retry interne. Désactivable avec `autoIdempotency: false`.

Règles à respecter :

- **Une tentative de paiement = une clé.** Utilisez la même clé pour chaque renvoi technique de cette tentative (coupure, timeout).
- **Piège : ne prenez pas « une commande = une clé ».** Si le premier paiement d'une commande échoue et que le client réessaie, réutiliser la même clé dans les 24 h renvoie le paiement d'origine (échoué) au lieu d'en créer un nouveau. Format recommandé : `order-<id>-attempt-<n>`, où `n` n'augmente que lorsque la tentative précédente est **finale et non réussie**.
- **Persistez la clé en base avant l'appel.** La clé automatique ne protège que contre les retries internes du SDK, pas contre un crash ou un redémarrage de votre processus entre l'envoi et la réponse.
- La réponse rejouée décrit le paiement **tel qu'il était à sa création** (souvent `pending`). Pour l'état actuel, utilisez `retrieve`. `meta.idempotentReplayed` indique un rejeu.
- `409` : `IdempotencyConflictError`. Soit le contenu diffère (bug d'intégration : nouvelle requête, nouvelle clé), soit la première requête est encore en cours (attendez quelques secondes, même clé). L'API ne les distingue pas par un code, le SDK ne relance donc jamais automatiquement.

### Résultat inconnu après une coupure

Quand une écriture échoue côté réseau, `PasserelleConnectionError.requestOutcome` vaut :

- `'not_sent'` : l'échec est garanti antérieur à l'envoi (DNS, connexion refusée, TLS). Renvoyer est sans risque.
- `'unknown'` : timeout, `ECONNRESET`, coupure pendant la lecture. L'API a peut-être traité la requête.

Pour une création en `'unknown'` : ne créez **jamais** une nouvelle tentative avec une nouvelle clé. Renvoyez la même requête avec la **même clé** dans les 24 h. Pour les autres écritures (`cancel`, `environment.update`, `simulate`...), relisez l'état avant toute nouvelle action.

## Webhooks

Passerelle envoie un `POST` à votre URL quand un paiement quitte l'état `pending`. Vérifiez **toujours** la signature :

```ts
import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';

const event = constructWebhookEvent({
  rawBody: req.body, // corps BRUT, jamais un objet parsé
  signature: req.get('X-Passerelle-Signature'), // "sha256=<hex>", corps seul
  signatureV2: req.get('X-Passerelle-Signature-V2'), // "sha256=<hex>", horodatée
  timestamp: req.get('X-Passerelle-Timestamp'), // secondes Unix
  requireV2: true, // exige la signature horodatée
  secret: process.env.PASSERELLE_WEBHOOK_SECRET,
});
```

- Le secret se trouve dans le tableau de bord ou dans `GET /merchants/me` (`webhookSigningSecret`). Ne le journalisez jamais.
- La signature v2 couvre `<timestamp>.<corps>` : le SDK refuse un webhook dont l'horodatage s'écarte de plus de 300 s de l'horloge de votre serveur (`toleranceSeconds`, 0 pour désactiver ce contrôle). Passez toujours `requireV2: true` : sans lui, retirer l'en-tête v2 ramène à la signature v1, qui ne protège pas du rejeu. Dans la fenêtre de tolérance, un rejeu reste possible : traitez les webhooks de façon idempotente.
- `secret` accepte un tableau : utile pour une **rotation** sans interruption (`[nouveau, ancien]`).
- La comparaison est en temps constant. Si le corps est déjà parsé, l'erreur vous oriente vers `express.raw`.
- Sans signature configurée, aucune vérification n'est possible. `parseUnverifiedWebhook` existe pour le développement local et émet un avertissement en production : ne l'utilisez pas en production.

Les quatre exemples ci-dessous sont complets et exécutables dans [`examples/`](./examples), avec le traitement de référence dans [`examples/lib/handle-webhook.ts`](./examples/lib/handle-webhook.ts). Les extraits ci-dessous omettent `signatureV2`, `timestamp` et `requireV2` par concision : les fichiers de `examples/` les passent.

### Express

```ts
import express from 'express';
import { constructWebhookEvent } from '@abecedaire/passerelle-sdk/webhooks';

const app = express();

// express.raw et non express.json : la signature porte sur le corps brut.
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
      void handle(event); // traitement asynchrone et idempotent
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
  const rawBody = await req.text(); // corps brut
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

### Recette de traitement d'un webhook

Suivez exactement cette séquence :

1. Lisez le corps **brut** avec une **taille maximale** (256 kB) avant tout traitement.
2. `constructWebhookEvent()`. En cas d'échec : répondez `400`, ne traitez rien, journalisez **sans le corps**.
3. Vérifiez que `livemode` correspond à l'environnement de votre serveur. En cas d'écart, répondez `200`, ignorez et journalisez : les webhooks sandbox arrivent à la même adresse que ceux de production.
4. Retrouvez la commande par `reference` dans **votre** base. Si elle est inconnue : `200`, ignorez, alerte.
5. Appliquez la mise à jour par une **mise à jour conditionnelle** (voir [Persistance concurrente](#persistance-concurrente)).
6. Répondez `200` vite. Passerelle tente la livraison jusqu'à 3 fois. Seule une réponse **HTTP 200 exactement** compte comme un succès (un `204` est compté comme un échec). Ensuite, rattrapez l'état avec `payments.retrieve()`.
7. Effets de bord en asynchrone et idempotents. Avant toute livraison de valeur : `payments.retrieve()` puis `assertPaid()` avec les valeurs attendues **stockées chez vous**.

```ts
import { isPaymentWebhook, isSubscriptionEvent } from '@abecedaire/passerelle-sdk/webhooks';

async function handle(event: WebhookEvent): Promise<void> {
  if (isSubscriptionEvent(event)) {
    // Événements de souscription : URL distincte, même secret.
    return;
  }
  if (!isPaymentWebhook(event)) return;
  if (event.livemode !== IS_PRODUCTION) return; // étape 3
  // ... étapes 4 à 7
}
```

### Sémantique à connaître

- **Le dernier statut reçu fait foi.** Selon la documentation de Passerelle, un `succeeded` peut arriver après un `failed` ou un `expired` (confirmation tardive d'un opérateur), jamais l'inverse. Le SDK traite `succeeded` comme terminal dans tous les cas.
- `paymentMethod` peut valoir `null` dans un webhook authentique (paiement créé avec `ALL`) : ne l'exigez jamais non nul.
- La signature v1 ne couvre que le corps et ne détecte pas un rejeu. La signature v2 couvre l'horodatage (voir plus haut). Dans la fenêtre de tolérance, traitez les webhooks de façon idempotente.
- Le corps est l'objet Paiement sans enveloppe, jamais `pending`. N'exigez jamais l'absence de champs inconnus : de nouveaux champs peuvent apparaître sans préavis.

## Persistance concurrente

Le statut d'un même paiement arrive par plusieurs canaux (réponse de `create`, `retrieve`, `waitForFinal`, webhooks livrés plusieurs fois, webhook tardif), dans n'importe quel ordre et parfois en même temps. Deux outils se complètent.

### 1. Décider : `shouldApplyPaymentUpdate`

```ts
import { shouldApplyPaymentUpdate } from '@abecedaire/passerelle-sdk/webhooks';

const decision = shouldApplyPaymentUpdate(stored, event);
// { apply: boolean, reason: 'initial' | 'terminal' | 'late_success' | 'regression' | 'newer' | 'stale' }

if (decision.reason === 'late_success') {
  // Le paiement a réussi APRES avoir été vu comme échoué ou expiré :
  // la commande a pu être annulée ou relancée entre-temps.
  alertOps(event.reference);
}
```

Règles, dans l'ordre : état absent (`initial`), `succeeded` terminal, succès appliqué même avec un `updatedAt` plus ancien (`late_success` après un échec ou une expiration), un état de rang inférieur ne remplace jamais un état de rang supérieur (`regression`), sinon le `updatedAt` **de l'API** départage deux états du même rang (`newer` ou `stale`). Rangs : `pending` < `failed` et `expired` < `succeeded`. Seules des informations de l'API sont utilisées, jamais votre horloge. En cas de doute, l'arbitre est `payments.retrieve()`. `shouldApplySubscriptionUpdate` fait de même pour les souscriptions (`completed` et `cancelled` terminaux).

### 2. Appliquer : mise à jour conditionnelle atomique

La fonction est pure : elle **ne règle pas la concurrence en base**. N'écrivez jamais en lecture-modification-écriture en mémoire. Faites une mise à jour conditionnelle :

```sql
UPDATE payments
   SET status = $1::text, api_updated_at = $2
 WHERE reference = $3
   AND status <> 'succeeded'                          -- succeeded ne change plus
   AND (
     CASE $1::text WHEN 'succeeded' THEN 2 WHEN 'pending' THEN 0 ELSE 1 END
       > CASE status WHEN 'succeeded' THEN 2 WHEN 'pending' THEN 0 ELSE 1 END
     OR (
       CASE $1::text WHEN 'succeeded' THEN 2 WHEN 'pending' THEN 0 ELSE 1 END
         = CASE status WHEN 'succeeded' THEN 2 WHEN 'pending' THEN 0 ELSE 1 END
       AND (api_updated_at IS NULL OR api_updated_at < $2)
     )
   );
-- 0 ligne modifiée : événement périmé ou doublon, rien à faire.
```

Rendez ensuite l'**action métier** idempotente, pas seulement l'événement :

```sql
-- Contrainte d'unicité : une commande ne peut être livrée qu'une fois.
CREATE TABLE fulfillments (
  order_id   TEXT PRIMARY KEY,
  payment_reference TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Insérez AVANT l'effet de bord. Si l'insertion échoue, la livraison a déjà eu lieu.
INSERT INTO fulfillments (order_id, payment_reference) VALUES ($1, $2);
```

Les effets de bord (livraison, activation, reçu) viennent **après** la persistance, de préférence dans une file asynchrone, eux-mêmes idempotents.

### Plusieurs tentatives pour une même commande

Avant de créer la tentative `n+1`, vérifiez avec `retrieve()` (pas avec votre état local) que la tentative `n` est `isFinal` et non `succeeded`. Conservez **toutes** les tentatives d'une commande et alertez si plus d'une est `succeeded` (voir [Risques résiduels](#risques-résiduels-et-parades)). Le SDK ne fournit volontairement aucun helper qui annule, remplace ou relance automatiquement une tentative.

## Souscriptions

Une souscription permet à un client de payer en plusieurs fois. **Rien n'est prélevé automatiquement** : à chaque échéance, le client valide lui-même son paiement.

```ts
// 1. Activer une fois sur le compte (sinon POST /subscriptions répond 403).
await passerelle.subscriptions.updateSettings({
  enabled: true,
  webhookUrl: 'https://votre-site.example/webhooks/passerelle-souscriptions',
});

// 2. Créer.
const subscription = await passerelle.subscriptions.create(
  {
    customerName: 'Jane Doe',
    customerPhone: '+22890123456',
    customerEmail: 'jane.doe@example.com', // requis avec reminders.email
    description: 'Téléphone, paiement en 6 fois',
    installment: { amount: 5000, intervalDays: 30, count: 6 },
    reminders: { email: true },
  },
  { idempotencyKey: 'sub-order-42-attempt-1' },
);

// 3. Rediriger le client vers le lien de la première échéance.
const first = subscription.installments?.[0]?.payment;
```

- Le **paiement de la première échéance démarre l'échéancier** ; tant qu'il n'est pas payé, la souscription reste `pending`.
- `installment.intervalDays` : 1 à 365. `installment.count` : 1 à 120.
- `requestInstallmentPayment(reference, sequence)` : payer en avance ou obtenir un nouveau lien. Seule la prochaine échéance non payée est payable (`409` sinon).
- `cancel(reference)` : les échéances non payées ne seront plus demandées, les payées ne sont pas remboursées.
- `list()` filtre `status` en **MAJUSCULES** (`'ACTIVE'`), alors que l'objet Souscription renvoie des minuscules (`'active'`).
- Les événements `subscription.*` arrivent sur une **adresse distincte** de celle des paiements, avec le même secret.
- Le paiement de la première échéance est annoncé par `subscription.activated` (pas par `subscription.installment_paid`) ; les suivantes par `subscription.installment_paid`.

## Transactions, règlements, solde

Ces routes exigent la **clé de production**.

```ts
// Toutes les pages, chargées à la demande.
for await (const tx of passerelle.transactions.list({ status: 'SUCCEEDED', from: '2026-11-01' })) {
  console.log(tx.reference, tx.amount); // amount est une chaîne : "1000.00"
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

- **Montants en chaînes** (`"9800.00"`) pour les transactions et règlements : ne les convertissez jamais en `number`, vous perdriez de la précision.
- Les statuts de `/transactions` sont en **MAJUSCULES**, ceux de l'objet Paiement en minuscules. Le SDK ne les normalise pas.
- `balance.amount` est de l'argent réel. `balance.sandboxAmount` est purement indicatif.
- Les règlements sont en lecture seule : l'API ne permet ni de les déclencher ni de les confirmer.
- `transactions.retrieve()` contient les payloads bruts échangés avec le partenaire de paiement. Le SDK ne les journalise jamais, faites de même.

## Gestion des erreurs

Toutes les erreurs héritent de `PasserelleError`, avec un `instanceof` fiable en ESM comme en CJS. Pour les erreurs HTTP, faites vos tests sur `error.code`, jamais sur le texte du message.

| Classe                                       | Cas                                                                                |
| -------------------------------------------- | ---------------------------------------------------------------------------------- |
| `PasserelleConfigError`                      | Configuration invalide (clé absente, `baseUrl` non https...)                       |
| `PasserelleValidationError`                  | Validation côté client : rien n'a été envoyé (`issues` liste les champs)           |
| `PasserelleConnectionError`                  | Réseau. Lisez `requestOutcome` (`'not_sent'` ou `'unknown'`)                       |
| `PasserelleTimeoutError`                     | Délai dépassé, résultat toujours `'unknown'`                                       |
| `PasserelleAbortError`                       | Annulée par votre `AbortSignal`                                                    |
| `PaymentWaitTimeoutError`                    | `waitForFinal` : paiement encore `pending`, ce n'est pas un échec                  |
| `PaymentVerificationError`                   | `assertPaid` : liste de tous les écarts, ne pas livrer                             |
| `UntrustedRedirectError`                     | `getTrustedRedirectUrl` : hôte inattendu, protocole non https ou URL nulle         |
| `BadRequestError`                            | 400                                                                                |
| `AuthenticationError`                        | 401                                                                                |
| `PermissionDeniedError`                      | 403 (compte suspendu, clé sandbox sur route interdite, souscriptions non activées) |
| `NotFoundError`                              | 404                                                                                |
| `ConflictError` / `IdempotencyConflictError` | 409                                                                                |
| `RateLimitError`                             | 429 (`retryAfterMs`)                                                               |
| `NoGatewayAvailableError`                    | 503 sur une création : aucun partenaire éligible n'a réussi                        |
| `InternalServerError`                        | 5xx                                                                                |
| `WebhookSignatureVerificationError`          | Signature ou corps invalide (`reason`)                                             |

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
    // Rien n'a été envoyé : corrigez la requête.
  } else if (error instanceof PasserelleConnectionError && error.requestOutcome === 'unknown') {
    // Peut-être créé : renvoyez avec LA MEME clé, jamais une nouvelle.
  } else if (error instanceof NoGatewayAvailableError) {
    // Aucun partenaire disponible : réessayer plus tard est sûr avec la même clé.
  } else {
    throw error;
  }
}
```

Les erreurs et les logs ne contiennent jamais la clé API, le secret webhook, ni de données client non masquées (téléphone et email sont masqués).

## Retries, timeouts, rate limit, configuration

| Requête                                                                                                      | Relance automatique                                                         |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `GET`                                                                                                        | Oui                                                                         |
| `POST /payments`, `POST /subscriptions`                                                                      | Oui, **uniquement avec une clé d'idempotence** (la même à chaque tentative) |
| Autres écritures (`cancel`, `simulate`, `sandboxAdvance`, OTP, environnement, paiement d'échéance, réglages) | Non, sauf `{ retry: true }`                                                 |

Relancé sur : erreur réseau, timeout, `429` (selon `Retry-After`, plafonné à 60 s), `500`, `502`, `503`, `504`. Jamais sur `400`, `401`, `403`, `404`, `409`, `422`. Backoff exponentiel avec jitter (base 500 ms, plafond 8 s).

```ts
const passerelle = new Passerelle({
  apiKey: process.env.PASSERELLE_API_KEY,
  baseUrl: 'https://api.passerelle.abecedaire.tg', // https obligatoire
  timeoutMs: 60_000, // par tentative
  maxRetries: 2, // 0 à 10
  autoIdempotency: true,
  validation: true, // false : le serveur tranche
  fetch: customFetch, // injection (tests, edge, proxy)
  logger: myLogger, // compatible console, pino, winston
  logLevel: 'warn', // 'debug' | 'info' | 'warn' | 'error' | 'off'
  onWarning: (w) => {}, // avertissements de l'API et du SDK
  onRequest: (info) => {}, // métriques, OpenTelemetry
  onResponse: (info) => {},
  appInfo: { name: 'ma-boutique', version: '1.2.0' },
  trustedRedirectHosts: ['passerelle.abecedaire.tg'],
});
```

Options par appel : `idempotencyKey`, `timeoutMs`, `maxRetries`, `retry`, `validation`, `signal`, `headers`. `passerelle.withOptions({...})` renvoie un **nouveau** client, l'original reste inchangé.

Chaque méthode renvoie une `APIPromise` :

```ts
const payment = await passerelle.payments.create(params);
const { data, meta } = await passerelle.payments.create(params).withResponse();
// meta : status, requestId, idempotencyKey, idempotentReplayed, warnings, rateLimit, attempts, headers
```

L'en-tête `Passerelle-Warning` (champ `sandbox: true` déprécié, clé de production sur un compte sandbox) est exposé dans `meta.warnings` et transmis à `onWarning`. Sans `onWarning`, chaque message distinct n'est journalisé qu'une fois par processus.

Les validations côté client ne bloquent que les invariants écrits dans la documentation (montant, indicatif, combinaisons interdites, bornes). Le serveur reste la source de vérité. `validation: false` les désactive.

## Tester en sandbox

- Utilisez votre clé `sk_sandbox_...` : tout paiement créé avec elle est simulé, avant comme après votre passage en production.
- **Un paiement sandbox `pending` ne se résout jamais seul.** Résolvez-le :

```ts
await passerelle.payments.simulate(payment, { outcome: 'succeeded' });
// 'succeeded' | 'failed' | 'expired'
```

- Pour une souscription : `passerelle.subscriptions.sandboxAdvance(reference)` rend la prochaine échéance payable tout de suite.
- `simulate` agit sur le **code** à 14 chiffres du paiement (pas sur la `reference`) et n'envoie pas votre clé : la route n'en demande pas. Il ne marche que sur un paiement sandbox `pending`, 20 appels par minute, et sa réponse n'est pas un objet Paiement. `sandboxAdvance` exige une clé sandbox, sauf `{ allowProductionKey: true }` (compte encore en sandbox avec sa clé de production).
- Les webhooks sandbox partent vers la même adresse que ceux de production : vérifiez `livemode`.
- Le champ `sandbox: true` des paramètres est déprécié : utilisez la clé sandbox.

## Risques résiduels et parades

Le SDK ne peut pas supprimer ces risques, il les nomme.

| Risque                                 | Origine                                                                                                                                     | Parade côté marchand                                                                                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Double paiement d'une commande         | Succès tardif d'une ancienne tentative, alors qu'une nouvelle a aussi réussi. Il n'existe ni API de remboursement ni annulation de paiement | Une clé par tentative, vérification par `retrieve()` avant toute nouvelle tentative, conservation de toutes les tentatives, alerte si plus d'une est `succeeded`, traitement manuel |
| Rejeu d'un ancien webhook valide       | Signature v1 sans horodatage                                                                                                                | Signature v2 avec `requireV2: true` (refus au-delà de 300 s), puis mise à jour conditionnelle, livraison idempotente, relecture par `retrieve()` avant livraison                    |
| Paiement introuvable après une coupure | Pas de recherche par clé d'idempotence ni par `metadata` (le filtre `q` ne couvre que la référence et le code)                              | Persister la clé et la référence avant et après l'appel                                                                                                                             |
| Livraison sur paiement simulé          | Webhooks sandbox à la même adresse                                                                                                          | Vérifier `livemode` (`assertPaid`)                                                                                                                                                  |
| Livraison sur retour navigateur        | `returnUrl` forgeable                                                                                                                       | Ne livrer que sur un statut relu côté serveur                                                                                                                                       |
| Redirection vers une page frauduleuse  | Réponse altérée par un intermédiaire                                                                                                        | `getTrustedRedirectUrl` (liste blanche d'hôtes, https)                                                                                                                              |

## Checklist de mise en production

- [ ] La clé de production est dans une variable d'environnement, jamais dans le code ni dans un dépôt.
- [ ] Les environnements de développement et de CI utilisent la clé **sandbox**.
- [ ] Aucune clé n'est exposée à un navigateur ou une application mobile.
- [ ] La signature des webhooks est activée et vérifiée avec `constructWebhookEvent` sur le corps **brut**.
- [ ] Le handler vérifie `livemode`, retrouve la commande dans votre base et répond `200` rapidement.
- [ ] Le traitement des webhooks est idempotent (mise à jour conditionnelle, contrainte d'unicité sur la livraison).
- [ ] Avant de livrer : `payments.retrieve()` puis `assertPaid()` avec montant, devise et référence **stockés chez vous**.
- [ ] Le montant est calculé côté serveur, jamais repris d'un formulaire ou d'une URL.
- [ ] `returnUrl` n'est jamais considéré comme une preuve de paiement.
- [ ] Une clé d'idempotence **par tentative** est persistée avant l'appel (`order-<id>-attempt-<n>`).
- [ ] `requestOutcome: 'unknown'` est traité par un renvoi avec la **même** clé.
- [ ] `redirectUrl` passe par `getTrustedRedirectUrl`.
- [ ] Toutes les tentatives d'une commande sont conservées et une alerte signale plusieurs `succeeded`.
- [ ] Les avertissements (`onWarning`) sont visibles dans vos logs ou votre supervision.
- [ ] Aucun secret ni donnée personnelle inutile dans `metadata` et `description`.

## Runtimes alternatifs

Bun, Deno et les runtimes edge fonctionnent en injectant `fetch` (support best-effort, non garanti en v1) :

```ts
const passerelle = new Passerelle({ apiKey, fetch: globalThis.fetch });
```

La vérification de signature (`/webhooks`) utilise `node:crypto` : elle n'est pas disponible sur les runtimes sans ce module.

Hors périmètre du SDK : le serveur MCP (`POST /mcp`), destiné aux agents IA, les préférences de routage (tableau de bord), le code QR de paiement (pas encore disponible), l'inscription (`start-collecting`, qui modifie durablement le compte : passez par le tableau de bord) et les webhooks de règlement (`payoutWebhookUrl`), dont le schéma n'est pas décrit par la documentation.

## FAQ

**Pourquoi pas de bibliothèque de numéros de téléphone ?**
L'API Passerelle déduit déjà le pays du numéro et, au Togo, l'opérateur depuis le préfixe. Une seconde validation côté SDK, basée sur d'autres métadonnées, divergerait tôt ou tard du serveur et rejetterait des numéros que l'API accepte (portabilité, nouvelles plages). Une telle bibliothèque ajouterait en outre une dépendance, et chaque mise à jour de sécurité dépendrait de notre cadence de release. Le SDK ne fait donc qu'un seul contrôle : sans `country`, customerPhonedoit commencer par `+` (indicatif international), pour attraper l'oubli d'indicatif avant l'appel réseau. Il ne valide pas l'existence du numéro. Si vous voulez une validation riche dans votre formulaire, ajoutez-la dans votre application.

**Pourquoi mon `customerPhone` est refusé avant envoi ?**
Sans `country`, l'indicatif international est requis (`+22890123456`). Passez `country: 'TG'` pour un numéro local.

**Puis-je mettre le SDK dans une application front-end ?**
Non. Le SDK refuse de s'initialiser dans un navigateur. Créez le paiement sur votre serveur et redirigez le client vers `redirectUrl`. `dangerouslyAllowBrowser: true` existe, mais la clé serait lisible par tous les visiteurs.

**Pourquoi `waitForFinal` lève une erreur alors que mon paiement n'a pas échoué ?**
`PaymentWaitTimeoutError` signifie que le paiement était toujours `pending` à l'échéance. Le client peut encore payer : relisez-le avec `retrieve()` ou attendez son webhook.

**Un paiement `failed` peut-il devenir `succeeded` ?**
Selon la documentation de Passerelle, rarement : si un opérateur confirme après coup, un second webhook `succeeded` arrive pour la même référence. Ce cas ne peut pas être reproduit en sandbox (une transaction résolue ne se simule plus). Le SDK n'en dépend pas : `succeeded` est terminal et `shouldApplyPaymentUpdate` le signale par `late_success`.

**Comment le SDK traite-t-il ce que l'API ne permet pas d'observer ?**
Il n'en dépend pas : voir [docs/adr/0002-comportements-non-observables.md](./docs/adr/0002-comportements-non-observables.md).

## Contribuer et sécurité

- Guide de contribution : [CONTRIBUTING.md](./CONTRIBUTING.md)
- Faille de sécurité : [SECURITY.md](./SECURITY.md)
- Historique des versions : [CHANGELOG.md](./CHANGELOG.md)

## Licence

MIT
