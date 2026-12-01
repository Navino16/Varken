import { describe, it, expect } from 'vitest';
import { demoInputs, demoInputsAtStep, demoPairing } from './config.js';

function intervals(value: unknown, found: number[] = []): number[] {
  if (Array.isArray(value)) {
    value.forEach((item) => {
      intervals(item, found);
    });
  } else if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.intervalSeconds === 'number') {
      found.push(record.intervalSeconds);
    }
    Object.values(record).forEach((item) => {
      intervals(item, found);
    });
  }
  return found;
}

describe('demoInputsAtStep', () => {
  it('collects every collector once per seeded step', () => {
    const found = intervals(demoInputsAtStep(600));
    expect(found.length).toBeGreaterThan(50);
    expect(new Set(found)).toEqual(new Set([600]));
  });

  it('leaves the plain demo inputs alone', () => {
    demoInputsAtStep(600);
    expect(new Set(intervals(demoInputs())).size).toBeGreaterThan(1);
  });
});

describe('demoPairing', () => {
  it('has every Tautulli watch every Plex instance', () => {
    const inputs = demoInputs();
    const tautullis = (inputs.tautulli ?? []).map((instance) => instance.id);
    expect(tautullis.length).toBeGreaterThan(0);
    expect([...demoPairing(inputs)]).toEqual((inputs.plex ?? []).map((instance) => [instance.id, tautullis]));
  });

  it('pairs nothing without Tautulli or Plex', () => {
    expect(demoPairing({ sonarr: demoInputs().sonarr })).toEqual(new Map());
  });
});
