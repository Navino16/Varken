import { it, vi } from 'vitest';
import { createOutputs } from '../integration/setup.js';
import { positiveNumber, selectedOutputs } from './env.js';
import { seedDemo } from './seed.js';

vi.mock('../../src/core/Logger.js', async () => {
  const { loggerMock } = await import('../fixtures/logger.js');
  return loggerMock();
});

it('seeds the demo dataset', async () => {
  const days = positiveNumber('DEMO_DAYS', 30);
  const stepSeconds = positiveNumber('DEMO_STEP_SECONDS', 600);
  const outputs = await createOutputs(selectedOutputs());
  let lastTenth = -1;
  try {
    const summary = await seedDemo({
      outputs,
      days,
      stepSeconds,
      onStep: (step, steps) => {
        const tenth = Math.floor((step / steps) * 10);
        if (tenth !== lastTenth) {
          lastTenth = tenth;
          console.log(`[demo] ${tenth * 10}% (${step}/${steps} steps)`);
        }
      },
    });
    console.log(
      `[demo] ${summary.points} points from ${summary.start.toISOString()} to ${summary.end.toISOString()} ` +
        `written to ${[...outputs.keys()].join(', ')} (${summary.measurements.length} measurements)`,
    );
  } finally {
    await Promise.all([...outputs.values()].map((output) => output.shutdown()));
  }
});
