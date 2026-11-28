import { describe, expect, it } from 'vitest';
import {
  classifyDoseZone,
  dispersionCoefficients,
  doseRateFromConcentration,
  doseRateFromRelease,
  groundConcentration,
  type PlumeInput,
  type StabilityClass,
} from './gaussianPlume';

const ALL_CLASSES: StabilityClass[] = ['A', 'B', 'C', 'D', 'E', 'F'];

const BASE_INPUT: PlumeInput = {
  releaseRateBq: 1e12,
  windSpeedMs: 3,
  releaseHeightM: 0,
  downwindDistanceM: 1000,
  crosswindOffsetM: 0,
  stabilityClass: 'D',
};

describe('dispersion coefficients', () => {
  it('returns finite positive coefficients for every stability class', () => {
    for (const stabilityClass of ALL_CLASSES) {
      const { sigmaY, sigmaZ } = dispersionCoefficients(stabilityClass, 1000);
      expect(Number.isFinite(sigmaY) && sigmaY > 0, stabilityClass).toBe(true);
      expect(Number.isFinite(sigmaZ) && sigmaZ > 0, stabilityClass).toBe(true);
    }
  });

  it('disperses neutral conditions more than stable conditions', () => {
    const neutral = dispersionCoefficients('D', 1000);
    const stable = dispersionCoefficients('F', 1000);
    expect(neutral.sigmaY).toBeGreaterThan(stable.sigmaY);
    expect(neutral.sigmaZ).toBeGreaterThan(stable.sigmaZ);
  });

  it('rejects an unknown stability class and a non-positive distance', () => {
    expect(() => dispersionCoefficients('Z' as StabilityClass, 1000)).toThrow(/stabilityClass/);
    expect(() => dispersionCoefficients('D', 0)).toThrow(/downwindDistanceM/);
    expect(() => dispersionCoefficients('D', -5)).toThrow(/downwindDistanceM/);
  });
});

describe('ground concentration', () => {
  it('matches the Gaussian plume expression on the centre line', () => {
    const { sigmaY, sigmaZ } = dispersionCoefficients('D', 1000);
    const expected =
      (BASE_INPUT.releaseRateBq / (Math.PI * BASE_INPUT.windSpeedMs * sigmaY * sigmaZ)) *
      Math.exp(-(BASE_INPUT.releaseHeightM ** 2) / (2 * sigmaZ ** 2));
    expect(groundConcentration(BASE_INPUT)).toBeCloseTo(expected, 6);
  });

  it('decreases monotonically with downwind distance', () => {
    let previous = Number.POSITIVE_INFINITY;
    for (let distance = 100; distance <= 20000; distance += 100) {
      const concentration = groundConcentration({ ...BASE_INPUT, downwindDistanceM: distance });
      expect(concentration).toBeLessThan(previous);
      previous = concentration;
    }
  });

  it('decreases monotonically away from the centre line', () => {
    let previous = Number.POSITIVE_INFINITY;
    for (let offset = 0; offset <= 2000; offset += 50) {
      const concentration = groundConcentration({ ...BASE_INPUT, crosswindOffsetM: offset });
      expect(concentration).toBeLessThan(previous);
      previous = concentration;
    }
  });

  it('rejects invalid inputs by name', () => {
    expect(() => groundConcentration({ ...BASE_INPUT, windSpeedMs: 0 })).toThrow(/windSpeedMs/);
    expect(() => groundConcentration({ ...BASE_INPUT, windSpeedMs: -2 })).toThrow(/windSpeedMs/);
    expect(() => groundConcentration({ ...BASE_INPUT, downwindDistanceM: 0 })).toThrow(/downwindDistanceM/);
    expect(() => groundConcentration({ ...BASE_INPUT, releaseRateBq: -1 })).toThrow(/releaseRateBq/);
    expect(() => groundConcentration({ ...BASE_INPUT, releaseHeightM: -10 })).toThrow(/releaseHeightM/);
    expect(() => groundConcentration({ ...BASE_INPUT, stabilityClass: 'Z' as StabilityClass })).toThrow(/stabilityClass/);
  });
});

describe('dose rate', () => {
  it('reproduces the Cs-137 gamma dose constant at 1 km in class D', () => {
    const doseRate = doseRateFromRelease({
      ...BASE_INPUT,
      releaseRateBq: 3.7e10,
      downwindDistanceM: 1000,
    });
    // 2.6 R.m2 per hour per Ci scaled to 1 km is 2.6e-5 mSv/h; the cloud is
    // more dilute than the point source of the same activity.
    expect(doseRate / 2.6e-5).toBeGreaterThan(0.25);
    expect(doseRate / 2.6e-5).toBeLessThan(4);
  });

  it('scales linearly with the release rate', () => {
    const single = doseRateFromRelease(BASE_INPUT);
    const double = doseRateFromRelease({ ...BASE_INPUT, releaseRateBq: BASE_INPUT.releaseRateBq * 2 });
    expect(double / single).toBeCloseTo(2, 10);
  });

  it('rejects a negative concentration', () => {
    expect(() => doseRateFromConcentration(-1)).toThrow(/concentrationBqPerM3/);
  });
});

describe('IAEA hazard zones', () => {
  it('classifies the documented boundaries', () => {
    expect(classifyDoseZone(10)).toBe('red');
    expect(classifyDoseZone(25)).toBe('red');
    expect(classifyDoseZone(5)).toBe('orange');
    expect(classifyDoseZone(0.5)).toBe('yellow');
    expect(classifyDoseZone(0.05)).toBe('outside');
  });

  it('rejects a negative dose rate', () => {
    expect(() => classifyDoseZone(-1)).toThrow(/doseRateMsVPerHour/);
  });
});
