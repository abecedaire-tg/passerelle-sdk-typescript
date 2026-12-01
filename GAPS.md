# Points non documentés (GAPS)

Chaque entrée décrit un comportement de l'API Passerelle encore non établi. Le SDK applique
l'hypothèse la plus prudente et le code porte un repère `// GAP-xx`. Une entrée n'est close
qu'après observation ou confirmation écrite de l'équipe Passerelle.

| Sujet             | Guide                       | Référence                                          | Décision                                   |
| ----------------- | --------------------------- | -------------------------------------------------- | ------------------------------------------ |
| Casse des statuts | minuscules (objet Paiement) | MAJUSCULES (/transactions, filtres /subscriptions) | Casse fidèle par endpoint, types distincts |

---

## GAP-04 : distinguer les deux causes d'un `409` d'idempotence

- **Contexte** : contenu différent ou requête encore en cours, sans code machine documenté.
- **Hypothèse retenue** : `IdempotencyConflictError` unique, aucun retry automatique, aucun parsing du message.
- **Statut** : ouvert.

## GAP-06 : réponse de `PATCH /merchants/me/environment`

- **Hypothèse retenue** : réponse typée `unknown`.
- **Statut** : ouvert.

## GAP-11 : horodatage signé des webhooks

- **Contexte** : le guide ne mentionne que la signature du corps.
- **Hypothèse retenue** : README impose un traitement idempotent et une revérification par `payments.retrieve()`.
- **Statut** : ouvert.

## GAP-12 : retrouver un paiement au-delà de 24 h

- **Contexte** : pas de recherche par clé d'idempotence ni par `metadata` ; le filtre `q` de `/transactions` ne couvre que le code et la référence.
- **Hypothèse retenue** : README impose de persister clé et référence.
- **Statut** : ouvert.

## GAP-13 : monotonie de `updatedAt`

- **Hypothèse retenue** : `updatedAt` croît à chaque changement de statut ; le succès tardif est traité explicitement.
- **Statut** : ouvert.

## GAP-14 : remboursement et annulation de paiement

- **Contexte** : inexistants aujourd'hui ; non vérifié par sonde.
- **Hypothèse retenue** : aucun helper ; procédure manuelle documentée en cas de double succès.
- **Statut** : ouvert.

## GAP-16 : schéma des éléments de `GET /transactions`

- **Hypothèse retenue** : mêmes champs que `GET /transactions/:reference`, sans les payloads bruts.
- **Statut** : ouvert.

## GAP-17 : sous-objets de `GET /transactions/stats`

- **Hypothèse retenue** : typés `Record<string, unknown>`, sans interprétation.
- **Statut** : ouvert.

## GAP-19 : réponse de `POST /merchants/me/environment/otp/request`

- **Hypothèse retenue** : réponse typée `unknown`, rendue telle quelle.
- **Statut** : ouvert.
