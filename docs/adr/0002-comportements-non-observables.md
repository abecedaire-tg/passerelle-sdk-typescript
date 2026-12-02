# ADR 0002 : comportements que le SDK ne suppose pas

- Statut : accepté
- Date : 2026-12-02

## Contexte

Certains comportements de l'API ne peuvent pas être observés de l'extérieur sans engager de l'argent réel, modifier durablement le compte ou attendre l'impossible : succès tardif après un échec, réponses de la bascule d'environnement, webhooks de règlement, calendrier futur de l'API.

## Décision

Le SDK est écrit pour être correct quelle que soit la vérité sur ces points. Il ne documente pas une incertitude, il supprime la dépendance.

1. **Succès tardif.** Les règles de fusion reposent sur le rang des statuts (`pending`, puis `failed` et `expired`, puis `succeeded`). `succeeded` est terminal et s'applique même avec un `updatedAt` plus ancien. Seul le départage de deux états du même rang lit la date, et ce cas n'engage jamais d'argent. Un test exhaustif et un test de propriété sur permutations avec doublons le prouvent. Le guide de Passerelle décrit le succès tardif, mais une transaction résolue ne peut plus être simulée en sandbox : le comportement n'est pas reproduit, le SDK n'en dépend pas.
2. **Relance d'une création sur 429 ou 503.** Le résultat reste `unknown` : rien ne prouve que l'API n'a pas traité la requête. La relance utilise la même clé d'idempotence, donc elle ne peut créer aucun doublon. Elle est bornée par `maxRetries` (au plus 10).
3. **`operator`.** Chaîne ouverte, transmise sans validation ni normalisation. L'API accepte et renvoie n'importe quelle valeur, et en déduit une quand elle est absente.
4. **Chiffres du prompt USSD** (nombre de prompts, délai de relance). Aucun prompt n'est envoyé en sandbox, ces valeurs ne sont pas observables. Le SDK ne les reprend pas : il s'appuie sur `isFinal` et sur le webhook.
5. **Réponses de `POST /merchants/me/environment/otp/request` et de `PATCH /merchants/me/environment`.** Rendues telles quelles, typées `unknown`. L'état du compte se relit avec `merchants.retrieve()`.
6. **Inscription (`start-collecting`).** Hors du SDK : l'opération modifie durablement le compte.
7. **Webhooks de règlement (`payoutWebhookUrl`).** Hors du SDK : aucun schéma n'est publié, aucun n'est inventé.

## Conséquences

- Un comportement futur de l'API sur ces points ne peut pas rendre le SDK faux.
- Les marchands qui ont besoin de l'un de ces éléments le gèrent dans leur application, avec `payments.retrieve()` comme arbitre.
