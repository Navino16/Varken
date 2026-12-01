import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AxiosRequestConfig } from 'axios';
import type { GrafanaConfig, VarkenConfig } from '../config/schemas/config.schema.js';
import { createLogger } from '../core/Logger.js';
import type { DashboardPublisher } from '../core/Orchestrator.js';
import type { HttpClientConfig } from '../types/http.types.js';
import { createHttpClient, formatHttpError, isNetworkError } from '../utils/http.js';
import { bindDatasource, buildDashboards } from './delivery.js';

const logger = createLogger('GrafanaPusher');

const STATE_FILE = 'grafana-dashboards.json';

export interface GrafanaClient {
  get<T>(url: string, config?: AxiosRequestConfig): Promise<{ status: number; data: T }>;
  post<T>(url: string, body: unknown): Promise<{ data: T }>;
}

export interface GrafanaPusherOptions {
  version: string;
  /** Folder of the push state (`DATA_FOLDER`); null keeps it in memory only. */
  stateFolder: string | null;
  createClient?: (config: HttpClientConfig) => GrafanaClient;
}

type PushState = Record<string, string>;

class FolderUnavailable extends Error {}

/**
 * Pushes the generated dashboards to Grafana (spec §Delivery). A dashboard is pushed when the hash of its payload
 * differs from the last pushed one, or when Grafana no longer has it.
 */
export class GrafanaPusher implements DashboardPublisher {
  private queue: Promise<void> = Promise.resolve();
  private state?: PushState;
  private client?: { key: string; client: GrafanaClient };

  constructor(private readonly options: GrafanaPusherOptions) {}

  /** Never rejects; calls run one after the other. */
  sync(config: VarkenConfig): Promise<void> {
    this.queue = this.queue.then(() =>
      this.run(config).catch((error: unknown) => {
        logger.warn(`Grafana push failed: ${formatHttpError(error)}`);
      }),
    );
    return this.queue;
  }

  private async run(config: VarkenConfig): Promise<void> {
    const grafana = config.grafana;
    if (!grafana) {
      return;
    }
    const client = this.clientFor(grafana, config.global.httpTimeoutMs);
    const datasources = new Map(grafana.dashboards.map((entry) => [entry.output, entry.datasource]));
    const requests = grafana.dashboards.flatMap(({ output, kinds }) => kinds.map((kind) => ({ kind, output })));
    const built = await buildDashboards(config, requests, this.options.version);
    const state = await this.loadState();
    let folderUid: Promise<string | undefined> | undefined;
    let changed = false;
    for (const [index, { output, dashboard }] of built.entries()) {
      const bound = bindDatasource(dashboard, datasources.get(output) ?? '');
      const hash = createHash('sha256')
        .update(JSON.stringify({ dashboard: bound, folder: grafana.folder ?? null }))
        .digest('hex');
      try {
        const existing = await client.get(`/api/dashboards/uid/${encodeURIComponent(dashboard.uid)}`, {
          validateStatus: (status: number): boolean => status === 200 || status === 404,
        });
        if (existing.status === 200 && state[dashboard.uid] === hash) {
          logger.debug(`Dashboard ${dashboard.uid} is up to date in Grafana`);
          continue;
        }
        folderUid ??= this.folderUid(client, grafana);
        const folder = await folderUid;
        const namesake = await this.namesake(client, dashboard.uid, dashboard.title, folder);
        if (namesake) {
          logger.warn(`Grafana push of ${dashboard.uid} skipped: dashboard ${namesake} in the same folder is already titled "${dashboard.title}"`);
          continue;
        }
        await client.post('/api/dashboards/db', {
          dashboard: bound,
          ...(folder ? { folderUid: folder } : {}),
          overwrite: true,
          message: `Varken ${this.options.version}`,
        });
        state[dashboard.uid] = hash;
        changed = true;
        logger.info(`Pushed dashboard ${dashboard.title} (${dashboard.uid}) to Grafana`);
      } catch (error) {
        if (error instanceof FolderUnavailable) {
          logger.warn(error.message);
          break;
        }
        if (isNetworkError(error)) {
          const skipped = built.slice(index).map((entry) => entry.dashboard.uid);
          logger.warn(`Grafana unreachable (${formatHttpError(error)}); skipped ${skipped.join(', ')}`);
          break;
        }
        logger.warn(`Grafana push of ${dashboard.uid} failed: ${formatHttpError(error)}`);
      }
    }
    if (changed) {
      await this.saveState(state);
    }
  }

  private clientFor(grafana: GrafanaConfig, timeout: number): GrafanaClient {
    const key = JSON.stringify([grafana.url, grafana.token, grafana.verifySsl, timeout]);
    if (this.client?.key !== key) {
      const createClient: (config: HttpClientConfig) => GrafanaClient = this.options.createClient ?? createHttpClient;
      const client = createClient({
        baseURL: grafana.url,
        // Only meaningful over HTTPS; createHttpClient warns whenever it is false.
        verifySsl: new URL(grafana.url).protocol === 'https:' ? grafana.verifySsl : undefined,
        timeout,
        retries: 2,
        headers: { Authorization: `Bearer ${grafana.token}` },
      });
      this.client = { key, client };
    }
    return this.client.client;
  }

  /** Another dashboard of that title in the folder, which Grafana 11 would overwrite instead of creating ours. */
  private async namesake(client: GrafanaClient, uid: string, title: string, folder: string | undefined): Promise<string | undefined> {
    const { data } = await client.get<{ uid: string; title: string; folderUid?: string }[]>('/api/search', { params: { query: title, type: 'dash-db' } });
    // Case-insensitive: Grafana on MySQL may compare titles without case.
    const wanted = title.toLowerCase();
    return data.find((found) => found.title.toLowerCase() === wanted && found.uid !== uid && found.folderUid === folder)?.uid;
  }

  private async folderUid(client: GrafanaClient, grafana: GrafanaConfig): Promise<string | undefined> {
    const title = grafana.folder;
    if (title === undefined) {
      return undefined;
    }
    try {
      const { data: folders } = await client.get<{ uid: string; title: string }[]>('/api/folders', { params: { limit: 1000 } });
      const existing = folders.find((folder) => folder.title === title);
      if (existing) {
        return existing.uid;
      }
      const { data: created } = await client.post<{ uid: string }>('/api/folders', { title });
      return created.uid;
    } catch (error) {
      throw new FolderUnavailable(`Grafana folder ${title} unavailable: ${formatHttpError(error)}`);
    }
  }

  private async loadState(): Promise<PushState> {
    if (this.state) {
      return this.state;
    }
    this.state = {};
    if (this.options.stateFolder === null) {
      return this.state;
    }
    const file = path.join(this.options.stateFolder, STATE_FILE);
    let content: string;
    try {
      content = await fs.readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        logger.warn(`Cannot read Grafana push state ${file}: ${(error as Error).message}`);
      }
      return this.state;
    }
    const parsed = parseState(content);
    if (parsed) {
      this.state = parsed;
    } else {
      logger.warn(`Ignoring invalid Grafana push state ${file}`);
    }
    return this.state;
  }

  private async saveState(state: PushState): Promise<void> {
    if (this.options.stateFolder === null) {
      return;
    }
    const file = path.join(this.options.stateFolder, STATE_FILE);
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      await fs.mkdir(this.options.stateFolder, { recursive: true });
      await fs.writeFile(tmp, JSON.stringify(state));
      await fs.rename(tmp, file);
    } catch (error) {
      logger.warn(`Cannot write Grafana push state ${file}, keeping it in memory: ${(error as Error).message}`);
      await fs.rm(tmp, { force: true }).catch(() => undefined);
    }
  }
}

function parseState(content: string): PushState | undefined {
  try {
    const raw: unknown = JSON.parse(content);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || !Object.values(raw).every((hash) => typeof hash === 'string')) {
      return undefined;
    }
    return raw as PushState;
  } catch {
    return undefined;
  }
}
