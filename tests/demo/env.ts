import { OUTPUT_TYPES, type OutputType } from '../integration/setup.js';

/** Outputs named by DEMO_OUTPUTS (comma-separated), every output when unset. */
export function selectedOutputs(): OutputType[] {
  const raw = process.env.DEMO_OUTPUTS?.trim();
  if (!raw) {
    return [...OUTPUT_TYPES];
  }
  const types = raw
    .split(',')
    .map((type) => type.trim())
    .filter((type) => type !== '');
  const unknown = types.filter((type) => !OUTPUT_TYPES.includes(type as OutputType));
  if (unknown.length > 0) {
    throw new Error(`Unknown DEMO_OUTPUTS: ${unknown.join(', ')} (expected ${OUTPUT_TYPES.join(', ')})`);
  }
  return types as OutputType[];
}

export function positiveNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive number, got "${raw}"`);
  }
  return value;
}
