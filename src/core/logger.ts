import { redactString, redactValue } from './redact';
import type { LogLevel } from './request';

export type LogLevelSetting = LogLevel | 'off';

/** Interface minimale, compatible console, pino et winston. */
export interface Logger {
  debug(message: string, data?: Readonly<Record<string, unknown>>): void;
  info(message: string, data?: Readonly<Record<string, unknown>>): void;
  warn(message: string, data?: Readonly<Record<string, unknown>>): void;
  error(message: string, data?: Readonly<Record<string, unknown>>): void;
}

export interface PasserelleWarning {
  readonly message: string;
  /** `api` : en-tête Passerelle-Warning. `sdk` : avertissement émis par le SDK. */
  readonly source: 'api' | 'sdk';
}

export type LogFunction = (
  level: LogLevel,
  message: string,
  data?: Readonly<Record<string, unknown>>,
) => void;

export const LOG_LEVELS: readonly LogLevelSetting[] = ['debug', 'info', 'warn', 'error', 'off'];

const RANK: Readonly<Record<LogLevelSetting, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  off: 100,
};

/** Journalisation filtrée par niveau, toujours masquée (secrets exacts compris). */
export function createLog(
  logger: Logger,
  threshold: LogLevelSetting,
  secrets: readonly string[],
): LogFunction {
  return (level, message, data) => {
    if (RANK[level] < RANK[threshold]) return;
    const text = `[passerelle] ${redactString(message, secrets)}`;
    try {
      if (data === undefined) logger[level](text);
      else logger[level](text, redactValue(data, secrets) as Readonly<Record<string, unknown>>);
    } catch {
      // Un logger défaillant ne doit jamais interrompre une opération de paiement.
    }
  };
}

// Partagé par tous les clients du processus : un message distinct n'est journalisé qu'une fois.
const loggedWarnings = new Set<string>();

/**
 * onWarning reçoit chaque avertissement. Sans callback, chaque message distinct est
 * journalisé une seule fois par processus, pour ne pas inonder les logs.
 */
export function createWarningEmitter(
  log: LogFunction,
  onWarning: ((warning: PasserelleWarning) => void) | undefined,
): (warning: PasserelleWarning) => void {
  return (warning) => {
    if (onWarning !== undefined) {
      try {
        onWarning(warning);
      } catch (error) {
        log('error', 'Le callback onWarning a levé une exception, ignorée.', {
          error: error instanceof Error ? error.message : 'valeur non Error',
        });
      }
      return;
    }
    const key = `${warning.source}:${warning.message}`;
    if (loggedWarnings.has(key)) return;
    loggedWarnings.add(key);
    log('warn', warning.message, { source: warning.source });
  };
}
