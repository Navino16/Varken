import { InputsConfigSchema, type InputsConfig } from '../../src/config/schemas/config.schema.js';
import type { PlexPairing } from '../../src/dashboards/model.js';
import { getInputPluginRegistry } from '../../src/plugins/inputs/index.js';

function enableAll(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(enableAll);
    return;
  }
  if (value === null || typeof value !== 'object') {
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.enabled === 'boolean') {
    record.enabled = true;
  }
  Object.values(record).forEach(enableAll);
}

/** One instance (id 1) of every registered input plugin, every collector enabled, so new collectors join the demo. */
export function demoInputs(): InputsConfig {
  const raw = Object.fromEntries(
    [...getInputPluginRegistry().keys()].map((key) => [key, [{ id: 1, url: `http://${key}.demo:80`, apiKey: 'demo', token: 'demo' }]]),
  );
  const inputs = InputsConfigSchema.parse(raw);
  enableAll(inputs);
  return inputs;
}

function setIntervals(value: unknown, stepSeconds: number): void {
  if (Array.isArray(value)) {
    value.forEach((item) => {
      setIntervals(item, stepSeconds);
    });
    return;
  }
  if (value === null || typeof value !== 'object') {
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.intervalSeconds === 'number') {
    record.intervalSeconds = stepSeconds;
  }
  Object.values(record).forEach((item) => {
    setIntervals(item, stepSeconds);
  });
}

/** The demo inputs collecting once per seeded step, so the dashboards' "last collection" windows find the seeded points. */
export function demoInputsAtStep(stepSeconds: number): InputsConfig {
  const inputs = demoInputs();
  setIntervals(inputs, stepSeconds);
  return inputs;
}

/** Every Plex instance watched by every Tautulli instance, as the demo data is written. */
export function demoPairing(inputs: InputsConfig): PlexPairing {
  const tautullis = (inputs.tautulli ?? []).map((instance) => instance.id);
  return new Map(tautullis.length === 0 ? [] : (inputs.plex ?? []).map((instance) => [instance.id, tautullis]));
}
