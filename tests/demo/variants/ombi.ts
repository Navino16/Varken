import type { JsonResponse } from '../../../src/types/api-contract';
import type { paths } from '../../../src/types/generated/ombi';
import type { ContractHttpClient } from '../../fixtures/contract-http';
import { cumulative } from '../timeline';
import { cycle, fixtureOf } from './fixtures';

type MovieRequests = JsonResponse<paths, '/api/v1/Request/movie'>;
type TvRequests = JsonResponse<paths, '/api/v1/Request/tv'>;

const TOTALS = { movie: '/api/v1/Request/movie/total', tv: '/api/v1/Request/tv/total', music: '/api/v1/request/music/total' } as const;

/** The fixture's requests, then copies of them, a few more each day. */
function growing<T extends { id?: number }>(path: string, key: string): T[] {
  const items = fixtureOf<T[]>('ombi', path);
  return cycle(items, items.length + cumulative(key, Date.now(), 1), (item, k) => {
    item.id = 10_000 + k;
  });
}

export function ombiVariants(client: ContractHttpClient): void {
  for (const [kind, path] of Object.entries(TOTALS)) {
    client.override(path, () => fixtureOf<number>('ombi', path) + cumulative(`ombi|requests|${kind}`, Date.now(), 3));
  }
  client.override('/api/v1/Request/movie', () => growing<MovieRequests[number]>('/api/v1/Request/movie', 'ombi|list|movie'));
  client.override('/api/v1/Request/tv', () => growing<TvRequests[number]>('/api/v1/Request/tv', 'ombi|list|tv'));
}
