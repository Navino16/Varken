import fs from 'node:fs/promises';
import path from 'node:path';
import { ConfigLoader } from '../config/ConfigLoader.js';
import { ConfigurationMissingError } from '../config/errors.js';
import { OUTPUT_KEYS, type VarkenConfig } from '../config/schemas/config.schema.js';
import { buildDashboards, configuredOutputs, type DashboardKind, type DashboardRequest, KINDS } from '../dashboards/delivery.js';
import type { OutputKey } from '../dashboards/model.js';
import packageJson from '../../package.json' with { type: 'json' };

const VERSION: string = packageJson.version;

const OUTPUTS: readonly OutputKey[] = OUTPUT_KEYS;

const USAGE = [
  'Usage: varken dashboard [--output <type>]... [--kind overview|detailed|all] [--out-dir <dir>]',
  'One dashboard is printed on stdout; several are written to <out-dir> (default: $DATA_FOLDER/dashboards).',
  '',
].join('\n');

export class UsageError extends Error {}

export interface DashboardArgs {
  outputs?: OutputKey[];
  kinds: DashboardKind[];
  outDir?: string;
  help: boolean;
}

export interface DashboardCommandIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  writeFile: (file: string, content: string) => Promise<void>;
}

const defaultIo: DashboardCommandIo = {
  stdout: (text: string): void => {
    process.stdout.write(text);
  },
  stderr: (text: string): void => {
    process.stderr.write(text);
  },
  writeFile: async (file: string, content: string): Promise<void> => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  },
};

const union = <T>(list: readonly T[] | undefined, added: readonly T[]): T[] => [...new Set([...(list ?? []), ...added])];

export function parseDashboardArgs(argv: string[]): DashboardArgs {
  const args: DashboardArgs = { kinds: [...KINDS], help: false };
  let kinds: DashboardKind[] | undefined;
  for (let index = 0; index < argv.length; index++) {
    const option = argv[index];
    if (option === '--help' || option === '-h') {
      args.help = true;
      continue;
    }
    if (option !== '--output' && option !== '--kind' && option !== '--out-dir') {
      throw new UsageError(`Unknown option ${option}`);
    }
    const value = argv[++index];
    if (value === undefined || value.startsWith('-')) {
      throw new UsageError(`${option} needs a value`);
    }
    if (option === '--out-dir') {
      args.outDir = value;
    } else if (option === '--kind') {
      if (value !== 'all' && !KINDS.includes(value as DashboardKind)) {
        throw new UsageError(`Unknown kind ${value}`);
      }
      kinds = union(kinds, value === 'all' ? KINDS : [value as DashboardKind]);
      args.kinds = kinds;
    } else {
      if (!OUTPUTS.includes(value as OutputKey)) {
        throw new UsageError(`Unknown output ${value} (one of ${OUTPUTS.join(', ')})`);
      }
      args.outputs = union(args.outputs, [value as OutputKey]);
    }
  }
  return args;
}

/** `varken dashboard`: the generated dashboards as importable JSON. Returns the exit code. */
export async function runDashboardCommand(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
  io: DashboardCommandIo = defaultIo,
  loadConfig: (folder: string) => VarkenConfig = (folder: string): VarkenConfig => new ConfigLoader(folder).load(),
): Promise<number> {
  let args: DashboardArgs;
  try {
    args = parseDashboardArgs(argv);
  } catch (error) {
    io.stderr(`${(error as Error).message}\n${USAGE}`);
    return 1;
  }
  if (args.help) {
    io.stdout(USAGE);
    return 0;
  }
  let config: VarkenConfig;
  try {
    config = loadConfig(env.CONFIG_FOLDER || './config');
  } catch (error) {
    io.stderr(error instanceof ConfigurationMissingError ? `No configuration: edit ${error.configPath} first.\n` : `${(error as Error).message}\n`);
    return 1;
  }
  const configured = configuredOutputs(config);
  const missing = (args.outputs ?? []).filter((output) => !configured.includes(output));
  if (missing.length > 0) {
    io.stderr(`Output ${missing.join(', ')} is not configured (configured: ${configured.join(', ')})\n`);
    return 1;
  }
  const requests: DashboardRequest[] = (args.outputs ?? configured).flatMap((output) => args.kinds.map((kind) => ({ kind, output })));
  const built = await buildDashboards(config, requests, VERSION);
  if (built.length === 1 && args.outDir === undefined) {
    io.stdout(`${JSON.stringify(built[0].dashboard, null, 2)}\n`);
    return 0;
  }
  const outDir = args.outDir ?? path.join(env.DATA_FOLDER || './data', 'dashboards');
  for (const { dashboard } of built) {
    const file = path.join(outDir, `${dashboard.uid}.json`);
    await io.writeFile(file, `${JSON.stringify(dashboard, null, 2)}\n`);
    io.stderr(`Wrote ${file}\n`);
  }
  return 0;
}
