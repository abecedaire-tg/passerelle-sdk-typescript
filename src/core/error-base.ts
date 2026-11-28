/**
 * Marque commune à toutes les copies du SDK chargées dans un même processus.
 *
 * Les entrées `@abecedaire/passerelle-sdk` et `@abecedaire/passerelle-sdk/webhooks` sont
 * construites séparément, et un projet peut embarquer deux versions du SDK. Sans cette
 * marque, `err instanceof PasserelleError` échouerait d'une copie à l'autre.
 */
const ERROR_BRAND = Symbol.for('@abecedaire/passerelle-sdk/error');

export interface PasserelleErrorOptions {
  /** Erreur d'origine. `Error.cause` natif n'existe pas avant Node 16.9. */
  cause?: unknown;
}

function ownErrorName(ctor: object): string | undefined {
  return Object.prototype.hasOwnProperty.call(ctor, 'errorName')
    ? (ctor as { readonly errorName: string }).errorName
    : undefined;
}

function collectErrorNames(ctor: object): string[] {
  const names: string[] = [];
  let current: unknown = ctor;
  while (typeof current === 'function') {
    const name = ownErrorName(current);
    if (name !== undefined) names.push(name);
    current = Object.getPrototypeOf(current);
  }
  return names;
}

/** Base de toutes les erreurs du SDK. */
export class PasserelleError extends Error {
  /** Nom stable de la classe, indépendant de toute minification. */
  static get errorName(): string {
    return 'PasserelleError';
  }

  declare readonly cause?: unknown;

  constructor(message: string, options?: PasserelleErrorOptions) {
    super(message);
    const target = new.target;
    Object.setPrototypeOf(this, target.prototype);
    this.name = target.errorName;
    Object.defineProperty(this, ERROR_BRAND, { value: Object.freeze(collectErrorNames(target)) });
    if (options !== undefined && 'cause' in options) {
      Object.defineProperty(this, 'cause', {
        value: options.cause,
        writable: true,
        configurable: true,
      });
    }
  }
}

// Hérité par toutes les sous-classes : `this` est la classe testée par `instanceof`.
Object.defineProperty(PasserelleError, Symbol.hasInstance, {
  value: function hasPasserelleInstance(this: unknown, instance: unknown): boolean {
    if (typeof this !== 'function') return false;
    if (Function.prototype[Symbol.hasInstance].call(this, instance)) return true;
    if (typeof instance !== 'object' || instance === null) return false;
    const brand = (instance as Record<symbol, unknown>)[ERROR_BRAND];
    const name = ownErrorName(this);
    return (
      Array.isArray(brand) && name !== undefined && (brand as readonly unknown[]).includes(name)
    );
  },
});
