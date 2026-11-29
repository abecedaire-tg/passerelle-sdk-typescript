import type { ValidationIssue } from './errors';

/**
 * Validations côté client. Règle (§12.0) : seuls les invariants écrits dans la documentation
 * bloquent une requête ; chaque contrôle cite son passage. Le serveur reste la source de vérité.
 */

export const COUNTRIES: readonly string[] = ['TG', 'BJ', 'CI', 'SN', 'BF', 'GW', 'ML', 'NE', 'GN'];
export const CURRENCIES: readonly string[] = ['XOF', 'GNF'];
export const PAYMENT_METHOD_INPUTS: readonly string[] = ['MOBILE_MONEY', 'CARD', 'ALL'];
export const TRANSACTION_TYPES: readonly string[] = ['REDIRECT_LINK', 'USSD_PROMPT'];

// Seul contrôle autorisé sur le numéro (ADR 0001) : attraper l'oubli d'indicatif avant l'appel.
const INTERNATIONAL_PHONE = /^\+\d{8,15}$/;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function shouldValidate(
  ctx: { readonly validation: boolean },
  options: { readonly validation?: boolean | undefined } | undefined,
): boolean {
  return options?.validation ?? ctx.validation;
}

/**
 * Nombre de décimales, lu sur la représentation textuelle du nombre (notation exponentielle
 * comprise), jamais par multiplication flottante.
 */
export function countDecimals(value: number): number {
  const [mantissa = '', exponent = '0'] = String(value).toLowerCase().split('e');
  const fraction = mantissa.split('.')[1] ?? '';
  return Math.max(0, fraction.length - Number(exponent));
}

export function checkAmount(issues: ValidationIssue[], field: string, value: unknown): void {
  // Doc (Référence, POST /payments, amount) : requis, « 2 décimales maximum » ; positif
  // (message d'erreur documenté : « amount must be a positive number »).
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    issues.push({ field, message: 'nombre strictement positif requis' });
    return;
  }
  if (countDecimals(value) > 2) issues.push({ field, message: '2 décimales maximum' });
}

export function checkRequiredString(
  issues: ValidationIssue[],
  field: string,
  value: unknown,
): void {
  if (typeof value !== 'string') issues.push({ field, message: 'chaîne requise' });
}

export function checkOptionalString(
  issues: ValidationIssue[],
  field: string,
  value: unknown,
): void {
  if (value !== undefined && typeof value !== 'string')
    issues.push({ field, message: 'chaîne attendue' });
}

export function checkOptionalBoolean(
  issues: ValidationIssue[],
  field: string,
  value: unknown,
): void {
  if (value !== undefined && typeof value !== 'boolean')
    issues.push({ field, message: 'booléen attendu' });
}

export function checkOptionalPlainObject(
  issues: ValidationIssue[],
  field: string,
  value: unknown,
): void {
  if (value !== undefined && !isPlainObject(value))
    issues.push({ field, message: 'objet attendu' });
}

export function checkOptionalEnum(
  issues: ValidationIssue[],
  field: string,
  value: unknown,
  allowed: readonly string[],
): void {
  if (value !== undefined && !(typeof value === 'string' && allowed.includes(value))) {
    issues.push({ field, message: `valeur attendue : ${allowed.join(', ')}` });
  }
}

/** Champs communs à POST /payments et POST /subscriptions. */
export function checkPaymentRouting(
  issues: ValidationIssue[],
  input: Record<string, unknown>,
): void {
  // Doc (Référence) : customerName et customerPhone requis.
  checkRequiredString(issues, 'customerName', input['customerName']);
  checkRequiredString(issues, 'customerPhone', input['customerPhone']);
  for (const field of ['customerEmail', 'description', 'returnUrl', 'webhookUrl', 'operator']) {
    checkOptionalString(issues, field, input[field]);
  }
  // Doc (Référence) : metadata est un objet libre.
  checkOptionalPlainObject(issues, 'metadata', input['metadata']);
  checkOptionalBoolean(issues, 'sandbox', input['sandbox']);
  // Doc (Référence) : valeurs possibles de country, currency, paymentMethod, transactionType.
  checkOptionalEnum(issues, 'country', input['country'], COUNTRIES);
  checkOptionalEnum(issues, 'currency', input['currency'], CURRENCIES);
  checkOptionalEnum(issues, 'paymentMethod', input['paymentMethod'], PAYMENT_METHOD_INPUTS);
  checkOptionalEnum(issues, 'transactionType', input['transactionType'], TRANSACTION_TYPES);

  const country = input['country'];
  const phone = input['customerPhone'];

  // Doc (Premier paiement, « Le pays est déduit du numéro de téléphone ») : sans country,
  // customerPhone doit inclure l'indicatif international.
  if (country === undefined && typeof phone === 'string' && !INTERNATIONAL_PHONE.test(phone)) {
    issues.push({
      field: 'customerPhone',
      message: 'format international requis sans country (ex. +22890123456)',
    });
  }

  // Doc (Référence, currency) : GNF seulement pour un client en Guinée-Conakry (country GN).
  if (input['currency'] === 'GNF' && country !== undefined && country !== 'GN') {
    issues.push({ field: 'currency', message: 'GNF exige country GN (Guinée-Conakry)' });
  }

  if (input['transactionType'] === 'USSD_PROMPT') {
    // Doc (Prompt USSD) : « Ce mode n'est disponible qu'en MOBILE_MONEY ».
    const method = input['paymentMethod'];
    if (method !== undefined && method !== 'MOBILE_MONEY') {
      issues.push({ field: 'paymentMethod', message: 'USSD_PROMPT exige MOBILE_MONEY' });
    }
    // Doc (Prompt USSD, « Champs spécifiques ») : operator requis pour les numéros hors Togo.
    // Contrôlé seulement si country est explicite : sinon le pays est déduit par l'API.
    if (typeof country === 'string' && country !== 'TG' && input['operator'] === undefined) {
      issues.push({ field: 'operator', message: 'requis en USSD_PROMPT hors Togo' });
    }
  }
}

export function checkIntegerRange(
  issues: ValidationIssue[],
  field: string,
  value: unknown,
  min: number,
  max: number,
): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    issues.push({ field, message: `entier entre ${min} et ${max}` });
  }
}

export const ENVIRONMENTS: readonly string[] = ['production', 'sandbox'];
export const GATEWAY_CODES: readonly string[] = ['PAYGATE_GLOBAL', 'MONEYFUSION', 'KKIAPAY'];
export const PAYMENT_METHODS: readonly string[] = ['CARD', 'MOBILE_MONEY'];

/**
 * Doc (Référence, filtres from/to) : date ISO 8601. Une chaîne est transmise telle quelle :
 * seules les valeurs non interprétables sont refusées, le serveur tranche le reste.
 */
export function checkOptionalDate(issues: ValidationIssue[], field: string, value: unknown): void {
  if (value === undefined) return;
  const valid =
    value instanceof Date
      ? !Number.isNaN(value.getTime())
      : typeof value === 'string' && !Number.isNaN(Date.parse(value));
  if (!valid) issues.push({ field, message: 'date ISO 8601 ou objet Date valide attendu' });
}
