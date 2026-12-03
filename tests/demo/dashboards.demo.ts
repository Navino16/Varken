import { it, vi } from 'vitest';
import packageJson from '../../package.json' with { type: 'json' };
import { GlobalConfigSchema } from '../../src/config/schemas/config.schema.js';
import { generateDashboard, hostTimezone, KINDS } from '../../src/dashboards/index.js';
import { ensureDatasource, GRAFANA, importDashboard } from '../integration/grafana.js';
import { reachableOutputs } from '../integration/setup.js';
import { demoInputsAtStep, demoPairing } from './config.js';
import { positiveNumber, selectedOutputs } from './env.js';

vi.mock('../../src/core/Logger.js', async () => {
  const { loggerMock } = await import('../fixtures/logger.js');
  return loggerMock();
});

it('imports the generated dashboards into the test Grafana', async () => {
  const stepSeconds = positiveNumber('DEMO_STEP_SECONDS', 600);
  const inputs = demoInputsAtStep(stepSeconds);
  const config = { inputs, global: GlobalConfigSchema.parse({ selfMetrics: { enabled: true, intervalSeconds: stepSeconds } }) };
  const reachable = await reachableOutputs();
  for (const output of selectedOutputs()) {
    if (!reachable.includes(output)) {
      console.log(`[demo] skipped ${output} (unreachable)`);
      continue;
    }
    const uid = await ensureDatasource(output);
    for (const kind of KINDS) {
      const dashboard = generateDashboard({ kind, output, config, pairedPlex: demoPairing(inputs), version: packageJson.version, timezone: hostTimezone() });
      console.log(`[demo] ${GRAFANA.url}${await importDashboard(dashboard, uid)}`);
    }
  }
});
