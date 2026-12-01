import type { RateLimitInfo } from './headers';

export interface ResponseMeta {
  readonly status: number;
  /** Identifiant de requête pour le support (en-tête x-railway-request-id), s'il est renvoyé. */
  readonly requestId: string | undefined;
  readonly idempotencyKey: string | undefined;
  /** true : Passerelle a renvoyé la réponse d'origine (en-tête Idempotent-Replayed). */
  readonly idempotentReplayed: boolean;
  /** En-têtes Passerelle-Warning de la réponse. */
  readonly warnings: readonly string[];
  readonly rateLimit: RateLimitInfo;
  readonly attempts: number;
  /** En-têtes de réponse, masqués. */
  readonly headers: Readonly<Record<string, string>>;
}

export interface APIResponse<T> {
  readonly data: T;
  readonly meta: ResponseMeta;
}

/**
 * Résultat d'un appel : `await` donne les données, `.withResponse()` donne aussi les métadonnées.
 *
 * @example
 * const payment = await passerelle.payments.create(params);
 * const { data, meta } = await passerelle.payments.create(params).withResponse();
 */
export class APIPromise<T> implements PromiseLike<T> {
  private readonly responsePromise: Promise<APIResponse<T>>;

  constructor(responsePromise: Promise<APIResponse<T>>) {
    this.responsePromise = responsePromise;
  }

  withResponse(): Promise<APIResponse<T>> {
    return this.responsePromise;
  }

  then<R1 = T, R2 = never>(
    onfulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    return this.responsePromise.then((response) => response.data).then(onfulfilled, onrejected);
  }

  catch<R = never>(onrejected?: ((reason: unknown) => R | PromiseLike<R>) | null): Promise<T | R> {
    return this.then(undefined, onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<T> {
    return this.then().finally(onfinally);
  }

  get [Symbol.toStringTag](): string {
    return 'APIPromise';
  }
}
