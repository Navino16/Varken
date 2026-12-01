import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseDashboardArgs, runDashboardCommand, UsageError, type DashboardCommandIo } from '../../src/cli/dashboard.js';
import { ConfigurationMissingError } from '../../src/config/errors.js';
import { VarkenConfigSchema, type VarkenConfig } from '../../src/config/schemas/config.schema.js';
import { buildDashboards, type DashboardRequest } from '../../src/dashboards/delivery.js';

vi.mock('../../src/dashboards/delivery.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/dashboards/delivery.js')>()),
  buildDashboards: vi.fn(async (_config: unknown, requests: DashboardRequest[]) =>
    requests.map((request) => ({ ...request, dashboard: { uid: `varken-${request.kind}-${request.output}` } })),
  ),
}));

const config: VarkenConfig = VarkenConfigSchema.parse({
  outputs: { influxdb1: { url: 'influx' }, questdb: { url: 'questdb' } },
  inputs: { sonarr: [{ id: 1, url: 'http://sonarr.test', apiKey: 'key' }] },
});

let out: string[];
let err: string[];
let files: Map<string, string>;
let io: DashboardCommandIo;
const loadConfig = vi.fn((_folder: string): VarkenConfig => config);

const run = (argv: string[], env: NodeJS.ProcessEnv = {}): Promise<number> => runDashboardCommand(argv, env, io, loadConfig);

beforeEach(() => {
  out = [];
  err = [];
  files = new Map();
  io = {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    writeFile: async (file, content) => {
      files.set(file, content);
    },
  };
  loadConfig.mockClear();
  loadConfig.mockImplementation(() => config);
  vi.mocked(buildDashboards).mockClear();
});

describe('parseDashboardArgs', () => {
  it('defaults to every kind', () => {
    expect(parseDashboardArgs([])).toEqual({ kinds: ['overview', 'detailed'], help: false });
  });

  it('merges repeated options without duplicates', () => {
    expect(parseDashboardArgs(['--kind', 'detailed', '--kind', 'overview', '--kind', 'detailed', '--output', 'questdb', '--output', 'questdb'])).toEqual({
      outputs: ['questdb'],
      kinds: ['detailed', 'overview'],
      help: false,
    });
    expect(parseDashboardArgs(['--kind', 'detailed', '--kind', 'all'])).toEqual({ kinds: ['detailed', 'overview'], help: false });
  });

  it('reads every option', () => {
    expect(parseDashboardArgs(['--output', 'influxdb2', '--output', 'questdb', '--kind', 'detailed', '--out-dir', '/tmp/x'])).toEqual({
      outputs: ['influxdb2', 'questdb'],
      kinds: ['detailed'],
      outDir: '/tmp/x',
      help: false,
    });
    expect(parseDashboardArgs(['--kind', 'all', '-h'])).toEqual({ kinds: ['overview', 'detailed'], help: true });
  });

  it.each([[['--kind', 'weekly']], [['--output']], [['--output', 'mysql']], [['--verbose']], [['--out-dir']], [['--out-dir', '--kind']], [['--output', '-h']]])(
    'rejects %j',
    (argv) => {
      expect(() => parseDashboardArgs(argv)).toThrow(UsageError);
    },
  );
});

describe('runDashboardCommand', () => {
  it('prints a single dashboard on stdout', async () => {
    expect(await run(['--output', 'influxdb1', '--kind', 'overview'])).toBe(0);
    expect(JSON.parse(out.join(''))).toEqual({ uid: 'varken-overview-influxdb1' });
    expect(files.size).toBe(0);
    expect(loadConfig).toHaveBeenCalledWith('./config');
  });

  it('writes one file per dashboard into the data folder by default', async () => {
    expect(await run([], { CONFIG_FOLDER: '/cfg' })).toBe(0);
    expect([...files.keys()]).toEqual([
      'data/dashboards/varken-overview-influxdb1.json',
      'data/dashboards/varken-detailed-influxdb1.json',
      'data/dashboards/varken-overview-questdb.json',
      'data/dashboards/varken-detailed-questdb.json',
    ]);
    expect(JSON.parse(files.get('data/dashboards/varken-detailed-questdb.json') ?? '')).toEqual({ uid: 'varken-detailed-questdb' });
    expect(out).toEqual([]);
    expect(err.join('')).toContain('data/dashboards/varken-overview-questdb.json');
    expect(loadConfig).toHaveBeenCalledWith('/cfg');
  });

  it('follows DATA_FOLDER', async () => {
    expect(await run(['--output', 'questdb'], { DATA_FOLDER: '/data' })).toBe(0);
    expect([...files.keys()]).toEqual(['/data/dashboards/varken-overview-questdb.json', '/data/dashboards/varken-detailed-questdb.json']);
  });

  it('writes a single dashboard to a file when an out-dir is given', async () => {
    expect(await run(['--out-dir', 'out', '--output', 'influxdb1', '--kind', 'overview'])).toBe(0);
    expect([...files.keys()]).toEqual(['out/varken-overview-influxdb1.json']);
    expect(out).toEqual([]);
  });

  it('rejects an output the config does not have', async () => {
    expect(await run(['--output', 'timescaledb'])).toBe(1);
    expect(err.join('')).toContain('influxdb1, questdb');
    expect(files.size).toBe(0);
    expect(out).toEqual([]);
    expect(buildDashboards).not.toHaveBeenCalled();
  });

  it('prints the usage after a usage error', async () => {
    expect(await run(['--kind', 'weekly'])).toBe(1);
    expect(err.join('')).toContain('Usage: varken dashboard');
    expect(loadConfig).not.toHaveBeenCalled();
  });

  it('prints the usage on --help', async () => {
    expect(await run(['--help'])).toBe(0);
    expect(out.join('')).toContain('Usage: varken dashboard');
    expect(loadConfig).not.toHaveBeenCalled();
  });

  it('reports a missing config', async () => {
    loadConfig.mockImplementation(() => {
      throw new ConfigurationMissingError('Configuration template created', 'template_created', '/cfg/varken.yaml');
    });
    expect(await run([])).toBe(1);
    expect(err.join('')).toContain('/cfg/varken.yaml');
  });

  it('reports an invalid config', async () => {
    loadConfig.mockImplementation(() => {
      throw new Error('Configuration validation failed: outputs');
    });
    expect(await run([])).toBe(1);
    expect(err.join('')).toContain('Configuration validation failed: outputs');
    expect(files.size).toBe(0);
  });
});

describe('runDashboardCommand defaults', () => {
  it('reads varken.yaml and writes to the process streams and the file system', async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'varken-cli-'));
    await fs.writeFile(
      path.join(folder, 'varken.yaml'),
      'outputs:\n  influxdb1:\n    url: influx\ninputs:\n  sonarr:\n    - id: 1\n      url: http://sonarr.test\n      apiKey: key\n',
    );
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      expect(await runDashboardCommand(['--kind', 'overview'], { CONFIG_FOLDER: folder })).toBe(0);
      expect(JSON.parse(String(stdout.mock.calls[0][0]))).toEqual({ uid: 'varken-overview-influxdb1' });
      expect(await runDashboardCommand([], { CONFIG_FOLDER: folder, DATA_FOLDER: folder })).toBe(0);
      const written = await fs.readFile(path.join(folder, 'dashboards', 'varken-detailed-influxdb1.json'), 'utf8');
      expect(JSON.parse(written)).toEqual({ uid: 'varken-detailed-influxdb1' });
      expect(await runDashboardCommand(['--bogus'])).toBe(1);
      expect(stderr.mock.calls.map(([text]) => String(text)).join('')).toContain('Unknown option --bogus');
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
      await fs.rm(folder, { recursive: true, force: true });
    }
  });
});
