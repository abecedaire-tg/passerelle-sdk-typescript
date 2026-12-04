# Contribuer à @abecedaire/passerelle-sdk

Merci de votre intérêt. Ce SDK manipule de l'argent réel : les contributions sont bienvenues, mais le niveau d'exigence est élevé.

## Avant de commencer

- Un bogue : ouvrez une issue avec le modèle fourni. Ne joignez jamais de clé API, de secret webhook ni de données de clients.
- Une faille de sécurité : **pas d'issue publique**, voir [SECURITY.md](./SECURITY.md).
- Une nouvelle fonctionnalité : ouvrez d'abord une issue pour en discuter. Une PR qui ajoute de l'API publique sans discussion préalable sera refusée.
- Une question sur l'API Passerelle elle-même : voir [SUPPORT.md](./SUPPORT.md).

## Mise en place

```bash
git clone https://github.com/abecedaire-tg/passerelle-sdk-typescript.git
cd passerelle-sdk-typescript
npm ci
npm run verify
```

Node.js 24 est utilisé pour le développement (voir `.nvmrc`). Le code publié doit rester compatible avec Node.js 14.18.

### Projet consommateur de types (facultatif en local)

Le dossier `test/consumer` compile le SDK tel qu'un utilisateur TypeScript le recevrait. En CI, il est installé depuis un tarball. Pour que votre éditeur le résolve en local :

```bash
npm run build
cd test/consumer
npm install --no-save --no-package-lock --ignore-scripts ../..
```

Relancez `npm run build` après un changement dans `src/`. Le dossier `node_modules` créé est ignoré par git.

## Commandes

| Commande                | Rôle                                                  |
| ----------------------- | ----------------------------------------------------- |
| `npm test`              | Tests unitaires et tests de types                     |
| `npm run test:coverage` | Tests avec seuils de couverture                       |
| `npm run lint`          | ESLint (règles de compatibilité Node 14.18 comprises) |
| `npm run typecheck`     | Vérification TypeScript                               |
| `npm run build`         | Construction ESM et CJS                               |
| `npm run size`          | Budget de taille du paquet (`size-limit`)             |
| `npm run test:smoke`    | Tests de fumée sur le `dist/` construit               |
| `npm run check:package` | `publint` et `attw`                                   |
| `npm run verify`        | Tout ce qui précède, comme en CI                      |
| `npm run changeset`     | Déclarer un changement à publier                      |
| `npm run test:live`     | Contre l'API réelle, voir plus bas                    |

## Règles non négociables

1. **Zéro dépendance runtime.** Aucune exception.
2. **Node.js 14.18 minimum.** Pas de `Array.prototype.at`, `Object.hasOwn`, `replaceAll`, `Error.cause` natif ni toute API plus récente sans repli. ESLint le vérifie.
3. **Le SDK ne modifie jamais une donnée renvoyée par l'API** (statuts, montants, dates, URL) et ne duplique aucune logique serveur (pays, opérateur, frais, routage).
4. **Une validation côté client ne bloque que ce que la documentation de l'API formule explicitement.** Elle cite sa source en commentaire. En cas de doute : un avertissement, pas une exception.
5. **Aucune bibliothèque de numéros de téléphone** (voir [ADR 0001](./docs/adr/0001-pas-de-lib-telephone.md)).
6. **Jamais de secret dans une sortie** : clé API, secret webhook et données personnelles passent par `core/redact.ts`.
7. **Le budget de taille est bloquant** : 15 kB (gzip) pour l'entrée principale, 3 kB pour `/webhooks`.

Les modules sensibles (`src/webhooks/`, `src/core/idempotency.ts`, `src/core/retry.ts`, `src/core/redact.ts`, `src/helpers/`) exigent la revue d'un mainteneur (voir `.github/CODEOWNERS`).

## Tests

- La suite par défaut n'effectue **aucun appel réseau**.
- Toute correction de bogue s'accompagne d'un test qui échoue sans elle.
- Les seuils de couverture sont bloquants : 95 % sur `src/core/` et `src/webhooks/`, 90 % global.
- Les fixtures de `test/fixtures/` reprennent à l'identique les exemples de la documentation ou des réponses réelles observées.

### Tests contre l'API réelle

`npm run test:live` appelle la vraie API en sandbox. Créez un fichier `.env` (ignoré par git) :

```bash
PASSERELLE_API_KEY=sk_sandbox_...
# Facultatif : active les lectures seules avec la clé de production
PASSERELLE_PROD_KEY=sk_...
```

La clé de production n'est utilisée qu'en lecture : toute requête qui n'est pas un `GET` est refusée par le harnais. Ces tests ne tournent pas en CI.

## Messages de commit

[Conventional Commits](https://www.conventionalcommits.org/fr/v1.0.0/) : `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, avec le suffixe `!` ou `BREAKING CHANGE:` pour une rupture.

## Pull requests

1. Une PR, un sujet.
2. `npm run verify` doit passer en local.
3. Ajoutez un changeset avec `npm run changeset` pour tout changement visible par un utilisateur : choisissez `patch`, `minor` ou `major`, puis décrivez le changement en une ou deux phrases. Les corrections internes (tests, CI, documentation) n'en demandent pas.
4. Mettez à jour le README (français et anglais) et la JSDoc si l'API publique change.

## Publier une version (mainteneurs)

La publication est automatique, depuis GitHub Actions, avec provenance npm. Jamais depuis un poste local. Elle ne crée ni tag git ni release GitHub : seul le paquet npm est publié.

1. Chaque PR visible par les utilisateurs apporte un changeset.
2. À chaque push sur `main`, le workflow `Release` ouvre ou met à jour la PR « chore: version packages » : nouvelle version dans `package.json`, mise à jour de `CHANGELOG.md`, suppression des changesets consommés.
3. Relire cette PR et la fusionner. Au push suivant sur `main`, le workflow constate que la version n'existe pas sur npm et la publie. Une version déjà publiée n'est jamais republiée.

Ne lancez pas `npm run version-packages` en local : il exige un `GITHUB_TOKEN`.

Une version avec suffixe (`1.0.0-rc.1`) est publiée sous le tag npm `next`.

## Politique de dépréciation

Un élément déprécié reste au moins une version mineure, avec avertissement et mention dans le CHANGELOG, avant suppression dans une version majeure.
