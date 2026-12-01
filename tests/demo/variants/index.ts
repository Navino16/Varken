import type { ServiceId } from '../../contracts/lib/spec.js';
import type { ContractHttpClient } from '../../fixtures/contract-http.js';
import { bazarrVariants } from './bazarr.js';
import { jellyfinEmbyVariants } from './jellyfinEmby.js';
import { ombiVariants } from './ombi.js';
import { plexVariants } from './plex.js';
import { seerrVariants } from './seerr.js';
import { servarrVariants } from './servarr.js';
import { tautulliVariants } from './tautulli.js';

/** Fixture overrides that follow the simulated clock: events inside the window, live data varying with the hour. */
export function applyDemoVariants(service: ServiceId, client: ContractHttpClient): void {
  switch (service) {
    case 'sonarr':
    case 'radarr':
    case 'lidarr':
    case 'readarr':
    case 'prowlarr':
      servarrVariants(service, client);
      break;
    case 'jellyfin':
    case 'emby':
      jellyfinEmbyVariants(service, client);
      break;
    case 'tautulli':
      tautulliVariants(client);
      break;
    case 'plex':
      plexVariants(client);
      break;
    case 'bazarr':
      bazarrVariants(client);
      break;
    case 'seerr':
      seerrVariants(client);
      break;
    case 'ombi':
      ombiVariants(client);
      break;
    default:
      break;
  }
}
