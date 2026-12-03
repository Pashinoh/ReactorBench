/**
 * Documented presentation mappings for the workbench block visuals.
 *
 * The stops and thresholds come from
 * docs/frontend_60_fps_architecture_spec.md section 5, and the colours mirror
 * the design tokens in src/index.css. They live here so that no component
 * repeats them.
 */

/** Fuel temperature where the core gradient starts, degrees Celsius. */
export const THERMAL_COLD_C = 300;
/** Fuel temperature where the core gradient passes the tactical accent. */
export const THERMAL_HOT_C = 900;
/** Fuel temperature where the core gradient reaches the critical colour. */
export const THERMAL_CRITICAL_C = 1800;
/** Fuel temperature at which coolant connections turn critical. */
export const PIPE_CRITICAL_FUEL_TEMP_C = 1100;
/** Coolant void fraction above which bubble particles appear. */
export const VOID_BUBBLE_THRESHOLD = 0.02;
/** Largest number of bubble particles drawn over one block. */
export const MAX_BUBBLES = 10;

const COLD_HEX = '#1E2631';
const HOT_HEX = '#F16D34';
const CRITICAL_HEX = '#EF4444';
const COOLANT_HEX = '#38BDF8';

function mixHex(from: string, to: string, ratio: number): string {
  const fromValue = Number.parseInt(from.slice(1), 16);
  const toValue = Number.parseInt(to.slice(1), 16);
  const channel = (shift: number): number => {
    const start = (fromValue >> shift) & 0xff;
    const end = (toValue >> shift) & 0xff;
    return Math.round(start + (end - start) * ratio);
  };
  const red = channel(16).toString(16).padStart(2, '0');
  const green = channel(8).toString(16).padStart(2, '0');
  const blue = channel(0).toString(16).padStart(2, '0');
  return `#${red}${green}${blue}`.toUpperCase();
}

/** Core fill colour for a fuel temperature. */
export function thermalFill(fuelTempC: number): string {
  if (!Number.isFinite(fuelTempC) || fuelTempC <= THERMAL_COLD_C) return COLD_HEX;
  if (fuelTempC >= THERMAL_CRITICAL_C) return CRITICAL_HEX;
  if (fuelTempC <= THERMAL_HOT_C) {
    return mixHex(COLD_HEX, HOT_HEX, (fuelTempC - THERMAL_COLD_C) / (THERMAL_HOT_C - THERMAL_COLD_C));
  }
  return mixHex(HOT_HEX, CRITICAL_HEX, (fuelTempC - THERMAL_HOT_C) / (THERMAL_CRITICAL_C - THERMAL_HOT_C));
}

/** Coolant connection colour for a fuel temperature. */
export function coolantPipeColour(fuelTempC: number): string {
  return fuelTempC >= PIPE_CRITICAL_FUEL_TEMP_C ? CRITICAL_HEX : COOLANT_HEX;
}

/** Number of bubble particles to draw for a coolant void fraction. */
export function bubbleCount(voidFraction: number): number {
  if (!Number.isFinite(voidFraction) || voidFraction <= VOID_BUBBLE_THRESHOLD) return 0;
  const span = 1 - VOID_BUBBLE_THRESHOLD;
  const ratio = Math.min((voidFraction - VOID_BUBBLE_THRESHOLD) / span, 1);
  return Math.max(1, Math.round(ratio * MAX_BUBBLES));
}
