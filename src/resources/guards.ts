import { PasserelleValidationError } from '../core/errors';
import type { RequestContext, RequestOptions } from '../core/request';
import { isPlainObject } from '../core/validation';

/** Options des opérations réservées à la sandbox (simulate, sandboxAdvance). */
export interface SandboxOnlyOptions extends RequestOptions {
  /**
   * Autorise l'appel avec une clé de production, pour un compte encore en sandbox.
   * Par défaut, ces opérations exigent une clé sandbox.
   */
  allowProductionKey?: boolean | undefined;
}

/** Refuse une opération sandbox avec une clé de production, sauf dérogation explicite (§12.2). */
export function assertSandboxKey(
  ctx: RequestContext,
  options: SandboxOnlyOptions | undefined,
  operation: string,
): void {
  if (ctx.keyEnvironment === 'production' && options?.allowProductionKey !== true) {
    throw new PasserelleValidationError([
      {
        field: 'apiKey',
        message: `${operation} exige une clé sandbox (sk_sandbox_…). Compte encore en sandbox avec la clé de production : passez { allowProductionKey: true }`,
      },
    ]);
  }
}

/**
 * Avertit (sans bloquer) quand une URL fournie n'est pas absolue ou utilise http:
 * la doc n'impose pas de format, le serveur tranche (§12.7).
 */
export function warnOnInsecureUrls(
  ctx: RequestContext,
  input: unknown,
  fields: readonly string[],
): void {
  if (!isPlainObject(input)) return;
  for (const field of fields) {
    const value = input[field];
    if (typeof value !== 'string') continue;
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      ctx.emitSdkWarning(`${field} n'est pas une URL absolue : Passerelle risque de la refuser.`);
      continue;
    }
    if (url.protocol === 'http:') {
      ctx.emitSdkWarning(
        `${field} utilise http:// : les données circuleraient en clair, préférez https://.`,
      );
    }
  }
}

/** Avertit quand le mode de la ressource contredit l'environnement de la clé (§12.2). */
export function warnOnLivemodeMismatch(ctx: RequestContext, data: unknown): void {
  if (!isPlainObject(data) || typeof data['livemode'] !== 'boolean') return;
  const live = data['livemode'];
  if (ctx.keyEnvironment === 'production' && !live) {
    ctx.emitSdkWarning(
      'Paiement simulé (livemode: false) obtenu avec une clé de production : le compte est encore en sandbox, ou le champ sandbox: true a été utilisé. Aucun argent ne circulera.',
    );
  } else if (ctx.keyEnvironment === 'sandbox' && live) {
    ctx.emitSdkWarning(
      'Paiement réel (livemode: true) obtenu avec une clé sandbox : situation inattendue, contactez le support Passerelle.',
    );
  }
}
