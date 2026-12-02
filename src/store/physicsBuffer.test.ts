import { describe, expect, it } from 'vitest';
import { BUFFER_POINTS, TelemetryBuffer } from './physicsBuffer';

function sample(value: number): number[] {
  return [value, value * 2, value * 3, value * 4];
}

describe('telemetry buffer', () => {
  it('keeps the newest samples and drops the oldest ones', () => {
    const buffer = new TelemetryBuffer();
    for (let index = 0; index < BUFFER_POINTS + 10; index += 1) {
      buffer.push(sample(index));
    }

    expect(buffer.length).toBe(BUFFER_POINTS);
    expect(buffer.latest('fuelTempC')).toBe(BUFFER_POINTS + 9);
    expect(buffer.series('fuelTempC')[0]).toBe(10);
  });

  it('returns the values from oldest to newest', () => {
    const buffer = new TelemetryBuffer();
    buffer.push(sample(1));
    buffer.push(sample(2));
    buffer.push(sample(3));

    expect(Array.from(buffer.series('fuelTempC'))).toEqual([1, 2, 3]);
    expect(buffer.latest('reactivity')).toBe(12);
  });

  it('starts empty', () => {
    const buffer = new TelemetryBuffer();
    expect(buffer.length).toBe(0);
    expect(buffer.latest('fuelTempC')).toBe(0);
  });
});
