import type { LogLevel, RequestContext } from '../../../src/core/request';
import type { Transport, TransportRequest } from '../../../src/core/transport/types';

export const TEST_KEY = `sk_sandbox_${'k'.repeat(30)}SECR`;
export const PROD_KEY = `sk_${'p'.repeat(40)}PRD1`;
export const NOW = 1_700_000_000_000;

export interface FakeReply {
  status: number;
  body?: unknown;
  bodyText?: string;
  headers?: Record<string, string>;
}

export type FakeStep = FakeReply | Error;

export interface FakeTransport extends Transport {
  readonly requests: TransportRequest[];
}

/** Transport simulé : chaque appel consomme la prochaine étape (réponse ou erreur). */
export function fakeTransport(steps: FakeStep[]): FakeTransport {
  const queue = [...steps];
  const requests: TransportRequest[] = [];
  return {
    requests,
    send: (request) => {
      requests.push(request);
      const step = queue.shift();
      if (step === undefined) return Promise.reject(new Error('Plus de réponse simulée.'));
      if (step instanceof Error) return Promise.reject(step);
      return Promise.resolve({
        status: step.status,
        headers: step.headers ?? {},
        bodyText: step.bodyText ?? (step.body === undefined ? '' : JSON.stringify(step.body)),
      });
    },
  };
}

export interface LogEntry {
  level: LogLevel;
  message: string;
  data: Readonly<Record<string, unknown>> | undefined;
}

export interface TestContext {
  ctx: RequestContext;
  delays: number[];
  logs: LogEntry[];
  warnings: string[];
  sdkWarnings: string[];
}

export function createTestContext(
  transport: Transport,
  overrides: Partial<RequestContext> = {},
): TestContext {
  const delays: number[] = [];
  const logs: LogEntry[] = [];
  const warnings: string[] = [];
  const sdkWarnings: string[] = [];
  const ctx: RequestContext = {
    baseUrl: 'https://api.passerelle.abecedaire.tg',
    apiKey: TEST_KEY,
    keyEnvironment: 'sandbox',
    transport,
    timeoutMs: 60_000,
    maxRetries: 2,
    autoIdempotency: true,
    validation: true,
    userAgent: 'passerelle-sdk-typescript/test',
    defaultHeaders: {},
    log: (level, message, data) => {
      logs.push({ level, message, data });
    },
    emitWarning: (message) => {
      warnings.push(message);
    },
    emitSdkWarning: (message) => {
      sdkWarnings.push(message);
    },
    onRequest: undefined,
    onResponse: undefined,
    sleep: (ms) => {
      delays.push(ms);
      return Promise.resolve();
    },
    random: () => 0.5,
    now: () => NOW,
    ...overrides,
  };
  return { ctx, delays, logs, warnings, sdkWarnings };
}
