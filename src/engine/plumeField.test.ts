import { describe, expect, it } from 'vitest';
import {
  buildPlumeField,
  doseAtPoint,
  type PlumeScenario,
  peakDose,
  ZONE_ORDER,
  DEFAULT_RELEASE_SCENARIO,
  DEFAULT_SURVEY_GRID,
} from './plumeField';
import { classifyDoseZone } from './gaussianPlume';

describe('buildPlumeField', () => {
  it('builds default 120x120 field with correct array lengths', () => {
    const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO, DEFAULT_SURVEY_GRID);
    expect(field.columns).toBe(120);
    expect(field.rows).toBe(120);
    expect(field.concentrations.length).toBe(120 * 120);
    expect(field.doseRates.length).toBe(120 * 120);
    expect(field.zones.length).toBe(120 * 120);
  });

  it('at least one cell has positive dose rate', () => {
    const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO, DEFAULT_SURVEY_GRID);
    const maxDose = Math.max(...field.doseRates);
    expect(maxDose).toBeGreaterThan(0);
  });

  it('peak.doseRateMsVPerHour equals maximum of doseRates', () => {
    const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO, DEFAULT_SURVEY_GRID);
    const maxDose = Math.max(...field.doseRates);
    expect(field.peak.doseRateMsVPerHour).toBeCloseTo(maxDose, 10);
  });

  it('peak.zone equals classifyDoseZone(peak.doseRateMsVPerHour)', () => {
    const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO, DEFAULT_SURVEY_GRID);
    expect(field.peak.zone).toBe(classifyDoseZone(field.peak.doseRateMsVPerHour));
  });

  it('zones[i] equals index in ZONE_ORDER of classifyDoseZone(doseRates[i])', () => {
    const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO, DEFAULT_SURVEY_GRID);
    for (let i = 0; i < field.doseRates.length; i++) {
      const expectedZone = classifyDoseZone(field.doseRates[i]);
      expect(field.zones[i]).toBe(ZONE_ORDER.indexOf(expectedZone));
    }
  });

  it('upwind cells are zero with wind from west', () => {
    const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO, DEFAULT_SURVEY_GRID);
    // The source sits in the middle of the survey area and a westerly wind
    // blows eastward, so every cell west of the source is upwind.
    for (let r = 0; r < field.rows; r++) {
      for (let c = 0; c < field.columns; c++) {
        const idx = c + r * field.columns;
        const cellX = (c + 0.5) * field.cellSizeM;
        if (cellX < DEFAULT_SURVEY_GRID.sourceX) {
          expect(field.doseRates[idx]).toBe(0);
          expect(field.concentrations[idx]).toBe(0);
          expect(field.zones[idx]).toBe(ZONE_ORDER.indexOf('outside'));
        }
      }
    }
  });

  it('doseAtPoint west of source returns 0 dose and outside zone', () => {
    const westX = DEFAULT_SURVEY_GRID.sourceX - 50;
    const result = doseAtPoint(
      DEFAULT_RELEASE_SCENARIO,
      westX,
      DEFAULT_SURVEY_GRID.sourceY,
      DEFAULT_SURVEY_GRID,
    );
    expect(result.doseRateMsVPerHour).toBe(0);
    expect(result.concentrationBqPerM3).toBe(0);
    expect(result.zone).toBe('outside');
  });

  it('highest dose cell is east of release with wind from west', () => {
    const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO, DEFAULT_SURVEY_GRID);
    const peakX = (field.peak.column + 0.5) * field.cellSizeM;
    expect(peakX).toBeGreaterThan(DEFAULT_SURVEY_GRID.sourceX);
  });

  it('highest dose cell is south of release with wind from north', () => {
    const northWindScenario: PlumeScenario = {
      ...DEFAULT_RELEASE_SCENARIO,
      windDirectionDeg: 0, // wind from north blows southward
    };
    const field = buildPlumeField(northWindScenario, DEFAULT_SURVEY_GRID);
    const peakY = DEFAULT_SURVEY_GRID.extentM - (field.peak.row + 0.5) * field.cellSizeM;
    expect(peakY).toBeLessThan(DEFAULT_SURVEY_GRID.sourceY);
  });

  it('throws for wind speed zero', () => {
    const invalidScenario: PlumeScenario = {
      ...DEFAULT_RELEASE_SCENARIO,
      windSpeedMs: 0,
    };
    expect(() => buildPlumeField(invalidScenario, DEFAULT_SURVEY_GRID)).toThrow(/windSpeedMs/);
  });

  it('doseAtPoint at downwind point reports positive dose', () => {
    const pointX = DEFAULT_SURVEY_GRID.sourceX + 2000;
    const pointY = DEFAULT_SURVEY_GRID.sourceY;
    const result = doseAtPoint(DEFAULT_RELEASE_SCENARIO, pointX, pointY, DEFAULT_SURVEY_GRID);
    expect(result.doseRateMsVPerHour).toBeGreaterThan(0);
    expect(result.concentrationBqPerM3).toBeGreaterThan(0);
    expect(result.downwindDistanceM).toBe(2000);
    expect(Math.abs(result.crosswindOffsetM)).toBeLessThan(0.001);
  });

  it('doseAtPoint downwind distance equals distance along wind axis', () => {
    const pointX = DEFAULT_SURVEY_GRID.sourceX + 1000;
    const pointY = DEFAULT_SURVEY_GRID.sourceY + 1000;
    const result = doseAtPoint(DEFAULT_RELEASE_SCENARIO, pointX, pointY, DEFAULT_SURVEY_GRID);

    // Wind from west: towardRad = 90 degrees, unitToward = (1, 0)
    const expectedDownwind = pointX - DEFAULT_SURVEY_GRID.sourceX;
    expect(result.downwindDistanceM).toBeCloseTo(expectedDownwind, 5);
  });

  it('doseAtPoint zone matches field for same location', () => {
    const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO, DEFAULT_SURVEY_GRID);

    // Find a downwind cell in the field
    const c = 50;
    const r = 50;
    const cellX = (c + 0.5) * field.cellSizeM;
    const cellY = field.extentM - (r + 0.5) * field.cellSizeM;

    const fieldZone = ZONE_ORDER[field.zones[c + r * field.columns]];
    const pointResult = doseAtPoint(DEFAULT_RELEASE_SCENARIO, cellX, cellY, DEFAULT_SURVEY_GRID);

    expect(pointResult.zone).toBe(fieldZone);
  });
});

describe('peakDose', () => {
  it('returns field.peak', () => {
    const field = buildPlumeField(DEFAULT_RELEASE_SCENARIO, DEFAULT_SURVEY_GRID);
    expect(peakDose(field)).toBe(field.peak);
  });
});

describe('invalid inputs', () => {
  it('throws for negative release rate', () => {
    const scenario: PlumeScenario = {
      ...DEFAULT_RELEASE_SCENARIO,
      releaseRateBq: -1,
    };
    expect(() => buildPlumeField(scenario, DEFAULT_SURVEY_GRID)).toThrow(/releaseRateBq/);
  });

  it('throws for negative release height', () => {
    const scenario: PlumeScenario = {
      ...DEFAULT_RELEASE_SCENARIO,
      releaseHeightM: -10,
    };
    expect(() => buildPlumeField(scenario, DEFAULT_SURVEY_GRID)).toThrow(/releaseHeightM/);
  });

  it('throws for wind speed below zero', () => {
    const scenario: PlumeScenario = {
      ...DEFAULT_RELEASE_SCENARIO,
      windSpeedMs: -1,
    };
    expect(() => buildPlumeField(scenario, DEFAULT_SURVEY_GRID)).toThrow(/windSpeedMs/);
  });
});