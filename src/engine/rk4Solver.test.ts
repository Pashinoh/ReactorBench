import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SUB_STEP_S,
  NOMINAL_CONTROLS,
  REACTOR_PRESETS,
  createInitialState,
  fuelTempRate,
  simulate,
  step,
  totalReactivity,
  voidFraction,
} from './rk4Solver';

const PWR = REACTOR_PRESETS.MODERN_PWR;
const RBMK = REACTOR_PRESETS.LEGACY_RBMK;

const PUMP_FAILED = { rodInsertion: 0, pumpFlowMultiplier: 0, scram: false };

describe('nominal steady state', () => {
  it('holds power and temperatures for 60 s', () => {
    const samples = simulate(PWR, NOMINAL_CONTROLS, { durationS: 60, sampleHz: 10 });
    const nominalPower = PWR.thermalPowerNominalW;
    for (const sample of samples) {
      expect(Math.abs(sample.thermalPowerW - nominalPower) / nominalPower).toBeLessThan(0.01);
      expect(Math.abs(sample.fuelTempC - PWR.initialFuelTempC)).toBeLessThan(1);
      expect(Math.abs(sample.coolantTempC - PWR.coolantNominalTempC)).toBeLessThan(1);
    }
  });

  it('produces bit-identical samples on repeated runs', () => {
    const first = simulate(PWR, NOMINAL_CONTROLS, { durationS: 5, sampleHz: 20 });
    const second = simulate(PWR, NOMINAL_CONTROLS, { durationS: 5, sampleHz: 20 });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

describe('reactivity and controls', () => {
  it('produces no void reactivity below the boiling point', () => {
    const state = { ...createInitialState(PWR), coolantTempC: PWR.coolantBoilTempC - 10 };
    expect(voidFraction(PWR, state.coolantTempC)).toBe(0);
    expect(totalReactivity(PWR, state, NOMINAL_CONTROLS)).toBe(0);
    expect(voidFraction(PWR, PWR.coolantBoilTempC + 50)).toBeCloseTo(0.5, 10);
    expect(voidFraction(PWR, PWR.coolantDryoutTempC + 100)).toBe(1);
  });

  it('applies rod insertion as negative reactivity', () => {
    const state = createInitialState(PWR);
    const reactivity = totalReactivity(PWR, state, { ...NOMINAL_CONTROLS, rodInsertion: 1 });
    expect(reactivity).toBeCloseTo(PWR.rodReactivityAtFullInsertion, 12);
  });

  it('drops reactivity and power on SCRAM', () => {
    const scrammed = step(createInitialState(PWR), PWR, { ...NOMINAL_CONTROLS, scram: true }, DEFAULT_SUB_STEP_S);
    expect(scrammed.reactivity).toBeCloseTo(PWR.scramReactivity, 4);

    const samples = simulate(PWR, { ...NOMINAL_CONTROLS, scram: true }, { durationS: 2, sampleHz: 50 });
    expect(samples[samples.length - 1].thermalPowerW).toBeLessThan(500e6);
  });

  it('flags core damage above the damage threshold', () => {
    const hot = { ...createInitialState(PWR), fuelTempC: PWR.coreDamageTempC + 10 };
    expect(step(hot, PWR, NOMINAL_CONTROLS, DEFAULT_SUB_STEP_S).coreDamaged).toBe(true);
  });
});

describe('numerical stability', () => {
  it(
    'stays finite for 300 s with rods inserted and the pump failed',
    () => {
      const samples = simulate(
        PWR,
        { rodInsertion: 1, pumpFlowMultiplier: 0, scram: false },
        { durationS: 300, sampleHz: 5 },
      );
      for (const sample of samples) {
        expect(Number.isFinite(sample.thermalPowerW)).toBe(true);
        expect(Number.isFinite(sample.fuelTempC)).toBe(true);
        expect(Number.isFinite(sample.coolantTempC)).toBe(true);
        expect(Number.isFinite(sample.reactivity)).toBe(true);
      }
    },
    60_000,
  );

  it(
    'stays finite for 300 s in the legacy RBMK with the pump failed',
    () => {
      const samples = simulate(RBMK, PUMP_FAILED, { durationS: 300, sampleHz: 5 });
      for (const sample of samples) {
        expect(Number.isFinite(sample.thermalPowerW)).toBe(true);
        expect(Number.isFinite(sample.fuelTempC)).toBe(true);
        expect(Number.isFinite(sample.coolantTempC)).toBe(true);
        expect(Number.isFinite(sample.reactivity)).toBe(true);
      }
    },
    60_000,
  );
});

describe('inherent safety contrast', () => {
  it(
    'drops the modern PWR below 500 MW within 15 s of a pump failure',
    () => {
      const samples = simulate(PWR, PUMP_FAILED, { durationS: 30, sampleHz: 100 });
      const crossing = samples.find((sample) => sample.thermalPowerW < 500e6);
      expect(crossing).toBeDefined();
      expect(crossing?.timeS).toBeLessThan(15);
    },
    60_000,
  );

  it(
    'drives the legacy RBMK above 4500 MW within 30 s of a pump failure',
    () => {
      const samples = simulate(RBMK, PUMP_FAILED, { durationS: 60, sampleHz: 100 });
      const crossing = samples.find((sample) => sample.thermalPowerW > 4500e6);
      expect(crossing).toBeDefined();
      expect(crossing?.timeS).toBeLessThan(30);
    },
    60_000,
  );
});

describe('step size convergence', () => {
  it(
    'changes thermal power by less than 1% when the sub-step is halved',
    () => {
      const coarse = simulate(PWR, PUMP_FAILED, { durationS: 10, sampleHz: 100, subStepS: DEFAULT_SUB_STEP_S });
      const fine = simulate(PWR, PUMP_FAILED, { durationS: 10, sampleHz: 100, subStepS: DEFAULT_SUB_STEP_S / 2 });
      expect(coarse.length).toBe(fine.length);
      for (let index = 0; index < coarse.length; index += 1) {
        const reference = Math.max(Math.abs(fine[index].thermalPowerW), 1);
        expect(Math.abs(coarse[index].thermalPowerW - fine[index].thermalPowerW) / reference).toBeLessThan(0.01);
      }
    },
    60_000,
  );
});

describe('fuel temperature rate', () => {
  it(
    'matches the temperature change over one RK4 step within 1 percent',
    () => {
      const samples = simulate(PWR, PUMP_FAILED, { durationS: 5, sampleHz: 100 });
      const state = samples[samples.length - 1];
      const next = step(state, PWR, PUMP_FAILED, DEFAULT_SUB_STEP_S);
      const rate = fuelTempRate(PWR, state);
      const measured = (next.fuelTempC - state.fuelTempC) / DEFAULT_SUB_STEP_S;
      expect(Math.abs(rate)).toBeGreaterThan(1);
      expect(Math.abs(measured - rate) / Math.abs(rate)).toBeLessThan(0.01);
    },
    60_000,
  );
});

describe('electrical output', () => {
  it('reports electrical power at 33% of thermal power and accumulates energy', () => {
    const samples = simulate(PWR, NOMINAL_CONTROLS, { durationS: 10, sampleHz: 10 });
    expect(samples[0].electricPowerW).toBeCloseTo(PWR.thermalPowerNominalW * 0.33, 3);
    for (let index = 1; index < samples.length; index += 1) {
      expect(samples[index].energyJ).toBeGreaterThanOrEqual(samples[index - 1].energyJ);
    }
    const expectedEnergyJ = PWR.thermalPowerNominalW * 0.33 * 10;
    expect(samples[samples.length - 1].energyJ).toBeCloseTo(expectedEnergyJ, -6);
  });
});
