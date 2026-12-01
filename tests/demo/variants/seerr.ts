import type { JsonResponse } from '../../../src/types/api-contract.js';
import type { paths } from '../../../src/types/generated/seerr.js';
import type { ContractHttpClient } from '../../fixtures/contract-http.js';
import { cumulative } from '../timeline.js';
import { HOUR, fixtureOf } from './fixtures.js';

type Requests = JsonResponse<paths, '/request'>;
type Counts = JsonResponse<paths, '/request/count'>;

export function seerrVariants(client: ContractHttpClient): void {
  client.override('/api/v1/request', () => {
    const body = fixtureOf<Requests>('seerr', '/api/v1/request');
    const now = Date.now();
    body.results = (body.results ?? []).map((request, k) => {
      const created = new Date(now - (k + 1) * 7 * HOUR).toISOString();
      return { ...request, createdAt: created, updatedAt: created };
    });
    return body;
  });
  client.override('/api/v1/request/count', () => {
    const counts = fixtureOf<Counts>('seerr', '/api/v1/request/count');
    const movie = (counts.movie ?? 0) + cumulative('seerr|requests|movie', Date.now(), 4);
    const tv = (counts.tv ?? 0) + cumulative('seerr|requests|tv', Date.now(), 3);
    return { ...counts, movie, tv, total: movie + tv };
  });
}
