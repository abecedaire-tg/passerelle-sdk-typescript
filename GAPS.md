# Points non documentés (GAPS)

Chaque entrée décrit un comportement de l'API Passerelle encore non établi. Le SDK applique
l'hypothèse la plus prudente. Une entrée n'est close qu'après observation ou confirmation
écrite de l'équipe Passerelle.

## GAP-11 : horodatage signé des webhooks

- **Contexte** : le guide ne mentionne que la signature du corps.
- **Hypothèse retenue** : README impose un traitement idempotent et une revérification par `payments.retrieve()`.
- **Statut** : ouvert.

## GAP-12 : recherche de transactions par clé d'idempotence ou par `metadata`

- **Contexte** : le filtre `q` de `/transactions` est observé pour le code à 14 chiffres. Le détail d'une transaction n'a pas de champ `metadata` pour une valeur nulle.
- **Hypothèse retenue** : README impose de persister clé et référence.
- **Statut** : ouvert.
