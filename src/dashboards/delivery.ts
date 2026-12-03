import { OUTPUT_KEYS, type VarkenConfig } from '../config/schemas/config.schema.js';
import { generateDashboard, type GrafanaDashboard } from './generator.js';
import type { DashboardSpec, OutputKey } from './model.js';
import { resolvePairedPlex } from './pairing.js';
import { DATASOURCE_UID } from './translators/index.js';

export type DashboardKind = DashboardSpec['kind'];

export const KINDS: readonly DashboardKind[] = ['overview', 'detailed'];

export interface DashboardRequest {
  kind: DashboardKind;
  output: OutputKey;
}

export interface BuiltDashboard extends DashboardRequest {
  dashboard: GrafanaDashboard;
}

export function hostTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
}

export function configuredOutputs(config: Pick<VarkenConfig, 'outputs'>): OutputKey[] {
  return OUTPUT_KEYS.filter((output) => config.outputs[output] !== undefined);
}

/** Generates the requested dashboards with one Tautulli/Plex pairing lookup, in the host time zone. */
export async function buildDashboards(
  config: Pick<VarkenConfig, 'inputs' | 'global'>,
  requests: DashboardRequest[],
  version: string,
): Promise<BuiltDashboard[]> {
  if (requests.length === 0) {
    return [];
  }
  const pairedPlex = await resolvePairedPlex(config);
  const timezone = hostTimezone();
  return requests.map(({ kind, output }) => ({ kind, output, dashboard: generateDashboard({ kind, output, config, pairedPlex, version, timezone }) }));
}

function bind(value: unknown, uid: string): unknown {
  if (value === DATASOURCE_UID) {
    return uid;
  }
  if (Array.isArray(value)) {
    return value.map((item) => bind(item, uid));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, bind(item, uid)]));
  }
  return value;
}

/** The dashboard as the Grafana API stores it: datasource uid filled in, import placeholders removed. */
export function bindDatasource(dashboard: GrafanaDashboard, uid: string): Record<string, unknown> {
  const { __inputs, __requires, ...rest } = dashboard;
  return { ...(bind(rest, uid) as Record<string, unknown>), id: null };
}
