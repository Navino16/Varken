import { createLogger, logToStderr } from './core/Logger.js';
import { runDashboardCommand } from './cli/dashboard.js';
import { GrafanaPusher } from './dashboards/GrafanaPusher.js';
import { ConfigLoader, ConfigurationMissingError } from './config/index.js';
import { Orchestrator } from './core/Orchestrator.js';
import { ConfigWatcher } from './core/ConfigWatcher.js';
import { getInputPluginRegistry } from './plugins/inputs/index.js';
import { getOutputPluginRegistry } from './plugins/outputs/index.js';
import type { HealthServerConfig } from './core/HealthServer.js';
import type { VarkenConfig } from './config/schemas/config.schema.js';
import { validateEnvironment } from './utils/env.js';
import { useEventStateFolder } from './utils/EventStateStore.js';
import packageJson from '../package.json' with { type: 'json' };

const VERSION: string = packageJson.version;

export { VERSION };
export const DEFAULT_HEALTH_PORT = 9090;

export interface MainDependencies {
  createLogger: typeof createLogger;
  ConfigLoader: typeof ConfigLoader;
  Orchestrator: typeof Orchestrator;
  getInputPluginRegistry: typeof getInputPluginRegistry;
  getOutputPluginRegistry: typeof getOutputPluginRegistry;
  validateEnvironment: typeof validateEnvironment;
}

const defaultDependencies: MainDependencies = {
  createLogger,
  ConfigLoader,
  Orchestrator,
  getInputPluginRegistry,
  getOutputPluginRegistry,
  validateEnvironment,
};

export function isDryRun(argv: string[] = process.argv, env: NodeJS.ProcessEnv = process.env): boolean {
  return argv.includes('--dry-run') || env.DRY_RUN === 'true';
}

export async function main(deps: MainDependencies = defaultDependencies): Promise<void> {
  const logger = deps.createLogger('Main');
  const configFolder = process.env.CONFIG_FOLDER || './config';
  const dataFolder = process.env.DATA_FOLDER || './data';
  const healthPort = parseInt(process.env.HEALTH_PORT || String(DEFAULT_HEALTH_PORT), 10);
  const healthEnabled = process.env.HEALTH_ENABLED !== 'false';
  const metricsEnabled = process.env.METRICS_ENABLED !== 'false';
  const configWatch = process.env.CONFIG_WATCH === 'true';
  const dryRun = isDryRun();

  logger.info(`Varken v${VERSION} starting...`);

  const { errors, warnings } = deps.validateEnvironment();
  for (const warning of warnings) {
    logger.warn(warning);
  }
  if (errors.length > 0) {
    for (const error of errors) {
      logger.error(error);
    }
    throw new Error(`Environment validation failed with ${errors.length} error(s)`);
  }

  logger.info(`Config folder: ${configFolder}`);
  logger.info(`Data folder: ${dataFolder}`);
  useEventStateFolder(dryRun ? null : dataFolder);
  if (dryRun) {
    logger.info('Mode: dry-run (no data will be written)');
  } else if (healthEnabled) {
    logger.info(`Health endpoint: http://0.0.0.0:${healthPort}/health`);
    if (metricsEnabled) {
      logger.info(`Metrics endpoint: http://0.0.0.0:${healthPort}/metrics`);
    }
  }

  // Load and validate configuration
  const configLoader = new deps.ConfigLoader(configFolder);
  let config: VarkenConfig;
  try {
    config = configLoader.load();
  } catch (error) {
    if (error instanceof ConfigurationMissingError) {
      logger.info(
        `Configuration ${error.action === 'migrated' ? 'migrated' : 'template created'}. ` +
        `Please edit ${error.configPath} and restart.`
      );
      process.exit(0);
    }
    throw error;
  }

  logger.debug('Configuration loaded');

  // Create health server configuration (disabled in dry-run mode)
  const healthConfig: HealthServerConfig | undefined = healthEnabled && !dryRun
    ? { port: healthPort, version: VERSION }
    : undefined;

  // Create and configure orchestrator
  // Note: GeoIP is now handled directly by TautulliPlugin via Tautulli API
  const orchestrator = new deps.Orchestrator(config, healthConfig, metricsEnabled, new GrafanaPusher({ version: VERSION, stateFolder: dryRun ? null : dataFolder }));

  // Register plugins automatically from registries
  const inputPlugins = deps.getInputPluginRegistry();
  const outputPlugins = deps.getOutputPluginRegistry();

  logger.info(`Discovered ${inputPlugins.size} input plugins: ${[...inputPlugins.keys()].join(', ')}`);
  logger.info(`Discovered ${outputPlugins.size} output plugins: ${[...outputPlugins.keys()].join(', ')}`);

  orchestrator.registerPlugins({
    inputPlugins,
    outputPlugins,
  });

  if (dryRun) {
    await orchestrator.dryRun();
    return;
  }

  // Start orchestrator
  await orchestrator.start();

  if (configWatch) {
    const watcher = new ConfigWatcher({
      configFolder,
      onChange: async (): Promise<void> => {
        logger.info('Config file changed — reloading...');
        try {
          const newConfig = configLoader.load();
          await orchestrator.reload(newConfig);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          logger.error(`Config reload aborted: ${message}. Keeping current configuration.`);
        }
      },
    });
    watcher.start();
    logger.info('Config hot-reload enabled');
  }

  // Keep process running
  logger.info('Varken is running. Press Ctrl+C to stop.');
}

// Only run main() when executed directly (not when imported for testing)
/* c8 ignore start */
if (process.env.NODE_ENV !== 'test') {
  const logger = createLogger('Main');
  if (process.argv[2] === 'dashboard') {
    logToStderr();
    runDashboardCommand(process.argv.slice(3)).then(
      (code) => {
        process.exitCode = code;
      },
      (error) => {
        logger.error('Fatal error:', error);
        process.exitCode = 1;
      }
    );
  } else {
    main().catch((error) => {
      logger.error('Fatal error:', error);
      process.exit(1);
    });
  }
}
/* c8 ignore stop */
