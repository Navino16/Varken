import type { InputPluginFactory } from '../../core/PluginManager.js';

// Plugin imports
import { SonarrPlugin } from './SonarrPlugin.js';
import { RadarrPlugin } from './RadarrPlugin.js';
import { ReadarrPlugin } from './ReadarrPlugin.js';
import { LidarrPlugin } from './LidarrPlugin.js';
import { BazarrPlugin } from './BazarrPlugin.js';
import { ProwlarrPlugin } from './ProwlarrPlugin.js';
import { TautulliPlugin } from './TautulliPlugin.js';
import { PlexPlugin } from './PlexPlugin.js';
import { JellyfinPlugin } from './JellyfinPlugin.js';
import { EmbyPlugin } from './EmbyPlugin.js';
import { OverseerrPlugin } from './OverseerrPlugin.js';
import { OmbiPlugin } from './OmbiPlugin.js';

// Re-exports for direct usage
export { BaseInputPlugin, BaseInputConfig } from './BaseInputPlugin.js';
export { SonarrPlugin } from './SonarrPlugin.js';
export { RadarrPlugin } from './RadarrPlugin.js';
export { ReadarrPlugin } from './ReadarrPlugin.js';
export { LidarrPlugin } from './LidarrPlugin.js';
export { BazarrPlugin } from './BazarrPlugin.js';
export { ProwlarrPlugin } from './ProwlarrPlugin.js';
export { TautulliPlugin } from './TautulliPlugin.js';
export { PlexPlugin } from './PlexPlugin.js';
export { JellyfinPlugin } from './JellyfinPlugin.js';
export { EmbyPlugin } from './EmbyPlugin.js';
export { OverseerrPlugin } from './OverseerrPlugin.js';
export { OmbiPlugin } from './OmbiPlugin.js';

/**
 * All available input plugin classes
 * The config key is derived from metadata.name.toLowerCase()
 */
const inputPluginClasses: InputPluginFactory[] = [
  SonarrPlugin,
  RadarrPlugin,
  ReadarrPlugin,
  LidarrPlugin,
  BazarrPlugin,
  ProwlarrPlugin,
  TautulliPlugin,
  PlexPlugin,
  JellyfinPlugin,
  EmbyPlugin,
  OverseerrPlugin,
  OmbiPlugin,
];

/**
 * Build registry automatically from plugin metadata
 */
export function getInputPluginRegistry(): Map<string, InputPluginFactory> {
  const registry = new Map<string, InputPluginFactory>();

  for (const PluginClass of inputPluginClasses) {
    const instance = new PluginClass();
    const configKey = instance.metadata.name.toLowerCase();
    registry.set(configKey, PluginClass);
  }

  return registry;
}
