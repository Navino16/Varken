import { describe, it, expect } from 'vitest';
import { VarkenConfigSchema } from '../../src/config/schemas/config.schema.js';

const base = {
  outputs: { influxdb1: { url: 'influx' } },
  inputs: { sonarr: [{ id: 1, url: 'http://sonarr.test', apiKey: 'key' }] },
};

const grafana = { url: 'http://grafana:3000', token: 'glsa_token', dashboards: [{ output: 'influxdb1', datasource: 'influx-v1' }] };

const issues = (raw: unknown): string[] => {
  const result = VarkenConfigSchema.safeParse(raw);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
};

describe('grafana section', () => {
  it('is optional', () => {
    expect(VarkenConfigSchema.parse(base).grafana).toBeUndefined();
  });

  it('defaults verifySsl off and both kinds', () => {
    expect(VarkenConfigSchema.parse({ ...base, grafana }).grafana).toEqual({
      url: 'http://grafana:3000',
      token: 'glsa_token',
      verifySsl: false,
      dashboards: [{ output: 'influxdb1', datasource: 'influx-v1', kinds: ['overview', 'detailed'] }],
    });
  });

  it('keeps a folder and explicit kinds', () => {
    const parsed = VarkenConfigSchema.parse({
      ...base,
      grafana: { ...grafana, folder: 'Varken', dashboards: [{ output: 'influxdb1', datasource: 'ds', kinds: ['detailed'] }] },
    });
    expect(parsed.grafana?.folder).toBe('Varken');
    expect(parsed.grafana?.dashboards[0].kinds).toEqual(['detailed']);
  });

  it('rejects an output that is not configured', () => {
    expect(issues({ ...base, grafana: { ...grafana, dashboards: [{ output: 'questdb', datasource: 'ds' }] } })).toEqual([
      'grafana.dashboards.0.output: output questdb is not configured',
    ]);
  });

  it('rejects an output listed twice', () => {
    expect(issues({ ...base, grafana: { ...grafana, dashboards: [grafana.dashboards[0], { output: 'influxdb1', datasource: 'other' }] } })).toEqual([
      'grafana.dashboards.1.output: output influxdb1 is listed twice',
    ]);
  });

  it.each([
    ['a URL without scheme', { ...grafana, url: 'grafana:3000' }],
    ['no dashboards', { ...grafana, dashboards: [] }],
    ['an empty token', { ...grafana, token: '' }],
    ['no kinds', { ...grafana, dashboards: [{ output: 'influxdb1', datasource: 'ds', kinds: [] }] }],
    ['an unknown kind', { ...grafana, dashboards: [{ output: 'influxdb1', datasource: 'ds', kinds: ['weekly'] }] }],
  ])('rejects %s', (_name, section) => {
    expect(issues({ ...base, grafana: section }).length).toBeGreaterThan(0);
  });
});
