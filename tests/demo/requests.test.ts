import { afterEach, describe, it, expect, vi } from 'vitest';
import { createContractHttpClient } from '../fixtures/contract-http.js';
import { applyDemoVariants } from './variants/index.js';

const DAY = 24 * 3_600_000;

async function totalsAt(ms: number): Promise<number[]> {
  vi.setSystemTime(ms);
  const seerr = createContractHttpClient('seerr');
  applyDemoVariants('seerr', seerr);
  const ombi = createContractHttpClient('ombi');
  applyDemoVariants('ombi', ombi);
  const counts = (await seerr.get('/api/v1/request/count')).data as { total: number; movie: number; tv: number };
  const ombiTotals = await Promise.all(
    ['/api/v1/Request/movie/total', '/api/v1/Request/tv/total', '/api/v1/request/music/total'].map(async (path) => (await ombi.get(path)).data as number),
  );
  const ombiLists = await Promise.all(['/api/v1/Request/movie', '/api/v1/Request/tv'].map(async (path) => ((await ombi.get(path)).data as unknown[]).length));
  expect(counts.total).toBe(counts.movie + counts.tv);
  return [counts.total, ...ombiTotals, ...ombiLists];
}

afterEach(() => {
  vi.useRealTimers();
});

describe('demo request totals', () => {
  it('grow from one day to the next on Seerr and Ombi', async () => {
    vi.useFakeTimers();
    const before = await totalsAt(Date.parse('2026-11-20T12:00:00Z'));
    const after = await totalsAt(Date.parse('2026-11-20T12:00:00Z') + 3 * DAY);
    after.forEach((total, index) => {
      expect(total).toBeGreaterThan(before[index]);
    });
  });
});
