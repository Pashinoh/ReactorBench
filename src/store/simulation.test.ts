import { describe, expect, it } from 'vitest';
import { REACTOR_PRESETS, createInitialState } from '../engine/rk4Solver';
import { predictSurrogate } from '../engine/neuralPredictor';
import { TelemetryBuffer } from './physicsBuffer';
import { advanceFrame, FRAME_SIMULATED_S, FRAME_SUB_STEPS } from './simulation';

const preset = REACTOR_PRESETS.MODERN_PWR;
const controls = { rodInsertion: 0, pumpFlowMultiplier: 1, scram: false };

describe('simulation frame', () => {
  it('advances the documented amount of simulated time per frame', () => {
    const state = advanceFrame(createInitialState(preset), preset, controls);
    expect(state.timeS).toBeCloseTo(FRAME_SIMULATED_S, 9);
    expect(FRAME_SIMULATED_S).toBeCloseTo(0.016, 9);
  });

  it('does not depend on how the sub-steps are grouped into frames', () => {
    let manyFrames = createInitialState(preset);
    for (let frame = 0; frame < 60; frame += 1) {
      manyFrames = advanceFrame(manyFrames, preset, controls);
    }

    let fewFrames = createInitialState(preset);
    for (let frame = 0; frame < 30; frame += 1) {
      fewFrames = advanceFrame(fewFrames, preset, controls, FRAME_SUB_STEPS * 2);
    }

    expect(fewFrames).toEqual(manyFrames);
  });

  it('keeps one frame of work well inside the frame budget', () => {
    const state = createInitialState(preset);
    const buffer = new TelemetryBuffer();

    const started = performance.now();
    for (let frame = 0; frame < 60; frame += 1) {
      const next = advanceFrame(state, preset, controls);
      predictSurrogate(preset, next, controls);
      buffer.push([next.fuelTempC, next.thermalPowerW, next.coolantTempC, next.reactivity]);
    }
    const perFrameMs = (performance.now() - started) / 60;

    expect(perFrameMs).toBeLessThan(16.7);
  });
});
