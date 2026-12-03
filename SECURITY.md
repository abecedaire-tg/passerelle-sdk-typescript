# Politique de sécurité

Ce SDK manipule des clés API et des paiements réels. Nous prenons les signalements de sécurité au sérieux et les traitons en priorité.

## Versions supportées

| Version                          | Correctifs de sécurité |
| -------------------------------- | ---------------------- |
| Dernière version mineure publiée | Oui                    |
| Versions antérieures             | Non, mettez à jour     |

Tant que le SDK est en `0.x`, seule la dernière version est corrigée.

## Signaler une vulnérabilité

**Ne publiez pas de ticket public** pour une faille de sécurité.

Utilisez le signalement privé de GitHub : onglet **Security** du dépôt, puis **Report a vulnerability**
(https://github.com/abecedaire-tg/passerelle-sdk-typescript/security/advisories/new).

Indiquez si possible :

- la version du SDK et la version de Node.js ;
- une description de l'impact et les étapes de reproduction ;
- un correctif proposé, si vous en avez un.

Ne joignez jamais de clé API réelle, de secret webhook ni de données de clients. Remplacez-les par des valeurs fictives.

### Délais visés

| Étape                                       | Délai                                    |
| ------------------------------------------- | ---------------------------------------- |
| Accusé de réception                         | 3 jours ouvrés                           |
| Première évaluation (gravité, périmètre)    | 7 jours                                  |
| Correctif pour une faille critique ou haute | 30 jours, sauf complexité exceptionnelle |

Nous publions le correctif et un avis de sécurité (GitHub Security Advisory) en même temps, puis nous vous créditons si vous le souhaitez.

### Hors périmètre

- Les vulnérabilités de l'API Passerelle elle-même : signalez-les à l'équipe Passerelle.
- Les failles de votre application qui utilise le SDK (clé exposée côté client, webhook non vérifié).
- Les attaques qui exigent déjà la possession de la clé API ou du secret webhook.

## Modèle de menaces

Le SDK s'exécute sur le serveur du marchand. Il protège contre les erreurs d'intégration documentées et rend visibles les risques qu'il ne peut pas trancher. Il ne remplace pas la logique métier du serveur Passerelle.

### Ce que le SDK protège

| Menace                                          | Mesure                                                                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fuite de la clé API                             | Champ privé, jamais journalisée, jamais dans une erreur, masquée dans `JSON.stringify` et `util.inspect`. Refus d'initialisation dans un navigateur |
| Fuite du secret webhook ou de données client    | Masquage des secrets, des téléphones et des emails dans les logs et les erreurs. Payloads bruts des partenaires jamais journalisés                  |
| Faux webhook                                    | Vérification HMAC-SHA256 du corps brut, comparaison en temps constant, rotation de secrets. Un webhook non signé n'est jamais accepté par défaut    |
| Fuite de la clé par redirection                 | Aucune redirection suivie : une réponse 3xx devient une erreur                                                                                      |
| Trafic en clair                                 | `baseUrl` en https obligatoire (http limité à localhost avec une option explicite). Aucune option de désactivation de TLS                           |
| Paiement en double par retry                    | Retry d'une création uniquement avec une clé d'idempotence, la même à chaque tentative                                                              |
| Résultat réseau incertain pris pour un échec    | `requestOutcome: 'unknown'` reste visible, jamais présenté comme un échec net                                                                       |
| Livraison sur un paiement simulé ou incohérent  | `assertPaid` exige `livemode`, référence, montant et devise attendus, et liste tous les écarts                                                      |
| Redirection vers une page frauduleuse           | `getTrustedRedirectUrl` : https et liste blanche d'hôtes exacts                                                                                     |
| Polling agressif                                | Intervalle minimum de 2 s imposé dans `waitForFinal`                                                                                                |
| Compromission par la chaîne d'approvisionnement | Zéro dépendance runtime, aucun script d'installation, publication avec provenance depuis la CI                                                      |

### Ce que le SDK ne peut pas empêcher

Ces risques viennent de l'API ou de l'application du marchand. Ils sont détaillés avec leurs parades dans la section « Risques résiduels et parades » du [README](./README.md).

- **Double paiement d'une commande** après un succès tardif d'une ancienne tentative : il n'existe ni API de remboursement ni annulation de paiement.
- **Rejeu d'un ancien webhook valide, dans la fenêtre de tolérance** : la signature v2 horodatée (`requireV2: true`) refuse tout webhook plus ancien que 300 s, mais un rejeu immédiat reste possible : le traitement doit être idempotent.
- **Paiement introuvable après une coupure** : aucune recherche par clé d'idempotence ni par `metadata` (le filtre `q` ne couvre que la référence et le code).
- **Livraison sur un retour navigateur** : `returnUrl` est forgeable, seule une relecture côté serveur fait foi.
- **Compromission de votre serveur ou de votre variable d'environnement** : le SDK ne peut pas protéger une clé déjà volée. Régénérez-la depuis le tableau de bord (Paramètres, Développeurs).

## Principes de conception

1. Le SDK ne modifie, n'arrondit, ne réordonne ni ne complète aucune donnée renvoyée par l'API.
2. Il ne duplique aucune logique du serveur (pays, opérateur, frais, taux de change, routage).
3. Il ne bloque une requête que sur un invariant écrit dans la documentation de l'API. En cas de doute, il avertit.
4. Il n'invente aucun état de paiement : un statut vient de l'API ou n'existe pas.

## Publication

- Publication npm avec **provenance**, uniquement depuis GitHub Actions (OIDC), jamais depuis un poste local.
- Authentification à deux facteurs obligatoire sur l'organisation npm `@abecedaire`.
- Lockfile commité, `npm audit` en CI, actions GitHub épinglées par SHA.
- Revue obligatoire (CODEOWNERS) sur les modules sensibles : webhooks, idempotence, retries, masquage, helpers de paiement.
