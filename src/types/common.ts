/** Date ISO 8601, telle que renvoyée par l'API (jamais convertie en Date par le SDK). */
export type IsoDateString = string;

/**
 * Montant décimal exact en chaîne (ex. `"9800.00"`), utilisé par /transactions et /settlements.
 * Ne jamais le convertir en `number` : la conversion peut perdre de la précision.
 */
export type DecimalString = string;

/** Valeur connue avec autocomplétion, sans casser si l'API en ajoute une nouvelle. */
export type OpenString<Known extends string> = Known | (string & {});

/** Pays couverts (UEMOA + Guinée-Conakry). */
export type Country = 'TG' | 'BJ' | 'CI' | 'SN' | 'BF' | 'GW' | 'ML' | 'NE' | 'GN';

/** XOF par défaut ; GNF uniquement pour un client en Guinée-Conakry (country GN). */
export type Currency = 'XOF' | 'GNF';

export type PaymentMethod = 'MOBILE_MONEY' | 'CARD';

/** `ALL` : le client choisit entre mobile money et carte sur la page de paiement. */
export type PaymentMethodInput = PaymentMethod | 'ALL';

export type TransactionType = 'REDIRECT_LINK' | 'USSD_PROMPT';

/** Filtre d'environnement des listes : production (réel) ou sandbox (simulé). */
export type Environment = 'production' | 'sandbox';

export type GatewayCode = 'PAYGATE_GLOBAL' | 'MONEYFUSION' | 'KKIAPAY' | 'FEDAPAY';

/** Date acceptée en filtre : objet Date ou chaîne ISO 8601. */
export type DateInput = Date | IsoDateString;
