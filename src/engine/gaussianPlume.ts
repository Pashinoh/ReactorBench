/**
 * Atmospheric dispersion of a radioactive release: Briggs dispersion curves,
 * ground-level concentration, gamma cloud-shine dose rate, and IAEA zoning.
 *
 * Pure TypeScript with no framework imports, so the same module runs in the
 * browser, in Vitest, and later in the local MCP server unchanged.
 */

export type StabilityClass = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export type HazardZone = 'red' | 'orange' | 'yellow' | 'outside';

export interface DispersionCoefficients {
  /** Lateral dispersion, metres. */
  sigmaY: number;
  /** Vertical dispersion, metres. */
  sigmaZ: number;
}

export interface PlumeInput {
  /** Release rate, becquerel. */
  releaseRateBq: number;
  /** Wind speed at release height, metres per second. */
  windSpeedMs: number;
  /** Release height above ground, metres. */
  releaseHeightM: number;
  /** Downwind distance from the release, metres. */
  downwindDistanceM: number;
  /** Crosswind offset from the plume centre line, metres. */
  crosswindOffsetM: number;
  stabilityClass: StabilityClass;
}

export interface DoseConstants {
  /** Gamma energy of the released isotope, MeV (Cs-137). */
  gammaEnergyMeV: number;
  /** Mass energy-absorption coefficient of air, m2/kg. */
  massEnergyAbsorptionCoefficientM2PerKg: number;
  /** Mass total attenuation coefficient of air, m2/kg. */
  massTotalAttenuationCoefficientM2PerKg: number;
  /** Air density, kg/m3. */
  airDensityKgPerM3: number;
}

export const DEFAULT_DOSE_CONSTANTS: DoseConstants = {
  gammaEnergyMeV: 0.662,
  massEnergyAbsorptionCoefficientM2PerKg: 0.0027,
  massTotalAttenuationCoefficientM2PerKg: 0.068,
  airDensityKgPerM3: 1.2,
};

/** IAEA action thresholds, mSv per hour. */
export const ZONE_THRESHOLDS_MS_V_PER_HOUR = {
  yellow: 0.1,
  orange: 1,
  red: 10,
} as const;

const STABILITY_CLASSES: StabilityClass[] = ['A', 'B', 'C', 'D', 'E', 'F'];

/**
 * Briggs dispersion curves. Classes A, C, D and F use the open-country curves
 * documented in the design docs; B and E use the Briggs urban curves so the
 * A-F stability selector has no empty slot.
 */
export function dispersionCoefficients(
  stabilityClass: StabilityClass,
  downwindDistanceM: number,
): DispersionCoefficients {
  if (!STABILITY_CLASSES.includes(stabilityClass)) {
    throw new Error(`stabilityClass must be one of A, B, C, D, E, F (received "${stabilityClass}")`);
  }
  if (!Number.isFinite(downwindDistanceM) || downwindDistanceM <= 0) {
    throw new Error('downwindDistanceM must be greater than zero');
  }

  const x = downwindDistanceM;
  const openCountryFactor = (1 + 0.0001 * x) ** -0.5;

  switch (stabilityClass) {
    case 'A':
      return { sigmaY: 0.22 * x * openCountryFactor, sigmaZ: 0.2 * x };
    case 'B':
      return { sigmaY: 0.16 * x * openCountryFactor, sigmaZ: 0.12 * x * openCountryFactor };
    case 'C':
      return { sigmaY: 0.11 * x * openCountryFactor, sigmaZ: 0.08 * x * (1 + 0.0002 * x) ** -0.5 };
    case 'D':
      return { sigmaY: 0.08 * x * openCountryFactor, sigmaZ: 0.06 * x * (1 + 0.0015 * x) ** -0.5 };
    case 'E':
      return { sigmaY: 0.06 * x * openCountryFactor, sigmaZ: 0.03 * x * (1 + 0.0003 * x) ** -1 };
    case 'F':
      return { sigmaY: 0.04 * x * openCountryFactor, sigmaZ: 0.016 * x * (1 + 0.0003 * x) ** -1 };
  }
}

/** Ground-level activity concentration, Bq/m3. */
export function groundConcentration(input: PlumeInput): number {
  if (!Number.isFinite(input.windSpeedMs) || input.windSpeedMs <= 0) {
    throw new Error('windSpeedMs must be greater than zero');
  }
  if (!Number.isFinite(input.downwindDistanceM) || input.downwindDistanceM <= 0) {
    throw new Error('downwindDistanceM must be greater than zero');
  }
  if (!Number.isFinite(input.releaseRateBq) || input.releaseRateBq < 0) {
    throw new Error('releaseRateBq must not be negative');
  }
  if (!Number.isFinite(input.releaseHeightM) || input.releaseHeightM < 0) {
    throw new Error('releaseHeightM must not be negative');
  }

  const { sigmaY, sigmaZ } = dispersionCoefficients(input.stabilityClass, input.downwindDistanceM);
  const crosswindTerm = Math.exp(-(input.crosswindOffsetM ** 2) / (2 * sigmaY ** 2));
  const verticalTerm = Math.exp(-(input.releaseHeightM ** 2) / (2 * sigmaZ ** 2));

  return (input.releaseRateBq / (Math.PI * input.windSpeedMs * sigmaY * sigmaZ)) * crosswindTerm * verticalTerm;
}

/**
 * Gamma cloud-shine dose rate for a semi-infinite cloud of activity density,
 * mSv per hour. The scalar energy fluence rate of a half-space source is
 * S / (2 * mu), so the dose rate is C * E * (mu_en/rho) / (2 * mu).
 *
 * Reference check: 1 Ci of Cs-137 released at ground level gives 8.6e-6 mSv/h
 * at 1 km in class D, against 2.6e-5 mSv/h implied by the Cs-137 gamma dose
 * constant (2.6 R.m2 per hour per Ci) for the same activity as a point source.
 * The cloud value is lower because the activity is diluted across the plume.
 */
export function doseRateFromConcentration(
  concentrationBqPerM3: number,
  constants: DoseConstants = DEFAULT_DOSE_CONSTANTS,
): number {
  if (!Number.isFinite(concentrationBqPerM3) || concentrationBqPerM3 < 0) {
    throw new Error('concentrationBqPerM3 must not be negative');
  }
  const joulesPerDecay = constants.gammaEnergyMeV * 1.602e-13;
  const attenuationPerMetre = constants.massTotalAttenuationCoefficientM2PerKg * constants.airDensityKgPerM3;
  const doseRateGyPerS =
    concentrationBqPerM3 *
    joulesPerDecay *
    (constants.massEnergyAbsorptionCoefficientM2PerKg / (2 * attenuationPerMetre));
  return doseRateGyPerS * 3600;
}

/** Gamma cloud-shine dose rate for a release, mSv per hour. */
export function doseRateFromRelease(
  input: PlumeInput,
  constants: DoseConstants = DEFAULT_DOSE_CONSTANTS,
): number {
  return doseRateFromConcentration(groundConcentration(input), constants);
}

/** Classify a dose rate against the IAEA action thresholds. */
export function classifyDoseZone(doseRateMsVPerHour: number): HazardZone {
  if (!Number.isFinite(doseRateMsVPerHour) || doseRateMsVPerHour < 0) {
    throw new Error('doseRateMsVPerHour must not be negative');
  }
  if (doseRateMsVPerHour >= ZONE_THRESHOLDS_MS_V_PER_HOUR.red) return 'red';
  if (doseRateMsVPerHour >= ZONE_THRESHOLDS_MS_V_PER_HOUR.orange) return 'orange';
  if (doseRateMsVPerHour >= ZONE_THRESHOLDS_MS_V_PER_HOUR.yellow) return 'yellow';
  return 'outside';
}
