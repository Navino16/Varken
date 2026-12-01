import { describe, it, expect, vi, beforeEach } from 'vitest';
import { InfluxDB2Plugin } from '../../../src/plugins/outputs/InfluxDB2Plugin.js';
import { DataPoint } from '../../../src/types/plugin.types.js';
import { HealthAPI } from '@influxdata/influxdb-client-apis';

// Mock the logger
vi.mock('../../../src/core/Logger.js', () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
  withContext: (logger: unknown) => logger,
}));

// Mock WriteApi
const mockWriteApi = {
  writePoint: vi.fn(),
  flush: vi.fn().mockResolvedValue(undefined),
  close: vi.fn().mockResolvedValue(undefined),
  useDefaultTags: vi.fn(),
};

// Mock InfluxDB client - use function() instead of arrow function for constructor compatibility with Vitest 4
vi.mock('@influxdata/influxdb-client', () => ({
  InfluxDB: vi.fn().mockImplementation(function () {
    return {
      getWriteApi: vi.fn().mockReturnValue(mockWriteApi),
    };
  }),
  Point: vi.fn().mockImplementation(function (measurement: string) {
    const point = {
      _measurement: measurement,
      _tags: {} as Record<string, string>,
      _fields: {} as Record<string, unknown>,
      _timestamp: null as Date | null,
      tag: vi.fn().mockImplementation(function (this: typeof point, key: string, value: string) {
        this._tags[key] = value;
        return this;
      }),
      intField: vi.fn().mockImplementation(function (this: typeof point, key: string, value: number) {
        this._fields[key] = value;
        return this;
      }),
      floatField: vi.fn().mockImplementation(function (this: typeof point, key: string, value: number) {
        this._fields[key] = value;
        return this;
      }),
      stringField: vi.fn().mockImplementation(function (this: typeof point, key: string, value: string) {
        this._fields[key] = value;
        return this;
      }),
      booleanField: vi.fn().mockImplementation(function (this: typeof point, key: string, value: boolean) {
        this._fields[key] = value;
        return this;
      }),
      timestamp: vi.fn().mockImplementation(function (this: typeof point, ts: Date) {
        this._timestamp = ts;
        return this;
      }),
    };
    return point;
  }),
  HttpError: class HttpError extends Error {
    statusCode: number;
    constructor(statusCode: number, message: string) {
      super(message);
      this.statusCode = statusCode;
    }
  },
}));

// Mock Health API - use function() instead of arrow function for constructor compatibility with Vitest 4
vi.mock('@influxdata/influxdb-client-apis', () => ({
  HealthAPI: vi.fn().mockImplementation(function () {
    return {
      getHealth: vi.fn().mockResolvedValue({ status: 'pass' }),
    };
  }),
}));

describe('InfluxDB2Plugin', () => {
  let plugin: InfluxDB2Plugin;
  const testConfig = {
    url: 'localhost',
    port: 8086,
    token: 'test-token',
    org: 'varken',
    bucket: 'varken',
    ssl: false,
    verifySsl: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    plugin = new InfluxDB2Plugin();
  });

  describe('metadata', () => {
    it('should have correct metadata', () => {
      expect(plugin.metadata.name).toBe('InfluxDB2');
      expect(plugin.metadata.version).toBe('1.0.0');
    });
  });

  describe('initialize', () => {
    it('should initialize successfully', async () => {
      await expect(plugin.initialize(testConfig)).resolves.toBeUndefined();
    });

    it('should handle SSL configuration', async () => {
      const sslConfig = { ...testConfig, ssl: true, verifySsl: true };
      await expect(plugin.initialize(sslConfig)).resolves.toBeUndefined();
    });
  });

  describe('write', () => {
    beforeEach(async () => {
      await plugin.initialize(testConfig);
    });

    it('should write data points', async () => {
      const points: DataPoint[] = [
        {
          measurement: 'test_measurement',
          tags: { server_id: 1, host: 'test' },
          fields: { value: 42, active: true, name: 'test' },
          timestamp: new Date(),
        },
      ];

      await plugin.write(points);

      expect(mockWriteApi.writePoint).toHaveBeenCalledTimes(1);
      expect(mockWriteApi.flush).toHaveBeenCalledTimes(1);
    });

    it('should handle empty points array', async () => {
      await plugin.write([]);

      expect(mockWriteApi.writePoint).not.toHaveBeenCalled();
      expect(mockWriteApi.flush).not.toHaveBeenCalled();
    });

    it('should write multiple points', async () => {
      const points: DataPoint[] = [
        {
          measurement: 'test1',
          tags: { id: 1 },
          fields: { value: 10 },
          timestamp: new Date(),
        },
        {
          measurement: 'test2',
          tags: { id: 2 },
          fields: { value: 20 },
          timestamp: new Date(),
        },
      ];

      await plugin.write(points);

      expect(mockWriteApi.writePoint).toHaveBeenCalledTimes(2);
      expect(mockWriteApi.flush).toHaveBeenCalledTimes(1);
    });

    it('should handle integer fields', async () => {
      const points: DataPoint[] = [
        {
          measurement: 'test',
          tags: {},
          fields: { count: 100 },
          timestamp: new Date(),
        },
      ];

      await plugin.write(points);
      expect(mockWriteApi.writePoint).toHaveBeenCalled();
    });

    it('should handle float fields', async () => {
      const points: DataPoint[] = [
        {
          measurement: 'test',
          tags: {},
          fields: { percentage: 42.5 },
          timestamp: new Date(),
        },
      ];

      await plugin.write(points);
      expect(mockWriteApi.writePoint).toHaveBeenCalled();
    });

    it('writes declared float fields as floats even when whole', async () => {
      const points: DataPoint[] = [
        { measurement: 'test', tags: {}, fields: { lat: 48, count: 3 }, floatFields: ['lat'], timestamp: new Date() },
      ];

      await plugin.write(points);

      const written = mockWriteApi.writePoint.mock.calls[0][0];
      expect(written.floatField).toHaveBeenCalledWith('lat', 48);
      expect(written.intField).toHaveBeenCalledWith('count', 3);
      expect(written.intField).not.toHaveBeenCalledWith('lat', 48);
    });

    it('should handle boolean fields', async () => {
      const points: DataPoint[] = [
        {
          measurement: 'test',
          tags: {},
          fields: { enabled: true },
          timestamp: new Date(),
        },
      ];

      await plugin.write(points);
      expect(mockWriteApi.writePoint).toHaveBeenCalled();
    });

    it('should handle string fields', async () => {
      const points: DataPoint[] = [
        {
          measurement: 'test',
          tags: {},
          fields: { name: 'test value' },
          timestamp: new Date(),
        },
      ];

      await plugin.write(points);
      expect(mockWriteApi.writePoint).toHaveBeenCalled();
    });

    it('should propagate flush errors', async () => {
      mockWriteApi.flush.mockRejectedValueOnce(new Error('write timeout'));

      const points: DataPoint[] = [
        {
          measurement: 'test',
          tags: {},
          fields: { value: 1 },
          timestamp: new Date(),
        },
      ];

      await expect(plugin.write(points)).rejects.toThrow('write timeout');
    });
  });

  describe('healthCheck', () => {
    beforeEach(async () => {
      await plugin.initialize(testConfig);
    });

    it('should return true when healthy', async () => {
      const result = await plugin.healthCheck();
      expect(result).toBe(true);
    });

    it('should return false when health API throws', async () => {
      vi.mocked(HealthAPI).mockImplementationOnce(function () {
        return {
          getHealth: vi.fn().mockRejectedValue(new Error('Connection refused')),
        } as unknown as InstanceType<typeof HealthAPI>;
      });

      const result = await plugin.healthCheck();
      expect(result).toBe(false);
    });

    it('should return false when status is not pass', async () => {
      vi.mocked(HealthAPI).mockImplementationOnce(function () {
        return {
          getHealth: vi.fn().mockResolvedValue({ status: 'fail' }),
        } as unknown as InstanceType<typeof HealthAPI>;
      });

      const result = await plugin.healthCheck();
      expect(result).toBe(false);
    });
  });

  describe('shutdown', () => {
    beforeEach(async () => {
      await plugin.initialize(testConfig);
    });

    it('should close write API on shutdown', async () => {
      await plugin.shutdown();
      expect(mockWriteApi.close).toHaveBeenCalledTimes(1);
    });
  });
});
