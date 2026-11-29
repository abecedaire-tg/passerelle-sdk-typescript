# Exemples

Tous les exemples utilisent votre clé **sandbox** : rien n'est débité.

## Lancer un exemple

```bash
# 1. À la racine du dépôt : construire le SDK
npm run build

# 2. Dans ce dossier
cd examples
npm install
cp .env.example .env     # puis renseignez votre clé sandbox
npm run create-payment
```

Node.js 20.6 ou plus est requis pour les exemples (`--env-file`). Le SDK lui-même fonctionne dès Node 14.18.

## Contenu

| Fichier                   | Ce qu'il montre                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `create-payment.ts`       | Créer un paiement, rediriger le client, simuler, vérifier avant de livrer                                               |
| `ussd-prompt.ts`          | Paiement par prompt USSD sans lien de redirection                                                                       |
| `wait-for-final.ts`       | Attendre le résultat final (scripts, cas sans webhook)                                                                  |
| `subscription.ts`         | Paiement échelonné et avance de l'échéancier en sandbox                                                                 |
| `list-transactions.ts`    | Parcourir l'historique et les statistiques (clé de production, lecture seule)                                           |
| `webhook-express.ts`      | Webhook avec Express (`express.raw`)                                                                                    |
| `webhook-fastify.ts`      | Webhook avec Fastify (corps brut)                                                                                       |
| `webhook-nextjs/route.ts` | Route App Router (`request.text()`)                                                                                     |
| `webhook-nestjs.ts`       | Webhook avec NestJS (`rawBody: true`)                                                                                   |
| `lib/handle-webhook.ts`   | Le traitement complet d'un webhook : `livemode`, commande, mise à jour conditionnelle, relecture, livraison idempotente |
| `lib/orders.ts`           | Stockage en mémoire, à remplacer par votre base                                                                         |

Pour tester un webhook en local, exposez votre port avec un tunnel (ngrok, cloudflared) et déclarez l'URL dans le tableau de bord ou dans le champ `webhookUrl` du paiement.

Le stockage en mémoire n'est là que pour que les exemples tournent seuls : en production, appliquez les requêtes SQL de la section « Persistance concurrente » du README du SDK.
