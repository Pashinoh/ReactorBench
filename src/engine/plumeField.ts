/**
 * Plume field grid computation for surveying dose rates across a 2D area.
 * Pure TypeScript with no framework imports.
 */

import {
  classifyDoseZone,
  doseRateFromConcentration,
  groundConcentration,
  type HazardZone,
  type StabilityClass,
} from './gaussianPlume';

export interface PlumeScenario {
  releaseRateBq: number;
  releaseHeightM: number;
  windSpeedMs: number;
  /** Compass bearing the wind comes FROM in degrees: 0 north, 90 east, 180 south, 270 west. */
  windDirectionDeg: number;
  stabilityClass: StabilityClass;
}

export const DEFAULT_RELEASE_SCENARIO: PlumeScenario = {
  releaseRateBq: 1e17,
  releaseHeightM: 30,
  windSpeedMs: 5,
  windDirectionDeg: 270, // from the west
  stabilityClass: 'D',
};

export interface SurveyGrid {
  /** Side length of the square survey area, metres. */
  extentM: number;
  /** Cell size, metres. */
  cellSizeM: number;
  columns: number;
  rows: number;
  /** Release point position in metres, measured from the west edge and from the south edge. */
  sourceX: number;
  sourceY: number;
}

export const DEFAULT_SURVEY_GRID: SurveyGrid = {
  extentM: 24000,
  cellSizeM: 200,
  columns: 120,
  rows: 120,
  sourceX: 12000,
  sourceY: 12000,
};

export interface PlumeCell {
  concentrationBqPerM3: number;
  doseRateMsVPerHour: number;
  zone: HazardZone;
  downwindDistanceM: number;
  crosswindOffsetM: number;
  distanceFromSourceM: number;
}

export interface PlumeField {
  columns: number;
  rows: number;
  cellSizeM: number;
  extentM: number;
  concentrations: Float32Array;
  doseRates: Float32Array;
  /** Zone index per cell, indexing ZONE_ORDER. */
  zones: Uint8Array;
  peak: PlumeCell & { column: number; row: number };
}

export const ZONE_ORDER: HazardZone[] = ['red', 'orange', 'yellow', 'outside'];

// Column-major: cell index = column + row * columns
export function buildPlumeField(
  scenario: PlumeScenario,
  grid: SurveyGrid = DEFAULT_SURVEY_GRID,
): PlumeField {
  validateScenario(scenario);

  const totalCells = grid.columns * grid.rows;
  const concentrations = new Float32Array(totalCells);
  const doseRates = new Float32Array(totalCells);
  const zones = new Uint8Array(totalCells);

  // Wind unit vector: windDirectionDeg is FROM, so it blows TOWARD + 180
  const towardRad = ((scenario.windDirectionDeg + 180) * Math.PI) / 180;
  const unitToward = [Math.sin(towardRad), Math.cos(towardRad)] as [number, number];
  // Perpendicular: (unitToward.y, -unitToward.x)
  const unitPerp = [unitToward[1], -unitToward[0]] as [number, number];

  let peakDoseRate = -1;
  let peakColumn = 0;
  let peakRow = 0;
  let peakConcentration = 0;
  let peakDownwind = 0;
  let peakCrosswind = 0;
  let peakDistance = 0;
  let peakZone: HazardZone = 'outside';

  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.columns; c++) {
      const idx = c + r * grid.columns;
      // Cell centre coordinates
      const cellX = (c + 0.5) * grid.cellSizeM;
      const cellY = grid.extentM - (r + 0.5) * grid.cellSizeM;

      // Vector from source to point
      const dx = cellX - grid.sourceX;
      const dy = cellY - grid.sourceY;

      // Downwind and crosswind distances
      const downwindDist = dx * unitToward[0] + dy * unitToward[1];
      const crosswindDist = dx * unitPerp[0] + dy * unitPerp[1];
      const distance = Math.sqrt(dx * dx + dy * dy);

      let concentration = 0;
      let doseRate = 0;
      let zone: HazardZone = 'outside';

      if (downwindDist > 0) {
        concentration = groundConcentration({
          releaseRateBq: scenario.releaseRateBq,
          windSpeedMs: scenario.windSpeedMs,
          releaseHeightM: scenario.releaseHeightM,
          downwindDistanceM: downwindDist,
          crosswindOffsetM: crosswindDist,
          stabilityClass: scenario.stabilityClass,
        });
        doseRate = doseRateFromConcentration(concentration);
        zone = classifyDoseZone(doseRate);
      }

      concentrations[idx] = concentration;
      doseRates[idx] = doseRate;
      const storedDoseRate = doseRates[idx];
      zones[idx] = ZONE_ORDER.indexOf(zone);

      // Track peak (first cell wins on tie)
      if (storedDoseRate > peakDoseRate) {
        peakDoseRate = storedDoseRate;
        peakColumn = c;
        peakRow = r;
        peakConcentration = concentration;
        peakDownwind = downwindDist;
        peakCrosswind = crosswindDist;
        peakDistance = distance;
        peakZone = zone;
      }
    }
  }

  return {
    columns: grid.columns,
    rows: grid.rows,
    cellSizeM: grid.cellSizeM,
    extentM: grid.extentM,
    concentrations,
    doseRates,
    zones,
    peak: {
      concentrationBqPerM3: peakConcentration,
      doseRateMsVPerHour: peakDoseRate,
      zone: peakZone,
      downwindDistanceM: peakDownwind,
      crosswindOffsetM: peakCrosswind,
      distanceFromSourceM: peakDistance,
      column: peakColumn,
      row: peakRow,
    },
  };
}

function validateScenario(scenario: PlumeScenario): void {
  if (!Number.isFinite(scenario.releaseRateBq) || scenario.releaseRateBq < 0) {
    throw new Error('releaseRateBq must be non-negative');
  }
  if (!Number.isFinite(scenario.releaseHeightM) || scenario.releaseHeightM < 0) {
    throw new Error('releaseHeightM must be non-negative');
  }
  if (!Number.isFinite(scenario.windSpeedMs) || scenario.windSpeedMs <= 0) {
    throw new Error('windSpeedMs must be greater than zero');
  }
  if (!Number.isFinite(scenario.windDirectionDeg)) {
    throw new Error('windDirectionDeg must be finite');
  }
}

export function peakDose(field: PlumeField): PlumeField['peak'] {
  return field.peak;
}

export function doseAtPoint(
  scenario: PlumeScenario,
  pointX: number,
  pointY: number,
  grid: SurveyGrid = DEFAULT_SURVEY_GRID,
): PlumeCell {
  validateScenario(scenario);

  // Wind unit vector
  const towardRad = ((scenario.windDirectionDeg + 180) * Math.PI) / 180;
  const unitToward = [Math.sin(towardRad), Math.cos(towardRad)] as [number, number];
  const unitPerp = [unitToward[1], -unitToward[0]] as [number, number];

  const dx = pointX - grid.sourceX;
  const dy = pointY - grid.sourceY;

  const downwindDist = dx * unitToward[0] + dy * unitToward[1];
  const crosswindDist = dx * unitPerp[0] + dy * unitPerp[1];
  const distance = Math.sqrt(dx * dx + dy * dy);

  let concentration = 0;
  let doseRate = 0;
  let zone: HazardZone = 'outside';

  if (downwindDist > 0) {
    concentration = groundConcentration({
      releaseRateBq: scenario.releaseRateBq,
      windSpeedMs: scenario.windSpeedMs,
      releaseHeightM: scenario.releaseHeightM,
      downwindDistanceM: downwindDist,
      crosswindOffsetM: crosswindDist,
      stabilityClass: scenario.stabilityClass,
    });
    doseRate = doseRateFromConcentration(concentration);
    zone = classifyDoseZone(doseRate);
  }

  return {
    concentrationBqPerM3: concentration,
    doseRateMsVPerHour: doseRate,
    zone,
    downwindDistanceM: downwindDist,
    crosswindOffsetM: crosswindDist,
    distanceFromSourceM: distance,
  };
}