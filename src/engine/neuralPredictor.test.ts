import { describe, expect, it } from 'vitest';
import weightsRaw from '../data/modelWeights.json?raw';
import weights from '../data/modelWeights.json';
import { predictSurrogate, type SurrogatePrediction } from './neuralPredictor';
import { SURROGATE_ENVELOPE, SURROGATE_LABEL_HORIZON_S } from './surrogateFeatures';
import {
  DEFAULT_SUB_STEP_S,
  REACTOR_PRESETS,
  createInitialState,
  fuelTempRate,
  step,
  voidFraction,
  type Controls,
  type ReactorPreset,
  type ReactorState,
} from './rk4Solver';

/** Held-out seed: the acceptance set must not be the training set. */
const TEST_SEED = 987654321;

/** Deterministic PRNG, mirrored from the dataset generator so the draws are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawScenario(random: () => number): {
  preset: ReactorPreset;
  controls: Controls;
  preConditionS: number;
} {
  const preset = random() < 0.5 ? REACTOR_PRESETS.MODERN_PWR : REACTOR_PRESETS.LEGACY_RBMK;
  const controls: Controls = {
    rodInsertion: random() < 0.5 ? random() : random() * 0.2,
    pumpFlowMultiplier: random() < 0.6 ? 0.4 + random() * 0.6 : random() * 0.4,
    scram: random() < 0.03,
  };
  const preConditionS = random() < 0.5 ? random() * 2 : random() * 60;
  return { preset, controls, preConditionS };
}

function integrate(
  preset: ReactorPreset,
  controls: Controls,
  state: ReactorState,
  durationS: number,
): ReactorState {
  const steps = Math.round(durationS / DEFAULT_SUB_STEP_S);
  let current = state;
  for (let index = 0; index < steps; index += 1) {
    current = step(current, preset, controls, DEFAULT_SUB_STEP_S);
  }
  return current;
}

interface Evaluation {
  prediction: SurrogatePrediction;
  exactFuelTemp10sC: number;
  sampledFuelTempC: number;
  exactRodInsertion: number;
}

/** Rod insertion that cancels every reactivity term except the rods themselves. */
function exactRodInsertion(
  preset: ReactorPreset,
  state: ReactorState,
  controls: Controls,
): number {
  const doppler = preset.dopplerCoefficientPerC * (state.fuelTempC - preset.initialFuelTempC);
  const voidTerm = preset.voidCoefficientPerFullVoid * voidFraction(preset, state.coolantTempC);
  const scram = controls.scram ? preset.scramReactivity : 0;
  const value = -(doppler + voidTerm + scram) / preset.rodReactivityAtFullInsertion;
  return Math.min(1, Math.max(0, value));
}

/** Scenarios inside the documented envelope, with the exact 0.5 ms solver as reference. */
function evaluateScenarios(count: number): Evaluation[] {
  const random = mulberry32(TEST_SEED);
  const evaluations: Evaluation[] = [];
  let attempts = 0;
  while (evaluations.length < count && attempts < count * 50) {
    attempts += 1;
    const { preset, controls, preConditionS } = drawScenario(random);
    const state = integrate(preset, controls, createInitialState(preset), preConditionS);
    const exact = integrate(preset, controls, state, SURROGATE_LABEL_HORIZON_S);
    const exactFuelTemp10sC = exact.fuelTempC;
    const insideEnvelope =
      state.fuelTempC <= SURROGATE_ENVELOPE.maxFuelTempFraction * preset.coreDamageTempC &&
      Math.abs(fuelTempRate(preset, state)) <= SURROGATE_ENVELOPE.maxFuelTempRateCPerS &&
      state.thermalPowerW <= SURROGATE_ENVELOPE.maxPowerFactor * preset.thermalPowerNominalW &&
      exactFuelTemp10sC < preset.coreDamageTempC;
    if (!insideEnvelope) continue;
    evaluations.push({
      prediction: predictSurrogate(preset, state, controls),
      exactFuelTemp10sC,
      sampledFuelTempC: state.fuelTempC,
      exactRodInsertion: exactRodInsertion(preset, state, controls),
    });
  }
  return evaluations;
}

function mean(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

describe('surrogate weight file', () => {
  it('matches the documented topology and stays below 25 KB', () => {
    const layerSizes = weights.layers.map((layer) => [layer.inputSize, layer.outputSize]);
    expect(layerSizes).toEqual([
      [8, 32],
      [32, 16],
      [16, 3],
    ]);
    const parameterCount = weights.layers.reduce(
      (total, layer) => total + layer.inputSize * layer.outputSize + layer.outputSize,
      0,
    );
    expect(parameterCount).toBe(867);
    expect(weightsRaw.length).toBeLessThan(25 * 1024);
  });
});

describe('surrogate inference', () => {
  it('is deterministic and finite', () => {
    const preset = REACTOR_PRESETS.MODERN_PWR;
    const state = createInitialState(preset);
    const controls = { rodInsertion: 0.2, pumpFlowMultiplier: 0.8, scram: false };
    const first = predictSurrogate(preset, state, controls);
    const second = predictSurrogate(preset, state, controls);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(Number.isFinite(first.predictedFuelTemp10sC)).toBe(true);
    expect(Number.isFinite(first.timeToThresholdSec)).toBe(true);
    expect(Number.isFinite(first.recommendedRodInsertion)).toBe(true);
    expect(Number.isFinite(first.confidence)).toBe(true);
    expect(first.recommendedRodInsertion).toBeGreaterThanOrEqual(0);
    expect(first.recommendedRodInsertion).toBeLessThanOrEqual(1);
  });

  it('keeps confidence inside the envelope and flags far out-of-distribution inputs', () => {
    const preset = REACTOR_PRESETS.MODERN_PWR;
    const nominal = predictSurrogate(preset, createInitialState(preset), {
      rodInsertion: 0,
      pumpFlowMultiplier: 1,
      scram: false,
    });
    expect(nominal.confidence).toBeGreaterThanOrEqual(0.6);
    expect(nominal.outOfDistribution).toBe(false);
    expect(nominal.label).toBeNull();

    const absurd = {
      ...createInitialState(preset),
      thermalPowerW: 5e12,
      fuelTempC: 1900,
      coolantTempC: 480,
    };
    const far = predictSurrogate(preset, absurd, { rodInsertion: 0, pumpFlowMultiplier: 1, scram: false });
    expect(far.outOfDistribution).toBe(true);
    expect(far.confidence).toBeLessThan(0.6);
    expect(far.label).toBe('LOW CONFIDENCE (OOD)');
  });

  it('predicts within the latency budget', () => {
    const preset = REACTOR_PRESETS.LEGACY_RBMK;
    const state = createInitialState(preset);
    const controls = { rodInsertion: 0, pumpFlowMultiplier: 0, scram: false };
    const runs = 1000;
    const started = performance.now();
    for (let index = 0; index < runs; index += 1) {
      predictSurrogate(preset, state, controls);
    }
    const perPredictionMs = (performance.now() - started) / runs;
    expect(perPredictionMs).toBeLessThan(1.5);
  });
});

describe('surrogate accuracy', () => {
  it(
    'matches the exact solver within the MAE budget over 100 held-out scenarios',
    () => {
      const evaluations = evaluateScenarios(100);
      expect(evaluations.length).toBe(100);

      const absoluteErrors = evaluations.map(
        (evaluation) =>
          Math.abs(evaluation.prediction.predictedFuelTemp10sC - evaluation.exactFuelTemp10sC),
      );
      const meanAbsoluteError = mean(absoluteErrors);

      const baselineErrors = evaluations.map((evaluation) =>
        Math.abs(evaluation.exactFuelTemp10sC - evaluation.sampledFuelTempC),
      );
      const baselineMeanAbsoluteError = mean(baselineErrors);

      expect(meanAbsoluteError).toBeLessThan(35);
      expect(meanAbsoluteError).toBeLessThan(0.5 * baselineMeanAbsoluteError);
    },
    120_000,
  );

  it(
    'recommends a rod position and a damage state that agree with the solver',
    () => {
      const evaluations = evaluateScenarios(100);

      const rodErrors = evaluations.map(
        (evaluation) =>
          Math.abs(evaluation.prediction.recommendedRodInsertion - evaluation.exactRodInsertion),
      );
      expect(mean(rodErrors)).toBeLessThan(0.1);

      // Every held-out scenario stays below the damage threshold, so the budget
      // covers the false-positive direction: no damage countdown for a stable core.
      const stableVerdicts = evaluations.filter(
        (evaluation) => evaluation.prediction.timeToThresholdSec === -1,
      ).length;
      expect(stableVerdicts / evaluations.length).toBeGreaterThanOrEqual(0.95);
    },
    120_000,
  );
});
