import { describe, expect, it, vi } from 'vitest';
import { createLog, createWarningEmitter } from '../../../src/core/logger';
import type { Logger } from '../../../src/core/logger';

const KEY = `sk_live+odd/${'z'.repeat(20)}`;

function recordingLogger(): Logger & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  const record =
    (level: string) =>
    (...args: unknown[]): void => {
      calls.push([level, ...args]);
    };
  return {
    calls,
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  };
}

const throwsError = (): void => {
  throw new Error('cassé');
};

const throwsText = (): void => {
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- vérifie une valeur non Error
  throw 'texte';
};

describe('createLog', () => {
  it('filtre par niveau', () => {
    const logger = recordingLogger();
    const log = createLog(logger, 'warn', []);
    log('debug', 'invisible');
    log('info', 'invisible');
    log('warn', 'visible');
    log('error', 'visible');
    expect(logger.calls.map((c) => c[0])).toEqual(['warn', 'error']);
  });

  it('off : rien', () => {
    const logger = recordingLogger();
    createLog(logger, 'off', [])('error', 'x');
    expect(logger.calls).toHaveLength(0);
  });

  it('préfixe, masque la clé exacte et les PII, sans données si absentes', () => {
    const logger = recordingLogger();
    const log = createLog(logger, 'debug', [KEY]);
    log('debug', `clé ${KEY}`, { customerPhone: '+22890123456', note: KEY });
    log('info', 'simple');
    expect(logger.calls[0]).toEqual([
      'debug',
      '[passerelle] clé sk_****zzzz',
      { customerPhone: '+228****3456', note: 'sk_****zzzz' },
    ]);
    expect(logger.calls[1]).toEqual(['info', '[passerelle] simple']);
    expect(JSON.stringify(logger.calls)).not.toContain(KEY);
  });

  it('un logger qui lève ne casse rien', () => {
    const broken: Logger = {
      debug: throwsError,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    };
    expect(() => {
      createLog(broken, 'debug', [])('debug', 'x');
    }).not.toThrow();
  });
});

describe('createWarningEmitter', () => {
  it('onWarning reçoit chaque avertissement', () => {
    const onWarning = vi.fn();
    const emit = createWarningEmitter(vi.fn(), onWarning);
    emit({ message: 'w-onwarning', source: 'api' });
    emit({ message: 'w-onwarning', source: 'api' });
    expect(onWarning).toHaveBeenCalledTimes(2);
  });

  it('sans onWarning : un seul log par message distinct', () => {
    const log = vi.fn();
    const emit = createWarningEmitter(log, undefined);
    emit({ message: 'w-dedup', source: 'api' });
    emit({ message: 'w-dedup', source: 'api' });
    emit({ message: 'w-dedup', source: 'sdk' });
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith('warn', 'w-dedup', { source: 'api' });
  });

  it('dédoublonnage partagé entre émetteurs du processus', () => {
    const first = vi.fn();
    const second = vi.fn();
    createWarningEmitter(first, undefined)({ message: 'w-partage', source: 'api' });
    createWarningEmitter(second, undefined)({ message: 'w-partage', source: 'api' });
    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
  });

  it('un onWarning qui lève est journalisé en error', () => {
    const log = vi.fn();
    createWarningEmitter(log, throwsError)({ message: 'w-casse', source: 'api' });
    createWarningEmitter(log, throwsText)({ message: 'w-casse-2', source: 'api' });
    expect(log).toHaveBeenNthCalledWith(1, 'error', expect.any(String), { error: 'cassé' });
    expect(log).toHaveBeenNthCalledWith(2, 'error', expect.any(String), {
      error: 'valeur non Error',
    });
  });
});
