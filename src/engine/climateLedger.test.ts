import { describe, expect, it } from 'vitest';
import { ENERGY_COMPARISON_METRICS, computeDecarbonization } from './climateLedger';

describe('climateLedger', () => {
  it('computes zero avoided emissions at zero or negative energy', () => {
    expect(computeDecarbonization(0)).toEqual({
      deliveredMWh: 0,
      co2AvoidedVsCoalTonnes: 0,
      co2AvoidedVsGasTonnes: 0,
    });
    expect(computeDecarbonization(-100)).toEqual({
      deliveredMWh: 0,
      co2AvoidedVsCoalTonnes: 0,
      co2AvoidedVsGasTonnes: 0,
    });
  });

  it('computes IPCC CO2 avoided for 1000 MWh delivered', () => {
    const summary = computeDecarbonization(1000 * 3.6e9);
    expect(summary.deliveredMWh).toBeCloseTo(1000, 6);
    expect(summary.co2AvoidedVsCoalTonnes).toBeCloseTo(808, 6);
    expect(summary.co2AvoidedVsGasTonnes).toBeCloseTo(478, 6);
  });

  it('ships comparative metrics for nuclear, solar, gas, and coal', () => {
    expect(ENERGY_COMPARISON_METRICS.map((m) => m.id)).toEqual([
      'nuclear',
      'solar',
      'gas',
      'coal',
    ]);
  });
});
