import { it, vi } from 'vitest';
import { version } from '../../package.json';
import { GlobalConfigSchema } from '../../src/config/schemas/config.schema';
import { generateDashboard, hostTimezone, KINDS } from '../../src/dashboards';
import { ensureDatasource, GRAFANA, importDashboard } from '../integration/grafana';
import { reachableOutputs } from '../integration/setup';
import { demoInputsAtStep, demoPairing } from './config';
import { positiveNumber, selectedOutputs } from './env';

vi.mock('../../src/core/Logger', async () => {
  const { loggerMock } = await import('../fixtures/logger');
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
      const dashboard = generateDashboard({ kind, output, config, pairedPlex: demoPairing(inputs), version, timezone: hostTimezone() });
      console.log(`[demo] ${GRAFANA.url}${await importDashboard(dashboard, uid)}`);
    }
  }
});
