import type { GatewayCode, IsoDateString, OpenString } from './common';

/** `UNKNOWN` signifie « aucune métrique récente », PAS « en panne ». */
export type GatewayHealthStatus = OpenString<'UP' | 'DEGRADED' | 'DOWN' | 'UNKNOWN'>;

export interface GatewayHealth {
  readonly gatewayCode: OpenString<GatewayCode>;
  readonly status: GatewayHealthStatus;
  readonly latencyMsAvg: number | null;
  /** Entre 0 et 1. */
  readonly successRate: number | null;
  readonly sampledAt: IsoDateString | null;
}
