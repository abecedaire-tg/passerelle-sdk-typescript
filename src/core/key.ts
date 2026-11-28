/**
 * Environnement déduit de la clé API.
 *
 * La documentation est explicite : c'est la clé qui décide si un paiement est réel ou simulé.
 *
 * Piège documenté : une clé `sk_test_` est une clé de PRODUCTION (clés créées avant le
 * 30/09/2026). Seul le préfixe `sk_sandbox_` désigne la sandbox.
 *
 * @see https://docs.passerelle.abecedaire.tg/authentication#deux-cl%C3%A9s--sandbox-et-production
 */
export type KeyEnvironment = 'sandbox' | 'production';

const SANDBOX_PREFIX = 'sk_sandbox_';

// Doc (Authentification) : « Bearer format: sk_... ». L'alphabet exact n'est pas documenté
// (GAP-15) : on n'exige que le préfixe et l'absence d'espace, pour ne jamais refuser une vraie clé.
const API_KEY_FORMAT = /^sk_\S+$/;

export function detectKeyEnvironment(apiKey: string): KeyEnvironment {
  return apiKey.startsWith(SANDBOX_PREFIX) ? 'sandbox' : 'production';
}

export function isValidApiKeyFormat(apiKey: string): boolean {
  return API_KEY_FORMAT.test(apiKey);
}
