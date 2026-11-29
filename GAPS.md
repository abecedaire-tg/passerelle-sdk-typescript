# Points non documentés (GAPS)

Chaque entrée décrit un comportement de l'API Passerelle absent ou contradictoire dans la
documentation. Le SDK applique l'hypothèse la plus prudente et le code porte un repère `// GAP-xx`.
Une entrée n'est close qu'après confirmation écrite de l'équipe Passerelle.

| Sujet             | Guide                       | Référence                                          | Décision                                   |
| ----------------- | --------------------------- | -------------------------------------------------- | ------------------------------------------ |
| Devise            | XOF seule                   | XOF et GNF (GNF si country GN)                     | XOF et GNF, contrainte GN documentée       |
| Pays              | 8 pays UEMOA                | 9 pays, ajoute GN                                  | 9 pays                                     |
| Casse des statuts | minuscules (objet Paiement) | MAJUSCULES (/transactions, filtres /subscriptions) | Casse fidèle par endpoint, types distincts |
| `operator`        | `T-Money`, `Flooz`          | `TMONEY`, `orange-gn`, `tmoney`                    | `string` ouvert, exemples en JSDoc         |

---

## GAP-01 : authentification de `POST /payments/:reference/simulate`

- **Contexte** : l'exemple curl du guide « Mode sandbox » n'envoie pas d'en-tête `Authorization`, et la route est absente de la Référence.
- **Hypothèse retenue** : le SDK envoie toujours l'authentification.
- **Risque** : si la route est publique, toute personne connaissant une référence sandbox peut la résoudre.
- **Question** : la route exige-t-elle une clé, et laquelle ?
- **Statut** : ouvert.

## GAP-02 : `POST /merchants/me/start-collecting`

- **Contexte** : corps et réponse non documentés.
- **Hypothèse retenue** : méthode non implémentée en v1.
- **Risque** : aucun côté SDK, l'opération reste possible depuis le tableau de bord.
- **Question** : schéma du corps et de la réponse ?
- **Statut** : ouvert.

## GAP-03 : schéma de `GET /merchants/me`

- **Contexte** : seul `webhookSigningSecret` est cité.
- **Hypothèse retenue** : champs connus typés, index ouvert pour le reste. Le secret n'est jamais journalisé.
- **Risque** : autocomplétion incomplète.
- **Question** : schéma complet ?
- **Statut** : ouvert.

## GAP-04 : distinguer les deux causes d'un `409` d'idempotence

- **Contexte** : contenu différent ou requête encore en cours, sans code machine.
- **Hypothèse retenue** : `IdempotencyConflictError` unique, aucun retry automatique, aucun parsing du message.
- **Risque** : le marchand doit traiter les deux cas de la même façon.
- **Question** : un champ ou un code distinguant les deux cas est-il prévu ?
- **Statut** : ouvert.

## GAP-05 : unité de `X-RateLimit-Reset` et présence de `Retry-After`

- **Contexte** : unité non précisée (epoch en secondes ou secondes restantes) ; `Retry-After` non mentionné sur `429`.
- **Hypothèse retenue** : `Retry-After` prioritaire ; pour `X-RateLimit-Reset`, une valeur supérieure à 10^9 est lue comme un epoch en secondes, sinon comme un nombre de secondes restantes. Attente plafonnée à 60 s.
- **Risque** : attente mal calibrée, bornée par le plafond.
- **Question** : unité exacte, et `Retry-After` est-il envoyé ?
- **Statut** : ouvert.

## GAP-06 : réponse de `PATCH /merchants/me/environment`

- **Contexte** : schéma de réponse non documenté.
- **Hypothèse retenue** : réponse typée `unknown`, à confirmer avant de la typer.
- **Risque** : faible.
- **Question** : schéma de la réponse ?
- **Statut** : ouvert.

## GAP-08 : corps de `subscription.installment_failed`

- **Contexte** : le guide Souscriptions indique que le corps « porte aussi `installment` (numéro de l'échéance) et `payment` (l'objet Paiement concerné) ».
- **Décision** : champs `installment` et `payment` au premier niveau, à côté de `event` et `subscription`.
- **Statut** : clos (documenté).

## GAP-08 : corps de `subscription.installment_failed`

- **Contexte** : position exacte de `installment` et `payment` dans le corps.
- **Hypothèse retenue** : champs optionnels au premier niveau, à côté de `event` et `subscription`.
- **Risque** : type légèrement inexact.
- **Question** : exemple de corps complet ?
- **Statut** : ouvert.

## GAP-09 : valeurs acceptées pour `operator` en entrée

- **Contexte** : exemples incohérents (`T-Money`, `TMONEY`, `tmoney`).
- **Hypothèse retenue** : `string` libre, transmis tel quel, sans normalisation.
- **Risque** : faute de frappe détectée seulement par le serveur.
- **Question** : liste fermée et casse attendue ?
- **Statut** : ouvert.

## GAP-10 : limites de longueur

- **Contexte** : aucune limite documentée pour `customerName`, `description`, `metadata`.
- **Hypothèse retenue** : aucune validation côté SDK, le serveur tranche.
- **Risque** : faible.
- **Question** : limites exactes ?
- **Statut** : ouvert.

## GAP-11 : horodatage signé des webhooks

- **Contexte** : la signature ne couvre que le corps, aucune protection native contre le rejeu.
- **Hypothèse retenue** : README impose un traitement idempotent et une revérification par `payments.retrieve()`.
- **Risque** : rejeu d'un ancien webhook valide.
- **Question** : un horodatage signé est-il prévu ?
- **Statut** : ouvert.

## GAP-12 : retrouver un paiement au-delà de 24 h

- **Contexte** : pas de recherche par clé d'idempotence ni par `metadata` ; le filtre `q` de `/transactions` ne couvre que le code et la référence.
- **Hypothèse retenue** : README impose de persister clé et référence.
- **Risque** : paiement introuvable après un crash entre l'envoi et la réponse.
- **Question** : une recherche par clé ou par `metadata` est-elle envisagée ?
- **Statut** : ouvert.

## GAP-13 : monotonie de `updatedAt`

- **Contexte** : `shouldApplyPaymentUpdate` compare les `updatedAt` de l'API.
- **Hypothèse retenue** : `updatedAt` croît strictement à chaque changement de statut, y compris pour un succès tardif. Le cas du succès tardif est en plus traité explicitement.
- **Risque** : mise à jour écartée à tort si deux changements partagent le même horodatage.
- **Question** : garantie de stricte croissance ?
- **Statut** : ouvert.

## GAP-14 : remboursement et annulation de paiement

- **Contexte** : inexistants aujourd'hui.
- **Hypothèse retenue** : aucun helper ; procédure manuelle documentée en cas de double succès.
- **Risque** : double paiement d'une commande sans remède automatique.
- **Question** : calendrier et comportement attendu ?
- **Statut** : ouvert.

## GAP-15 : alphabet des clés API

- **Contexte** : seul le préfixe `sk_` est documenté.
- **Hypothèse retenue** : validation limitée au préfixe et à l'absence d'espace ; masquage sur `[A-Za-z0-9_-]`, complété par le masquage exact de la clé du client.
- **Risque** : masquage partiel d'une clé contenant d'autres caractères dans un texte libre.
- **Question** : alphabet exact des clés ?
- **Statut** : ouvert.

## GAP-16 : schéma des éléments de `GET /transactions`

- **Contexte** : la Référence décrit `items` comme `object[]` sans détail.
- **Hypothèse retenue** : mêmes champs que `GET /transactions/:reference`, sans les payloads bruts (`TransactionSummary`).
- **Risque** : type inexact sur certains champs.
- **Question** : schéma exact d'un élément de liste ?
- **Statut** : ouvert.

## GAP-17 : sous-objets de `GET /transactions/stats`

- **Contexte** : `byGateway`, `byCountry`, `byOperator`, `byPaymentMethod`, `daily` et `statusCounts` sont décrits sans schéma.
- **Hypothèse retenue** : typés `Record<string, unknown>`, sans interprétation.
- **Risque** : aucune autocomplétion sur ces champs.
- **Question** : schéma de chaque sous-objet ?
- **Statut** : ouvert.

## GAP-18 : `GET /merchants/me/balance`, objet ou liste par devise

- **Contexte** : le titre annonce un solde « par devise », le schéma montre un objet unique.
- **Hypothèse retenue** : objet unique, comme le schéma.
- **Risque** : type faux si plusieurs devises sont renvoyées.
- **Question** : forme exacte de la réponse ?
- **Statut** : ouvert.

## GAP-19 : réponse de `POST /merchants/me/environment/otp/request`

- **Contexte** : le guide « Mode sandbox » montre l'appel, sans réponse ni schéma.
- **Hypothèse retenue** : réponse typée `unknown`, rendue telle quelle.
- **Risque** : aucun, le marchand n'a besoin que du succès de l'appel.
- **Question** : schéma de la réponse ?
- **Statut** : ouvert.
