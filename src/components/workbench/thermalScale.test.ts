/**
 * Tests for the workbench thermal scale.
 *
 * The stops and thresholds are documented in
 * docs/frontend_60_fps_architecture_spec.md section 5.
 */

import { describe, it, expect } from 'vitest';
import {
  bubbleCount,
  coolantPipeColour,
  thermalFill,
  MAX_BUBBLES,
  PIPE_CRITICAL_FUEL_TEMP_C,
  THERMAL_COLD_C,
  THERMAL_CRITICAL_C,
  THERMAL_HOT_C,
  VOID_BUBBLE_THRESHOLD,
} from './thermalScale';

describe('thermal fill', () => {
  it('keeps the cold colour at and below the cold stop', () => {
    expect(thermalFill(THERMAL_COLD_C)).toBe('#1E2631');
    expect(thermalFill(100)).toBe('#1E2631');
  });

  it('reaches the tactical accent at the hot stop', () => {
    expect(thermalFill(THERMAL_HOT_C)).toBe('#F16D34');
  });

  it('reaches the critical colour at and above the critical stop', () => {
    expect(thermalFill(THERMAL_CRITICAL_C)).toBe('#EF4444');
    expect(thermalFill(2200)).toBe('#EF4444');
  });

  it('moves along the gradient as the temperature rises', () => {
    expect(thermalFill(600)).not.toBe(thermalFill(300));
    expect(thermalFill(600)).not.toBe(thermalFill(900));
    expect(thermalFill(1300)).not.toBe(thermalFill(900));
  });
});

describe('coolant pipe colour', () => {
  it('uses the coolant colour below the critical fuel threshold', () => {
    expect(coolantPipeColour(PIPE_CRITICAL_FUEL_TEMP_C - 1)).toBe('#38BDF8');
  });

  it('uses the critical colour at and above the critical fuel threshold', () => {
    expect(coolantPipeColour(PIPE_CRITICAL_FUEL_TEMP_C)).toBe('#EF4444');
    expect(coolantPipeColour(1600)).toBe('#EF4444');
  });
});

describe('bubble count', () => {
  it('is zero at and below the void threshold', () => {
    expect(bubbleCount(0)).toBe(0);
    expect(bubbleCount(VOID_BUBBLE_THRESHOLD)).toBe(0);
  });

  it('appears above the void threshold', () => {
    expect(bubbleCount(VOID_BUBBLE_THRESHOLD + 0.01)).toBeGreaterThan(0);
  });

  it('grows with the void fraction', () => {
    expect(bubbleCount(0.4)).toBeGreaterThan(bubbleCount(0.2));
    expect(bubbleCount(0.2)).toBeGreaterThan(bubbleCount(0.05));
  });

  it('stops at the documented maximum', () => {
    expect(bubbleCount(1)).toBe(MAX_BUBBLES);
    expect(bubbleCount(2)).toBe(MAX_BUBBLES);
  });
});
