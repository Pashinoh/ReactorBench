/**
 * Decarbonization and comparative energy-impact ledger based on IPCC AR5/AR6
 * lifecycle emissions and Our World in Data (OWID) mortality / land-use metrics.
 *
 * Pure TypeScript with no framework or DOM imports.
 */

export interface EnergySourceMetric {
  id: 'nuclear' | 'solar' | 'gas' | 'coal';
  label: string;
  /** Median lifecycle emissions, g CO2eq per kWh (IPCC AR5/AR6). */
  co2GramsPerKwh: number;
  /** Deaths from accidents and air pollution per TWh (Our World in Data). */
  deathsPerTwh: number;
  /** Land footprint, m2 per MWh (OWID / UNECE median). */
  landM2PerMwh: number;
}

export const ENERGY_COMPARISON_METRICS: readonly EnergySourceMetric[] = [
  {
    id: 'nuclear',
    label: 'Nuclear',
    co2GramsPerKwh: 12,
    deathsPerTwh: 0.03,
    landM2PerMwh: 0.3,
  },
  {
    id: 'solar',
    label: 'Solar PV',
    co2GramsPerKwh: 48,
    deathsPerTwh: 0.02,
    landM2PerMwh: 19,
  },
  {
    id: 'gas',
    label: 'Natural Gas',
    co2GramsPerKwh: 490,
    deathsPerTwh: 2.8,
    landM2PerMwh: 1.3,
  },
  {
    id: 'coal',
    label: 'Coal',
    co2GramsPerKwh: 820,
    deathsPerTwh: 24.6,
    landM2PerMwh: 15,
  },
];

const JOULES_PER_MWH = 3.6e9;
const NUCLEAR_CO2_G_PER_KWH = 12;
const COAL_CO2_G_PER_KWH = 820;
const GAS_CO2_G_PER_KWH = 490;

export interface DecarbonizationSummary {
  deliveredMWh: number;
  /** Metric tonnes of CO2 avoided relative to coal generation. */
  co2AvoidedVsCoalTonnes: number;
  /** Metric tonnes of CO2 avoided relative to natural gas generation. */
  co2AvoidedVsGasTonnes: number;
}

/**
 * Compute session MWh delivered and lifecycle CO2 avoided relative to coal
 * and natural gas baselines. Note: 1 MWh * (delta g/kWh) = delta kg CO2.
 */
export function computeDecarbonization(deliveredEnergyJ: number): DecarbonizationSummary {
  const safeJ = Number.isFinite(deliveredEnergyJ) && deliveredEnergyJ > 0 ? deliveredEnergyJ : 0;
  const deliveredMWh = safeJ / JOULES_PER_MWH;
  const co2AvoidedVsCoalTonnes = (deliveredMWh * (COAL_CO2_G_PER_KWH - NUCLEAR_CO2_G_PER_KWH)) / 1000;
  const co2AvoidedVsGasTonnes = (deliveredMWh * (GAS_CO2_G_PER_KWH - NUCLEAR_CO2_G_PER_KWH)) / 1000;

  return {
    deliveredMWh,
    co2AvoidedVsCoalTonnes,
    co2AvoidedVsGasTonnes,
  };
}
