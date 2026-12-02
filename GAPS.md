# Points non documentés (GAPS)

## GAP-08 : corps de `subscription.installment_failed`

- **Contexte** : le guide indique que le corps porte aussi `installment` et `payment`. Le corps observé commence par `event` et `subscription` ; la suite n'a pas été relevée.
- **Hypothèse retenue** : champs optionnels au premier niveau, à côté de `event` et `subscription`.
- **Statut** : ouvert.
