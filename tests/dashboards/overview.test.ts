import { describe, it, expect } from 'vitest';
import { GlobalConfigSchema, InputsConfigSchema, type InputsConfig } from '../../src/config/schemas/config.schema.js';
import { generateDashboard, type GrafanaDashboard, type GrafanaPanel } from '../../src/dashboards/index.js';
import type { OutputKey } from '../../src/dashboards/model.js';
import { OVERVIEW } from '../../src/dashboards/overview.js';
import { demoInputs } from '../demo/config.js';

const global = GlobalConfigSchema.parse({});

function overview(inputs: InputsConfig, pairedPlex: number[] = [], options: { selfMetrics?: boolean; output?: OutputKey } = {}): GrafanaDashboard {
  const pairs = new Map(pairedPlex.map((id): [number, number[]] => [id, (inputs.tautulli ?? []).map((t) => t.id)]));
  const config = { inputs, global: { ...global, selfMetrics: { ...global.selfMetrics, enabled: options.selfMetrics ?? true } } };
  return generateDashboard({ kind: 'overview', output: options.output ?? 'influxdb1', config, pairedPlex: pairs, version: '9.9.9' });
}

function panel(dashboard: GrafanaDashboard, title: string): GrafanaPanel | undefined {
  return dashboard.panels.find((p) => p.title === title);
}

/** Measurement and server each target of a panel reads. */
function sources(dashboard: GrafanaDashboard, title: string): string[] {
  return (panel(dashboard, title)?.targets ?? []).map((target) => {
    const query = String(target.query);
    const server = /"server" = '(\d+)'/.exec(query)?.[1];
    return `${/FROM "([^"]+)"/.exec(query)?.[1]}${server ? ` ${server}` : ''}`;
  });
}

function withPlex(inputs: InputsConfig, plex: Record<string, unknown>): InputsConfig {
  return { ...inputs, plex: InputsConfigSchema.parse({ plex: [{ id: 1, url: 'http://plex.test', token: 't', ...plex }] }).plex };
}

const minimal = InputsConfigSchema.parse({ sonarr: [{ id: 1, url: 'http://sonarr.test', apiKey: 'k', queue: { enabled: true } }] });

describe('Overview', () => {
  it('matches the full snapshot', async () => {
    await expect(`${JSON.stringify(overview(demoInputs(), [1]), null, 2)}\n`).toMatchFileSnapshot('__snapshots__/overview-influxdb1-full.json');
  });

  it('matches the minimal snapshot', async () => {
    const dashboard = overview(minimal, [], { selfMetrics: false });

    expect(dashboard.panels.map((p) => [p.title, p.gridPos])).toEqual([
      ['Now', { x: 0, y: 0, w: 24, h: 1 }],
      ['Downloads', { x: 0, y: 1, w: 12, h: 4 }],
      ['Stuck downloads', { x: 12, y: 1, w: 12, h: 4 }],
      ['Download queue', { x: 0, y: 5, w: 24, h: 8 }],
    ]);
    await expect(`${JSON.stringify(dashboard, null, 2)}\n`).toMatchFileSnapshot('__snapshots__/overview-influxdb1-minimal.json');
  });

  it('fills every line of the full dashboard', () => {
    const lines = new Map<number, number>();
    for (const p of overview(demoInputs(), [1]).panels) {
      lines.set(p.gridPos.y, (lines.get(p.gridPos.y) ?? 0) + p.gridPos.w);
    }

    expect([...lines.values()].every((width) => width === 24)).toBe(true);
  });

  it('leaves health messages out of QuestDB, where a healthy server never creates their column', () => {
    const alerts = panel(overview(demoInputs(), [1], { output: 'questdb' }), 'Health alerts');

    expect(alerts?.targets?.map((t) => /FROM "([^"]+)"/.exec(String(t.rawSql))?.[1])).toEqual(['Bazarr', 'Varken']);
  });

  it('excludes paired Plex from streaming panels', () => {
    const paired = overview(demoInputs(), [1]);

    for (const title of ['Streams', 'Bandwidth', 'Now playing', 'Streams · 24 h', 'Plays per day', 'Top users', 'Most watched', 'Direct play vs transcode']) {
      expect(sources(paired, title), title).not.toContain('Plex 1');
    }
    expect(sources(paired, 'Media server CPU / RAM · 24 h')).toEqual(['Plex 1']);
    expect(sources(overview(demoInputs(), []), 'Streams')).toEqual(['Tautulli 1', 'Plex 1', 'Jellyfin 1', 'Emby 1']);
  });

  it('reads paired Plex where Tautulli does not collect the same data', () => {
    const inputs = demoInputs();
    for (const tautulli of inputs.tautulli ?? []) {
      tautulli.history.enabled = false;
    }
    const noHistory = overview(inputs, [1]);

    expect(sources(noHistory, 'Plays per day')).toContain('Plex 1');
    expect(sources(noHistory, 'Streams')).not.toContain('Plex 1');

    for (const tautulli of inputs.tautulli ?? []) {
      tautulli.history.enabled = true;
      tautulli.activity.enabled = false;
    }
    const noActivity = overview(inputs, [1]);

    expect(sources(noActivity, 'Streams')).toContain('Plex 1');
    expect(sources(noActivity, 'Plays per day')).not.toContain('Plex 1');
  });

  it('keeps Plex resources when its sessions are off', () => {
    const dashboard = overview(withPlex({}, { sessions: { enabled: false }, status: { enabled: true } }));

    expect(panel(dashboard, 'Streams')).toBeUndefined();
    expect(sources(dashboard, 'Media server CPU / RAM · 24 h')).toEqual(['Plex 1']);
  });

  it('falls back to Tautulli hour buckets on InfluxDB 1', () => {
    const hourly = panel(overview(demoInputs()), 'Plays by hour of day (last 30 days)');

    expect(hourly?.type).toBe('barchart');
    expect(String(hourly?.targets?.[0].query)).toContain(`"type" = 'PlaysByHourOfDay'`);

    const inputs = demoInputs();
    for (const tautulli of inputs.tautulli ?? []) {
      tautulli.stats.enabled = false;
    }
    expect(overview(inputs).panels.some((p) => p.title.startsWith('Plays by hour'))).toBe(false);
  });

  it('drops self-metrics panels when self-metrics are off', () => {
    const dashboard = overview(demoInputs(), [], { selfMetrics: false });

    expect(panel(dashboard, 'Healthy collectors')).toBeUndefined();
    expect(sources(dashboard, 'Health alerts')).not.toContain('Varken');
    expect(sources(overview(demoInputs()), 'Health alerts')).toContain('Varken');
  });

  it('prefers Overseerr for latest requests and maps each status vocabulary', () => {
    const inputs = demoInputs();
    const both = panel(overview(inputs), 'Latest requests');
    const ombiOnly = panel(overview({ ...inputs, overseerr: undefined }), 'Latest requests');
    const mappings = (p: GrafanaPanel | undefined): unknown => JSON.stringify(p?.fieldConfig);

    expect(sources(overview(inputs), 'Latest requests')).toEqual(['Overseerr 1']);
    expect(String(ombiOnly?.targets?.[0].query)).toContain('FROM "Ombi"');
    expect(mappings(both)).toContain('declined');
    expect(mappings(ombiOnly)).toContain('denied');
  });

  it('drops the period band without a period source', () => {
    expect(overview(minimal).panels.some((p) => p.type === 'row' && p.title === 'Over the period')).toBe(false);
    expect(
      overview(demoInputs())
        .panels.filter((p) => p.type === 'row')
        .map((p) => p.title),
    ).toEqual(['Now', 'Over the period']);
  });

  const spec = (key: string): (typeof OVERVIEW.bands)[number]['panels'][number] => {
    const found = OVERVIEW.bands.flatMap((band) => band.panels).find((p) => p.key === key);
    if (!found) {
      throw new Error(`no panel ${key}`);
    }
    return found;
  };

  it('draws hour by weekday as a matrix, wider than its fallback', () => {
    const plays = spec('plays-by-hour');
    const [buckets, fallback] = plays.variants;
    const template = { ...plays.grafana, ...buckets.grafana };
    const ids = (template.transformations ?? []).map((t) => (t as { id: string }).id);

    expect(buckets.query.shape).toBe('timeBuckets');
    expect(buckets.size).toEqual([24, 10]);
    expect(template.type).toBe('table');
    expect(ids).toEqual(['merge', 'groupBy', 'sortBy', 'groupingToMatrix', 'sortBy', 'organize']);
    expect(JSON.stringify(template)).toContain('"valueField":"count (sum)"');
    expect(fallback.size).toEqual([8, 8]);
  });

  it('counts health messages where the output cannot return them', () => {
    const [messages, counts] = spec('health-alerts').variants;
    const healthIssue = (variant: typeof messages): unknown => variant.sources.find((s) => s.type === 'HealthIssue')?.fields;

    expect(messages.complete).toBe(true);
    expect(healthIssue(messages)).toEqual([{ name: 'message', kind: 'string', optional: true }]);
    expect(healthIssue(counts)).toEqual([{ name: 'message', kind: 'string', agg: 'count', optional: true }]);
    expect(counts.sources.length).toBe(messages.sources.length);
  });

  describe.each(['influxdb2', 'victoriametrics', 'timescaledb', 'questdb'] as const)('on %s', (output) => {
    it('matches the full and minimal snapshots', async () => {
      await expect(`${JSON.stringify(overview(demoInputs(), [1], { output }), null, 2)}\n`).toMatchFileSnapshot(`__snapshots__/overview-${output}-full.json`);
      await expect(`${JSON.stringify(overview(minimal, [], { selfMetrics: false, output }), null, 2)}\n`).toMatchFileSnapshot(
        `__snapshots__/overview-${output}-minimal.json`,
      );
    });

    it('fills every line of the full dashboard', () => {
      const lines = new Map<number, number>();
      for (const p of overview(demoInputs(), [1], { output }).panels) {
        lines.set(p.gridPos.y, (lines.get(p.gridPos.y) ?? 0) + p.gridPos.w);
      }

      expect([...lines.values()].every((width) => width === 24)).toBe(true);
    });
  });

  it('leaves string panels out of VictoriaMetrics and joins its table labels', () => {
    const dashboard = overview(demoInputs(), [1], { output: 'victoriametrics' });
    const titles = dashboard.panels.map((p) => p.title);
    const first = (title: string): unknown => (panel(dashboard, title)?.transformations as { id: string }[] | undefined)?.[0]?.id;

    for (const title of ['Recently added', 'Latest requests', 'This week', 'Most watched']) {
      expect(titles, title).not.toContain(title);
    }
    expect(panel(dashboard, 'Health alerts')?.targets?.some((t) => String(t.expr).includes('_message'))).toBe(false);
    expect(panel(dashboard, 'Health alerts')?.targets?.length).toBe(2);
    expect(first('Now playing')).toBe('joinByLabels');
    expect(first('Top users')).toBe('joinByLabels');
    expect(first('Streams')).toBe('reduce');
    expect(titles).toContain('Plays by hour of day (last 30 days)');
  });

  it('counts health messages on timescaledb', () => {
    const alerts = panel(overview(demoInputs(), [1], { output: 'timescaledb' }), 'Health alerts');
    const sql = (alerts?.targets ?? []).map((t) => String(t.rawSql));

    expect(sql.length).toBe(7);
    expect(sql.filter((q) => q.includes("'HealthIssue'")).every((q) => /count\(fields->>'message'\)/.test(q))).toBe(true);
  });
});
