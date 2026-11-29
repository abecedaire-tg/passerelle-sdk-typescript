import { APIPromise } from '../core/api-promise';
import { executeRequest } from '../core/request';
import type { RequestContext, RequestOptions } from '../core/request';
import type { GatewayHealth } from '../types/health';

/** Santé des partenaires de paiement. Clé de production uniquement. */
export class Health {
  readonly #ctx: RequestContext;

  constructor(ctx: RequestContext) {
    this.#ctx = ctx;
  }

  /**
   * Dernière métrique connue par partenaire. `status: 'UNKNOWN'` signifie
   * « aucune métrique récente », pas « en panne ».
   * @see https://docs.passerelle.abecedaire.tg/guides/routing-rules
   */
  gateways(options?: RequestOptions): APIPromise<readonly GatewayHealth[]> {
    return new APIPromise(
      executeRequest<readonly GatewayHealth[]>(
        this.#ctx,
        { method: 'GET', path: '/health/gateways' },
        options,
      ),
    );
  }
}
