import { type OutputKey, type Query, type ResolvedSource, TABLE_SHAPES } from '../model.js';
import { flux } from './flux.js';
import { influxql } from './influxql.js';
import { resultKind } from './kinds.js';
import { metricsql } from './metricsql.js';
import { questdb, timescaledb } from './sql.js';
import type { Translator } from './types.js';

export { resultKind } from './kinds.js';
export type { GrafanaTarget, TargetContext, Translator } from './types.js';
export { DATASOURCE_UID } from './types.js';

const TRANSLATORS: Record<OutputKey, Translator> = { influxdb1: influxql, influxdb2: flux, victoriametrics: metricsql, questdb, timescaledb };

export function getTranslator(output: OutputKey): Translator {
  const translator = TRANSLATORS[output];
  if (!translator) {
    throw new Error(`No dashboard translator for output ${output}`);
  }
  return translator;
}

function readableStrings(translator: Translator, query: Query, sources: ResolvedSource[]): ResolvedSource[] {
  switch (translator.strings) {
    case 'all':
      return sources;
    case 'none':
      return sources.filter((source) => source.spec.fields.every((field) => field.kind !== 'string'));
    case 'tables':
      return TABLE_SHAPES.has(query.shape) ? sources : sources.filter((source) => source.spec.fields.every((field) => resultKind(field, query) === 'number'));
  }
}

/** Sources the translator can query for this shape, without the fields it cannot read. */
export function usableSources(translator: Translator, query: Query, sources: ResolvedSource[]): ResolvedSource[] {
  if (!translator.shapes.has(query.shape)) {
    return [];
  }
  const readable = readableStrings(translator, query, sources);
  if (translator.absentColumns !== 'error') {
    return readable;
  }
  return readable
    .map((source) => ({ ...source, spec: { ...source.spec, fields: source.spec.fields.filter((field) => !field.optional) } }))
    .filter((source) => source.spec.fields.length > 0);
}
