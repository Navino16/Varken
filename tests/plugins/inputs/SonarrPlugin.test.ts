import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import axios from 'axios';
import { SonarrPlugin } from '../../../src/plugins/inputs/SonarrPlugin.js';
import { PROTOCOL_ID } from '../../../src/plugins/inputs/constants.js';
import type { SonarrConfig } from '../../../src/types/inputs/sonarr.types.js';
import type { components } from '../../../src/types/generated/sonarr.js';
import type { DataPoint } from '../../../src/types/plugin.types.js';
import { createContractHttpClient, type ContractHttpClient } from '../../fixtures/contract-http.js';
import { loadFixture } from '../../contracts/registry.js';

vi.mock('../../../src/core/Logger.js', async () => {
  const { loggerMock } = await import('../../fixtures/logger.js');
  return loggerMock();
});

vi.mock('axios', () => ({ default: { create: vi.fn() } }));

type QueuePage = components['schemas']['QueueResourcePagingResource'];
type QueueRecord = components['schemas']['QueueResource'];
type Episode = components['schemas']['EpisodeResource'];

const NOW = new Date('2026-11-24T12:00:00Z');
const queueRecords = (): QueueRecord[] => loadFixture<QueuePage>('sonarr/queue').records ?? [];
const calendar = (): Episode[] => loadFixture<Episode[]>('sonarr/calendar');
const page = (records: QueueRecord[] | null, totalRecords = records?.length ?? 0): QueuePage => ({
  page: 1,
  pageSize: 10,
  totalRecords,
  records,
});
/** Answers like Sonarr: only episodes airing between the requested bounds. */
const calendarBetween =
  (episodes: Episode[]) =>
  (params?: Record<string, unknown>): Episode[] =>
    episodes.filter((e) => (e.airDateUtc ?? '') >= String(params?.start) && (e.airDateUtc ?? '') <= String(params?.end));

describe('SonarrPlugin', () => {
  let plugin: SonarrPlugin;
  let client: ContractHttpClient;

  const testConfig: SonarrConfig = {
    id: 1,
    url: 'http://localhost:8989',
    apiKey: 'test-api-key',
    verifySsl: false,
    queue: { enabled: true, intervalSeconds: 30 },
    calendar: { enabled: true, intervalSeconds: 60, missingDays: 7, futureDays: 7 },
    serverInfo: { enabled: false, intervalSeconds: 300 },
    status: { enabled: false, intervalSeconds: 300 },
    totals: { enabled: false, intervalSeconds: 900 },
    history: { enabled: false, intervalSeconds: 300 },
    library: { enabled: false, intervalDays: 1 },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    plugin = new SonarrPlugin();
    client = createContractHttpClient('sonarr');
    (axios.create as Mock).mockReturnValue(client);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('metadata', () => {
    it('should have correct metadata', () => {
      expect(plugin.metadata.name).toBe('Sonarr');
      expect(plugin.metadata.version).toBe('1.0.0');
      expect(plugin.metadata.description).toBe('Collects queue and calendar data from Sonarr');
    });
  });

  describe('health', () => {
    it('should pass the health check against the contract route', async () => {
      await plugin.initialize(testConfig);

      await expect(plugin.healthCheck()).resolves.toBe(true);
      expect(client.get).toHaveBeenCalledWith('/api/v3/system/status', expect.anything());
    });
  });

  describe('initialize', () => {
    it('should initialize with API key header', async () => {
      await plugin.initialize(testConfig);
      expect(client.defaults.headers.common['X-Api-Key']).toBe('test-api-key');
    });
  });

  describe('getSchedules', () => {
    it('should return schedules for enabled collectors', async () => {
      await plugin.initialize(testConfig);

      expect(plugin.getSchedules().map((s) => [s.name, s.intervalSeconds])).toEqual([
        ['Sonarr_1_queue', 30],
        ['Sonarr_1_calendar_missing', 60],
        ['Sonarr_1_calendar_future', 60],
      ]);
    });

    it('should only return queue schedule when calendar is disabled', async () => {
      await plugin.initialize({ ...testConfig, calendar: { ...testConfig.calendar, enabled: false } });

      expect(plugin.getSchedules().map((s) => s.name)).toEqual(['Sonarr_1_queue']);
    });

    it('should only return calendar schedules when queue is disabled', async () => {
      await plugin.initialize({ ...testConfig, queue: { ...testConfig.queue, enabled: false } });

      expect(plugin.getSchedules().map((s) => s.name)).toEqual(['Sonarr_1_calendar_missing', 'Sonarr_1_calendar_future']);
    });
  });

  describe('collect', () => {
    beforeEach(async () => {
      await plugin.initialize(testConfig);
      client.override('/api/v3/calendar', calendarBetween(calendar()));
    });

    const ofType = async (type: string): Promise<DataPoint[]> =>
      (await plugin.collect()).filter((p) => p.tags.type === type);

    it('enriches queue points with download state', async () => {
      const [point] = await ofType('Queue');

      expect(point.tags).toMatchObject({
        status: 'downloading',
        tracked_download_state: 'downloading',
        tracked_download_status: 'ok',
        download_client: 'SABnzbd',
        indexer: 'NZBgeek',
      });
      expect(point.fields).toEqual({ hash: expect.any(String), size: 2147483648, sizeleft: 1073741824, progress: 50, eta_seconds: 28800 });
      expect(point.floatFields).toEqual(['progress']);
    });

    it('omits progress for a queue item without size', async () => {
      client.override('/api/v3/queue', page([{ ...queueRecords()[0], size: 0, sizeleft: 0 }]));

      const [point] = await ofType('Queue');

      expect(point.fields).not.toHaveProperty('progress');
      expect(point.fields.size).toBe(0);
    });

    it('collects queue items from the queue fixture', async () => {
      const points = await ofType('Queue');

      expect(points.map((p) => [p.tags.name, p.tags.epname, p.tags.sxe, p.tags.quality])).toEqual([
        ['Severance', 'Good News About Hell', 'S01E01', 'Bluray-1080p'],
        ['The Bear', 'Next', 'S03E02', 'WEBDL-2160p'],
      ]);
      expect(points[0].tags.sonarrId).toBe(10);
    });

    it('maps protocol ids', async () => {
      const points = await ofType('Queue');

      expect(points.map((p) => [p.tags.protocol, p.tags.protocol_id])).toEqual([
        ['USENET', PROTOCOL_ID.USENET],
        ['TORRENT', PROTOCOL_ID.TORRENT],
      ]);
    });

    it('skips queue items without series or episode data', async () => {
      const [severance, bear] = queueRecords();
      const { series: _series, ...withoutSeries } = severance;
      const { episode: _episode, ...withoutEpisode } = bear;
      client.override('/api/v3/queue', page([withoutSeries, withoutEpisode]));

      expect(await ofType('Queue')).toEqual([]);
    });

    it('falls back when optional queue fields are missing', async () => {
      const { quality: _quality, protocol: _protocol, ...bare } = queueRecords()[0];
      client.override('/api/v3/queue', page([bare]));

      const [point] = await ofType('Queue');

      expect(point.tags.quality).toBe('Unknown');
      expect(point.tags.protocol).toBe('UNKNOWN');
      expect(point.tags.protocol_id).toBe(PROTOCOL_ID.TORRENT);
    });

    it('handles an empty queue', async () => {
      client.override('/api/v3/queue', page([]));

      expect(await ofType('Queue')).toEqual([]);
    });

    it('handles null records in a queue page', async () => {
      client.override('/api/v3/queue', page(null));

      expect(await ofType('Queue')).toEqual([]);
    });

    it('paginates through large queues', async () => {
      const records = queueRecords();
      client.override('/api/v3/queue', (params) => page([records[Number(params?.page) - 1]], 2));

      expect(await ofType('Queue')).toHaveLength(2);
      expect(client.get).toHaveBeenCalledWith('/api/v3/queue', { params: expect.objectContaining({ page: 1 }) });
      expect(client.get).toHaveBeenCalledWith('/api/v3/queue', { params: expect.objectContaining({ page: 2 }) });
    });

    it('sends ISO date-time bounds to the calendar', async () => {
      await plugin.collect();

      expect(client.get).toHaveBeenCalledWith('/api/v3/calendar', {
        params: { start: '2026-11-17T12:00:00.000Z', end: '2026-11-24T12:00:00.000Z', includeSeries: true },
      });
      expect(client.get).toHaveBeenCalledWith('/api/v3/calendar', {
        params: { start: '2026-11-24T12:00:00.000Z', end: '2026-12-01T12:00:00.000Z', includeSeries: true },
      });
    });

    it('collects only monitored missing episodes without files', async () => {
      const points = await ofType('Missing');

      expect(points.map((p) => [p.tags.name, p.tags.sxe, p.tags.epname, p.tags.downloaded, p.tags.airsUTC])).toEqual([
        ['Severance', 'S02E01', 'Hello, Ms. Cobel', 0, '2026-11-20T02:00:00Z'],
      ]);
    });

    it('collects future episodes', async () => {
      const points = await ofType('Future');

      expect(points.map((p) => [p.tags.name, p.tags.sxe, p.tags.sonarrId])).toEqual([['The Bear', 'S04E01', 11]]);
    });

    it('handles an empty calendar', async () => {
      client.override('/api/v3/calendar', []);

      const points = await plugin.collect();

      expect(points.filter((p) => p.tags.type !== 'Queue')).toEqual([]);
    });

    it('does not report an episode still airing as missing', async () => {
      const [aired] = calendar();
      const airing = { ...aired, airDateUtc: '2026-11-24T11:30:00Z', runtime: 50 };
      client.override('/api/v3/calendar', calendarBetween([aired, airing]));

      expect((await ofType('Missing')).map((p) => p.tags.airsUTC)).toEqual(['2026-11-20T02:00:00Z']);
    });

    it('skips unmonitored missing episodes', async () => {
      client.override('/api/v3/calendar', calendarBetween(calendar().map((e) => ({ ...e, monitored: false }))));

      expect(await ofType('Missing')).toEqual([]);
    });

    it('skips calendar episodes without series data', async () => {
      const episodes = calendar().map(({ series: _series, ...episode }) => episode);
      client.override('/api/v3/calendar', calendarBetween(episodes));

      expect(await ofType('Missing')).toEqual([]);
    });

    it('propagates API errors for the circuit breaker', async () => {
      client.fail('/api/v3/queue', new Error('boom'));

      await expect(plugin.collect()).rejects.toThrow('boom');
    });

    it('generates deterministic hash ids', async () => {
      const first = (await plugin.collect()).map((p) => p.fields.hash);
      const second = (await plugin.collect()).map((p) => p.fields.hash);

      expect(second).toEqual(first);
    });
  });

  describe('library', () => {
    beforeEach(async () => {
      await plugin.initialize({
        ...testConfig,
        queue: { enabled: false, intervalSeconds: 30 },
        calendar: { ...testConfig.calendar, enabled: false },
        library: { enabled: true, intervalDays: 2 },
      });
    });

    it('collects library statistics', async () => {
      const points = await plugin.collect();
      const series = points.filter((p) => p.tags.type === 'Series');

      expect(series.map((p) => p.tags)).toEqual([
        { type: 'Series', server: 1, seriesId: 10, name: 'Severance', status: 'continuing', ended: 0, network: 'Apple TV+', series_type: 'standard' },
        { type: 'Series', server: 1, seriesId: 20, name: 'The Wire', status: 'ended', ended: 1, network: 'unknown', series_type: 'standard' },
      ]);
      expect(series[0].fields).toEqual({
        monitored: 1,
        season_count: 2,
        episode_count: 19,
        episode_file_count: 15,
        total_episode_count: 19,
        size_on_disk: 64424509440,
        percent_of_episodes: 78.94736842105263,
      });
      expect(series[1].floatFields).toEqual(['percent_of_episodes']);
      expect(points.find((p) => p.tags.type === 'Library')?.fields).toEqual({
        series: 2,
        series_monitored: 1,
        series_ended: 1,
        episodes: 79,
        episode_files: 75,
        total_episodes: 79,
        size_on_disk: 279172874240,
      });
    });

    it('schedules library every intervalDays', () => {
      expect(plugin.getSchedules().find((s) => s.name === 'Sonarr_1_library')?.intervalSeconds).toBe(172800);
    });
  });

  describe('server info', () => {
    const serverInfoOnly = (): SonarrConfig => ({
      ...testConfig,
      queue: { enabled: false, intervalSeconds: 30 },
      calendar: { ...testConfig.calendar, enabled: false },
      serverInfo: { enabled: true, intervalSeconds: 300 },
    });

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
      await plugin.initialize(serverInfoOnly());
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('collects server info', async () => {
      const points = await plugin.collect();

      expect(points).toHaveLength(1);
      expect(points[0]).toMatchObject({
        measurement: 'Sonarr',
        tags: { type: 'ServerInfo', server: 1, version: '4.0.20.3014', branch: 'main' },
        fields: { update_available: 1, health_errors: 1, health_warnings: 1, health_notices: 0, uptime_seconds: 7200 },
      });
    });

    it('schedules serverInfo when enabled', () => {
      expect(plugin.getSchedules().map((s) => s.name)).toEqual(['Sonarr_1_serverInfo']);
    });

    it('fails the server info collector when health fails', async () => {
      client.fail('/api/v3/health', new Error('Unauthorized'));

      await expect(plugin.collect()).rejects.toThrow('Unauthorized');
    });

    it('fails the server info collector when update fails', async () => {
      client.fail('/api/v3/update', new Error('Forbidden'));

      await expect(plugin.collect()).rejects.toThrow('Forbidden');
    });
  });

  describe('shutdown', () => {
    it('should shutdown without error', async () => {
      await plugin.initialize(testConfig);
      await expect(plugin.shutdown()).resolves.toBeUndefined();
    });
  });
});
