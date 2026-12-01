import type { OutputPluginFactory } from '../../core/PluginManager.js';

// Plugin imports
import { InfluxDB1Plugin } from './InfluxDB1Plugin.js';
import { InfluxDB2Plugin } from './InfluxDB2Plugin.js';
import { VictoriaMetricsPlugin } from './VictoriaMetricsPlugin.js';
import { QuestDBPlugin } from './QuestDBPlugin.js';
import { TimescaleDBPlugin } from './TimescaleDBPlugin.js';

// Re-exports for direct usage
export { BaseOutputPlugin, BaseOutputConfig } from './BaseOutputPlugin.js';
export { InfluxDB1Plugin, InfluxDB1Config } from './InfluxDB1Plugin.js';
export { InfluxDB2Plugin, InfluxDB2Config } from './InfluxDB2Plugin.js';
export { VictoriaMetricsPlugin, VictoriaMetricsConfig } from './VictoriaMetricsPlugin.js';
export { QuestDBPlugin, QuestDBConfig } from './QuestDBPlugin.js';
export { TimescaleDBPlugin, TimescaleDBConfig } from './TimescaleDBPlugin.js';

/**
 * All available output plugin classes
 * The config key is derived from metadata.name.toLowerCase()
 */
const outputPluginClasses: OutputPluginFactory[] = [
  InfluxDB1Plugin,
  InfluxDB2Plugin,
  VictoriaMetricsPlugin,
  QuestDBPlugin,
  TimescaleDBPlugin,
];

/**
 * Build registry automatically from plugin metadata
 */
export function getOutputPluginRegistry(): Map<string, OutputPluginFactory> {
  const registry = new Map<string, OutputPluginFactory>();

  for (const PluginClass of outputPluginClasses) {
    const instance = new PluginClass();
    const configKey = instance.metadata.name.toLowerCase();
    registry.set(configKey, PluginClass);
  }

  return registry;
}
