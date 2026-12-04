# @abecedaire/passerelle-sdk

## 0.1.0

### Minor Changes

- Première version publique.
- Client `Passerelle` : paiements (lien, prompt USSD, GNF), souscriptions, transactions, règlements, solde, santé des partenaires, bascule d'environnement.
- Zéro dépendance runtime, Node.js 14.18 et plus, ESM et CJS, types inclus.
- Retries avec backoff et jitter, clés d'idempotence automatiques, `requestOutcome` sur les erreurs réseau.
- Sous-chemin `/webhooks` : signature v1 et v2 horodatée, rotation de secrets, règles de fusion `shouldApplyPaymentUpdate` et `shouldApplySubscriptionUpdate`.
- Helpers de vérification : `assertPaid`, `assertLivePaid`, `isLivePaid`, `getTrustedRedirectUrl`.
- Pagination automatique (`for await`) et `payments.waitForFinal`.
- Masquage des clés, secrets et données personnelles dans les logs et les erreurs.
