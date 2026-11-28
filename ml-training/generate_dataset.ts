/**
 * Builds the neural-surrogate training dataset from the shipped deterministic solver.
 *
 * The engine is TypeScript and imports the JSON presets, so Node cannot run it
 * directly. This script is therefore executed through the Vite SSR build
 * (`npm run dataset`) and prints the CSV to stdout; npm redirects it into
 * `ml-training/dataset.csv`.
 *
 * Every sample is produced by calling the solver's own `step`, so the labels
 * describe exactly the trajectory the application runs.
 */

import {
  REACTOR_PRESETS,
  createInitialState,
  fuelTempRate,
  step,
  voidFraction,
  type Controls,
  type ReactorPreset,
  type ReactorState,
} from '../src/engine/rk4Solver';
import {
  SURROGATE_ENVELOPE,
  SURROGATE_FEATURE_NAMES,
  SURROGATE_LABEL_HORIZON_S,
  SURROGATE_THRESHOLD_HORIZON_S,
  surrogateFeatures,
} from '../src/engine/surrogateFeatures';

declare const process: { argv: string[]; stdout: { write(chunk: string): boolean } };

/** Sub-step used while generating labels; the acceptance test uses the exact 0.5 ms solver. */
const SUB_STEP_S = 0.001;
const DEFAULT_SCENARIOS = 5000;
const DEFAULT_SEED = 20261128;

const LABEL_HEADER = ['predictedFuelTemp10s', 'timeToThresholdSec', 'optimalRodPos'];
const CSV_HEADER = [...SURROGATE_FEATURE_NAMES, ...LABEL_HEADER].join(',');

function readNumberArg(name: string, fallback: number): number {
  const prefix = `--${name}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  if (!found) return fallback;
  const value = Number(found.slice(prefix.length));
  return Number.isFinite(value) ? value : fallback;
}

/** Deterministic PRNG: the dataset must be reproducible from its seed alone. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Rod insertion that cancels every reactivity term except the rods themselves. */
function optimalRodInsertion(preset: ReactorPreset, state: ReactorState, controls: Controls): number {
  const doppler = preset.dopplerCoefficientPerC * (state.fuelTempC - preset.initialFuelTempC);
  const voidTerm = preset.voidCoefficientPerFullVoid * voidFraction(preset, state.coolantTempC);
  const scram = controls.scram ? preset.scramReactivity : 0;
  return clamp(-(doppler + voidTerm + scram) / preset.rodReactivityAtFullInsertion, 0, 1);
}

function integrate(
  preset: ReactorPreset,
  controls: Controls,
  state: ReactorState,
  durationS: number,
): ReactorState {
  const steps = Math.round(durationS / SUB_STEP_S);
  let current = state;
  for (let index = 0; index < steps; index += 1) {
    current = step(current, preset, controls, SUB_STEP_S);
  }
  return current;
}

interface Labels {
  fuelTemp10sC: number;
  timeToThresholdSec: number;
}

function labelTrajectory(preset: ReactorPreset, controls: Controls, state: ReactorState): Labels {
  const labelSteps = Math.round(SURROGATE_LABEL_HORIZON_S / SUB_STEP_S);
  const horizonSteps = Math.round(SURROGATE_THRESHOLD_HORIZON_S / SUB_STEP_S);
  let current = state;
  let fuelTemp10sC = state.fuelTempC;
  let timeToThresholdSec = -1;
  for (let index = 1; index <= horizonSteps; index += 1) {
    current = step(current, preset, controls, SUB_STEP_S);
    if (index === labelSteps) fuelTemp10sC = current.fuelTempC;
    if (timeToThresholdSec < 0 && current.fuelTempC >= preset.coreDamageTempC) {
      timeToThresholdSec = index * SUB_STEP_S;
    }
  }
  return { fuelTemp10sC, timeToThresholdSec };
}

interface Sample {
  features: number[];
  fuelTemp10sC: number;
  timeToThresholdSec: number;
  optimalRodInsertion: number;
}

/**
 * Scenario draws are mixed rather than uniform: a uniform rod insertion leaves
 * the reactor subcritical from t=0, so almost every sample would be a collapsed
 * core. The mixture keeps a broad spread while still covering power excursions.
 */
function drawControls(random: () => number): Controls {
  const rodInsertion = random() < 0.5 ? random() : random() * 0.2;
  const pumpFlowMultiplier = random() < 0.6 ? 0.4 + random() * 0.6 : random() * 0.4;
  return { rodInsertion, pumpFlowMultiplier, scram: random() < 0.03 };
}

/** Half the scenarios are sampled inside the fast transient, half after it. */
function drawPreConditionS(random: () => number): number {
  return random() < 0.5 ? random() * 2 : random() * 60;
}

function buildSample(
  preset: ReactorPreset,
  controls: Controls,
  preConditionS: number,
): { sample: Sample; insideEnvelope: boolean } {
  const conditioned = integrate(preset, controls, createInitialState(preset), preConditionS);
  const labels = labelTrajectory(preset, controls, conditioned);
  const sample: Sample = {
    features: surrogateFeatures(preset, conditioned, controls),
    fuelTemp10sC: labels.fuelTemp10sC,
    timeToThresholdSec: labels.timeToThresholdSec,
    optimalRodInsertion: optimalRodInsertion(preset, conditioned, controls),
  };
  const insideEnvelope =
    conditioned.fuelTempC <= SURROGATE_ENVELOPE.maxFuelTempFraction * preset.coreDamageTempC &&
    Math.abs(fuelTempRate(preset, conditioned)) <= SURROGATE_ENVELOPE.maxFuelTempRateCPerS &&
    conditioned.thermalPowerW <=
      SURROGATE_ENVELOPE.maxPowerFactor * preset.thermalPowerNominalW &&
    labels.fuelTemp10sC < preset.coreDamageTempC;
  return { sample, insideEnvelope };
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round(fraction * (sorted.length - 1))));
  return sorted[index];
}

function report(headers: readonly string[], rows: number[][]): void {
  const lines = headers.map((header, column) => {
    const values = rows.map((row) => row[column]).sort((a, b) => a - b);
    const format = (value: number) => (Number.isFinite(value) ? value.toPrecision(4) : 'n/a');
    return `${header}: min=${format(values[0])} p50=${format(percentile(values, 0.5))} p90=${format(
      percentile(values, 0.9),
    )} max=${format(values[values.length - 1])}`;
  });
  console.error(lines.join('\n'));
}

function main(): void {
  const scenarioCount = Math.round(readNumberArg('scenarios', DEFAULT_SCENARIOS));
  const seed = Math.round(readNumberArg('seed', DEFAULT_SEED));
  const random = mulberry32(seed);
  const presets = [REACTOR_PRESETS.MODERN_PWR, REACTOR_PRESETS.LEGACY_RBMK];

  const rows: string[] = [];
  const featureRows: number[][] = [];
  const labelRows: number[][] = [];
  let rejected = 0;
  let attempts = 0;

  while (rows.length < scenarioCount) {
    attempts += 1;
    const preset = presets[random() < 0.5 ? 0 : 1];
    const controls = drawControls(random);
    const preConditionS = drawPreConditionS(random);
    const { sample, insideEnvelope } = buildSample(preset, controls, preConditionS);
    if (!insideEnvelope) {
      rejected += 1;
      continue;
    }
    featureRows.push(sample.features);
    labelRows.push([sample.fuelTemp10sC, sample.timeToThresholdSec, sample.optimalRodInsertion]);
    rows.push([...sample.features, sample.fuelTemp10sC, sample.timeToThresholdSec, sample.optimalRodInsertion].join(','));
  }

  console.error(
    `scenarios=${rows.length} attempts=${attempts} rejected=${rejected} seed=${seed} subStepS=${SUB_STEP_S}`,
  );
  report(SURROGATE_FEATURE_NAMES, featureRows);
  report(LABEL_HEADER, labelRows);
  process.stdout.write(`${[CSV_HEADER, ...rows].join('\n')}\n`);
}

main();
