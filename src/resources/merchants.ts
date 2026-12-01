import { APIPromise } from '../core/api-promise';
import type { APIResponse } from '../core/api-promise';
import { PasserelleValidationError } from '../core/errors';
import type { ValidationIssue } from '../core/errors';
import { executeRequest } from '../core/request';
import type { RequestContext, RequestOptions } from '../core/request';
import { checkRequiredString, isPlainObject, shouldValidate } from '../core/validation';
import type { EnvironmentUpdateParams, Merchant, MerchantBalance } from '../types/merchant';

function validateEnvironmentUpdate(params: unknown): ValidationIssue[] {
  if (!isPlainObject(params)) return [{ field: 'params', message: 'objet attendu' }];
  // Doc (Mode sandbox, « Passer en production ») : corps { isSandboxMode, code }.
  const issues: ValidationIssue[] = [];
  if (typeof params['isSandboxMode'] !== 'boolean') {
    issues.push({ field: 'isSandboxMode', message: 'booléen requis' });
  }
  checkRequiredString(issues, 'code', params['code']);
  return issues;
}

/**
 * Bascule du compte entre sandbox et production. Toujours confirmée par un code envoyé
 * par email. Jamais relancée automatiquement.
 * @see https://docs.passerelle.abecedaire.tg/quickstart/mode-sandbox#passer-en-production
 */
export class MerchantEnvironment {
  readonly #ctx: RequestContext;

  constructor(ctx: RequestContext) {
    this.#ctx = ctx;
  }

  /** Envoie un code de confirmation à l'email du compte (valable 10 minutes).
   * Le corps de la réponse n'est pas documenté : il est rendu tel quel, sans typage */
  requestOtp(options?: RequestOptions): APIPromise<unknown> {
    return new APIPromise(
      executeRequest<unknown>(
        this.#ctx,
        { method: 'POST', path: '/merchants/me/environment/otp/request' },
        options,
      ),
    );
  }

  /**
   * Opération sensible : `isSandboxMode: false` fait passer le compte en production,
   * avec de l'argent réel. `400` si l'inscription n'est pas terminée, `401` si le code est
   * invalide ou expiré. En cas de résultat inconnu, relisez l'état avant toute nouvelle action.
   * Le corps de la réponse n'est pas documenté : il est rendu tel quel, sans typage. Relisez
   * `merchants.retrieve()` (`isSandboxMode`) pour connaître l'état du compte.
   */
  update(params: EnvironmentUpdateParams, options?: RequestOptions): APIPromise<unknown> {
    return new APIPromise(this.#update(params, options));
  }

  async #update(
    params: EnvironmentUpdateParams,
    options?: RequestOptions,
  ): Promise<APIResponse<unknown>> {
    if (shouldValidate(this.#ctx, options)) {
      const issues = validateEnvironmentUpdate(params);
      if (issues.length > 0) throw new PasserelleValidationError(issues);
    }
    return executeRequest<unknown>(
      this.#ctx,
      { method: 'PATCH', path: '/merchants/me/environment', body: params },
      options,
    );
  }
}

/** Compte marchand. Clé de production uniquement. */
export class Merchants {
  readonly environment: MerchantEnvironment;
  readonly #ctx: RequestContext;

  constructor(ctx: RequestContext) {
    this.#ctx = ctx;
    this.environment = new MerchantEnvironment(ctx);
  }

  /**
   * Profil du compte. Contient `webhookSigningSecret` : ne jamais le journaliser
   * ni le renvoyer à un navigateur. Les champs observés sont typés, les autres restent en `unknown`.
   */
  retrieve(options?: RequestOptions): APIPromise<Merchant> {
    return new APIPromise(
      executeRequest<Merchant>(this.#ctx, { method: 'GET', path: '/merchants/me' }, options),
    );
  }

  /** Solde dû : `amount` est réel, `sandboxAmount` purement indicatif (jamais réglé). */
  retrieveBalance(options?: RequestOptions): APIPromise<MerchantBalance> {
    return new APIPromise(
      executeRequest<MerchantBalance>(
        this.#ctx,
        { method: 'GET', path: '/merchants/me/balance' },
        options,
      ),
    );
  }
}
