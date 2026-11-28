/**
 * Client-side forward pass of the offline-trained neural surrogate.
 *
 * Pure TypeScript: no machine-learning library, no randomness, no wall-clock
 * time, so the same input always produces the same prediction. Every value is
 * advisory; the deterministic RK4 solver remains the only authority on safety
 * status.
 */

import weightsJson from '../data/modelWeights.json';
import { SURROGATE_LABEL_HORIZON_S, surrogateFeatures } from './surrogateFeatures';
import type { Controls, ReactorPreset, ReactorState } from './rk4Solver';

interface DenseLayer {
  inputSize: number;
  outputSize: number;
  weights: number[][];
  biases: number[];
}

interface SurrogateWeights {
  meta: {
    architecture: string;
    activation: string;
    seed: number;
    epochs: number;
    learningRate: number;
    batchSize: number;
    huberDelta: number;
    scenarios: number;
    datasetSubStepS: number;
    labelHorizonSec: number;
    thresholdHorizonSec: number;
  };
  inputMean: number[];
  inputStd: number[];
  targetMean: number[];
  targetStd: number[];
  layers: DenseLayer[];
}

const WEIGHTS: SurrogateWeights = weightsJson;

/** Z-score beyond which the input counts as out of distribution. */
const OOD_LIMIT = 3;
/** Confidence floor inside the training envelope. */
const CONFIDENCE_FLOOR = 0.6;

export interface SurrogatePrediction {
  /** Predicted fuel temperature 10 seconds ahead, degrees Celsius. */
  predictedFuelTemp10sC: number;
  /** Seconds until the damage threshold; -1 when the core is predicted to stay below it. */
  timeToThresholdSec: number;
  /** Recommended rod insertion in [0, 1]. */
  recommendedRodInsertion: number;
  /** Confidence in [0, 1]; at or above 0.6 inside the training envelope. */
  confidence: number;
  /** Largest absolute feature Z-score against the training distribution. */
  oodScore: number;
  outOfDistribution: boolean;
  /** `LOW CONFIDENCE (OOD)` when the input is outside the training envelope. */
  label: string | null;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Dense layer with ReLU on every hidden layer and a linear output layer. */
function forwardPass(input: number[], weights: SurrogateWeights): number[] {
  let activation = input;
  for (let layerIndex = 0; layerIndex < weights.layers.length - 1; layerIndex += 1) {
    const layer = weights.layers[layerIndex];
    const next: number[] = [];
    for (let output = 0; output < layer.outputSize; output += 1) {
      let sum = layer.biases[output];
      for (let index = 0; index < layer.inputSize; index += 1) {
        sum += layer.weights[output][index] * activation[index];
      }
      next.push(sum > 0 ? sum : 0);
    }
    activation = next;
  }
  const outputLayer = weights.layers[weights.layers.length - 1];
  const output: number[] = [];
  for (let unit = 0; unit < outputLayer.outputSize; unit += 1) {
    let sum = outputLayer.biases[unit];
    for (let index = 0; index < outputLayer.inputSize; index += 1) {
      sum += outputLayer.weights[unit][index] * activation[index];
    }
    output.push(sum);
  }
  return output;
}

/** Largest absolute Z-score of the features against the training distribution. */
export function oodScore(features: number[], weights: SurrogateWeights = WEIGHTS): number {
  let maxZ = 0;
  for (let index = 0; index < features.length; index += 1) {
    const z = Math.abs((features[index] - weights.inputMean[index]) / weights.inputStd[index]);
    if (z > maxZ) maxZ = z;
  }
  return maxZ;
}

/** Confidence that drops continuously inside the envelope and below 60 percent outside it. */
export function confidenceFromOod(maxZ: number): number {
  if (maxZ <= OOD_LIMIT) return 1 - 0.4 * (maxZ / OOD_LIMIT) ** 2;
  return Math.max(0, CONFIDENCE_FLOOR - 0.1 * (maxZ - OOD_LIMIT));
}

/**
 * Predict fuel temperature 10 seconds ahead, time to the damage threshold, and a
 * recommended rod insertion from the current reactor state.
 */
export function predictSurrogate(
  preset: ReactorPreset,
  state: ReactorState,
  controls: Controls,
): SurrogatePrediction {
  const features = surrogateFeatures(preset, state, controls);
  const normalised = features.map(
    (value, index) => (value - WEIGHTS.inputMean[index]) / WEIGHTS.inputStd[index],
  );
  const raw = forwardPass(normalised, WEIGHTS).map(
    (value, index) => value * WEIGHTS.targetStd[index] + WEIGHTS.targetMean[index],
  );

  const predictedFuelTemp10sC = raw[0];
  const maxZ = oodScore(features);
  const confidence = confidenceFromOod(maxZ);
  const outOfDistribution = maxZ > OOD_LIMIT;

  return {
    predictedFuelTemp10sC,
    timeToThresholdSec:
      predictedFuelTemp10sC < preset.coreDamageTempC
        ? -1
        : clamp(raw[1], 0, SURROGATE_LABEL_HORIZON_S),
    recommendedRodInsertion: clamp(raw[2], 0, 1),
    confidence,
    oodScore: maxZ,
    outOfDistribution,
    label: outOfDistribution ? 'LOW CONFIDENCE (OOD)' : null,
  };
}
