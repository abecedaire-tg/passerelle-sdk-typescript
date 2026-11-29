# ADR 0001 : pas de bibliothèque de numéros de téléphone

- Statut : accepté
- Date : 2026-11-29

## Contexte

`POST /payments` et `POST /subscriptions` exigent `customerPhone`. L'API Passerelle déduit déjà le pays depuis l'indicatif et, au Togo, l'opérateur depuis le préfixe. Elle renvoie des erreurs `400` explicites quand le numéro n'est pas exploitable (indicatif manquant, numéro trop court, pays hors périmètre).

Des bibliothèques comme `libphonenumber-js` ou `google-libphonenumber` permettraient de valider les numéros côté SDK.

## Décision

Le SDK n'ajoute aucune bibliothèque de numéros de téléphone, ni en dépendance, ni en peer dependency, et ne réimplémente pas leur logique.

Le seul contrôle côté client est : si `country` est absent, `customerPhone` doit correspondre à `^\+\d{8,15}$`. Il attrape l'oubli d'indicatif avant l'appel réseau, cas d'erreur décrit par la documentation. Il ne valide pas l'existence du numéro et ne déduit rien.

## Raisons

1. **Source de vérité unique.** Le serveur décide de ce qui est un numéro valide et déduit pays et opérateur. Une seconde validation, fondée sur d'autres métadonnées, divergerait tôt ou tard et rejetterait des numéros que l'API accepte (portabilité, nouvelles plages). Le marchand paierait la divergence.
2. **Poids.** Ces bibliothèques pèsent entre 80 et 145 kB selon les métadonnées, contre un budget inférieur à 15 kB pour tout le SDK, imposés à chaque marchand.
3. **Maintenance et chaîne d'approvisionnement.** Les alertes de sécurité et les mises à jour de métadonnées arriveraient chez les mainteneurs du SDK, et les marchands dépendraient de notre cadence de release pour recevoir un correctif. Le SDK vise zéro dépendance runtime.

## Conséquences

- Les numéros valides au sens du serveur ne sont jamais rejetés par le SDK, hormis l'absence d'indicatif sans `country`.
- Une faute de frappe dans un numéro n'est détectée que par le serveur, avec son message d'erreur transmis tel quel.
- Un marchand qui veut une validation riche dans son formulaire l'ajoute dans son application, pas dans le SDK.

## Réexamen

Cette décision est à rouvrir seulement si l'API Passerelle cesse de déduire le pays ou l'opérateur, ou si elle publie un schéma de validation officiel que le SDK pourrait reprendre à l'identique.
