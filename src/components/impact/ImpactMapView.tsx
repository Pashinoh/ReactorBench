import { memo, useEffect, useMemo, useRef, useState, type JSX, type MouseEvent } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import {
  buildPlumeField,
  doseAtPoint,
  DEFAULT_SURVEY_GRID,
  ZONE_ORDER,
} from '../../engine/plumeField';
import {
  ZONE_THRESHOLDS_MS_V_PER_HOUR,
  type HazardZone,
  type StabilityClass,
} from '../../engine/gaussianPlume';
import {
  ENERGY_COMPARISON_METRICS,
  computeDecarbonization,
} from '../../engine/climateLedger';
import './impact.css';

interface ImpactMapViewProps {
  snapshot: AppSnapshot;
}

interface SurveyPoint {
  xM: number;
  yM: number;
}

const GRID = DEFAULT_SURVEY_GRID;

const STABILITY_CLASSES: { id: string; label: string }[] = [
  { id: 'A', label: 'A EXTREMELY UNSTABLE' },
  { id: 'B', label: 'B UNSTABLE' },
  { id: 'C', label: 'C SLIGHTLY UNSTABLE' },
  { id: 'D', label: 'D NEUTRAL' },
  { id: 'E', label: 'E SLIGHTLY STABLE' },
  { id: 'F', label: 'F STABLE' },
];

const ZONE_ACTIONS: Record<HazardZone, string> = {
  red: 'EVACUATE IMMEDIATELY',
  orange: 'SHELTER IN PLACE AND TAKE POTASSIUM IODIDE',
  yellow: 'MONITORING AND FOOD RESTRICTIONS',
  outside: 'NO ZONE RESTRICTION',
};

const ZONE_LABELS: Record<HazardZone, string> = {
  red: 'RED',
  orange: 'ORANGE',
  yellow: 'YELLOW',
  outside: 'OUTSIDE ALL ZONES',
};

const ZONE_THRESHOLD_LABELS: Record<HazardZone, string> = {
  red: `FROM ${ZONE_THRESHOLDS_MS_V_PER_HOUR.red} mSv/h`,
  orange: `FROM ${ZONE_THRESHOLDS_MS_V_PER_HOUR.orange} mSv/h`,
  yellow: `FROM ${ZONE_THRESHOLDS_MS_V_PER_HOUR.yellow} mSv/h`,
  outside: `BELOW ${ZONE_THRESHOLDS_MS_V_PER_HOUR.yellow} mSv/h`,
};

/** Dose rate formatted for a readout that mixes zone scales by decade. */
function formatDose(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  if (value >= 1) return value.toFixed(2);
  return value.toPrecision(3);
}

function formatConcentration(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  return value.toExponential(3);
}

function formatKm(metres: number): string {
  return `${(metres / 1000).toFixed(2)} km`;
}

/** Unit vector the wind blows toward, in east and north components. */
function windUnit(degreesFrom: number): { east: number; north: number } {
  const toward = ((degreesFrom + 180) * Math.PI) / 180;
  return { east: Math.sin(toward), north: Math.cos(toward) };
}

/**
 * Survey north metres to SVG y, which grows downward. The engine reports
 * north-up coordinates and the canvas raster is drawn north-up, so the
 * overlay has to use the same convention.
 */
function plotY(northMetres: number): number {
  return GRID.extentM - northMetres;
}

function ImpactMapViewComponent({ snapshot }: ImpactMapViewProps): JSX.Element {
  const { scenario } = snapshot;
  const mapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [plotSize, setPlotSize] = useState(0);
  const [selected, setSelected] = useState<SurveyPoint | null>(null);

  const field = useMemo(
    () => buildPlumeField(scenario, GRID),
    [
      scenario.releaseRateBq,
      scenario.releaseHeightM,
      scenario.windSpeedMs,
      scenario.windDirectionDeg,
      scenario.stabilityClass,
    ],
  );

  const inspected = useMemo(
    () => (selected ? doseAtPoint(scenario, selected.xM, selected.yM, GRID) : null),
    [
      selected,
      scenario.releaseRateBq,
      scenario.releaseHeightM,
      scenario.windSpeedMs,
      scenario.windDirectionDeg,
      scenario.stabilityClass,
    ],
  );

  // The survey area stays square so the scale bar and the north arrow stay true.
  useEffect(() => {
    const container = mapRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => {
      const size = Math.floor(Math.min(container.clientWidth, container.clientHeight));
      setPlotSize((current) => (current === size ? current : size));
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || plotSize < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(plotSize * dpr);
    canvas.height = Math.round(plotSize * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, plotSize, plotSize);

    const styles = getComputedStyle(document.documentElement);
    const colours: Record<HazardZone, string> = {
      red: styles.getPropertyValue('--status-critical').trim(),
      orange: styles.getPropertyValue('--status-caution').trim(),
      yellow: styles.getPropertyValue('--medium-steam').trim(),
      outside: '',
    };

    const image = ctx.createImageData(field.columns, field.rows);
    for (let index = 0; index < field.zones.length; index += 1) {
      const colour = colours[ZONE_ORDER[field.zones[index]]];
      if (!colour.startsWith('#')) continue;
      const offset = index * 4;
      image.data[offset] = Number.parseInt(colour.slice(1, 3), 16);
      image.data[offset + 1] = Number.parseInt(colour.slice(3, 5), 16);
      image.data[offset + 2] = Number.parseInt(colour.slice(5, 7), 16);
      image.data[offset + 3] = 210;
    }

    const scratch = document.createElement('canvas');
    scratch.width = field.columns;
    scratch.height = field.rows;
    const scratchCtx = scratch.getContext('2d');
    if (!scratchCtx) return;
    scratchCtx.putImageData(image, 0, 0);

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(scratch, 0, 0, plotSize, plotSize);
  }, [field, plotSize]);

  const handleMapClick = (event: MouseEvent<HTMLDivElement>): void => {
    const container = mapRef.current;
    if (!container || plotSize < 2) return;
    const rect = container.getBoundingClientRect();
    const plotLeft = rect.left + (rect.width - plotSize) / 2;
    const plotTop = rect.top + (rect.height - plotSize) / 2;
    const xM = ((event.clientX - plotLeft) / plotSize) * GRID.extentM;
    const yM = GRID.extentM - ((event.clientY - plotTop) / plotSize) * GRID.extentM;
    if (xM < 0 || xM > GRID.extentM || yM < 0 || yM > GRID.extentM) return;
    setSelected({ xM, yM });
    appStore.markImpactPointInspected();
  };

  const unit = windUnit(scenario.windDirectionDeg);
  const perp = { east: unit.north, north: -unit.east };
  const traceDurationS = Math.min(8, Math.max(0.4, 2.5 / Math.max(scenario.windSpeedMs, 0.5)));
  const releaseExponent = Math.log10(scenario.releaseRateBq);
  const decarb = computeDecarbonization(snapshot.deliveredEnergyJ);

  return (
    <section className="impact-view">
      <div className="impact-view__map" ref={mapRef} onClick={handleMapClick}>
        <div className="impact-map__plot" style={{ width: plotSize, height: plotSize }}>
          <canvas className="impact-map__canvas" ref={canvasRef} />
          <svg
            className="impact-map__overlay"
            viewBox={`0 0 ${GRID.extentM} ${GRID.extentM}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {/* Survey grid: the map is a measured grid, so the lines carry the
                distance information the scale bar cannot. */}
            {Array.from({ length: GRID.extentM / 2000 + 1 }, (_, index) => index * 2000).map(
              (metres) => (
                <g key={metres} stroke="var(--border-hairline)" strokeWidth={22} opacity="0.5">
                  <line x1={metres} y1={0} x2={metres} y2={GRID.extentM} />
                  <line x1={0} y1={plotY(metres)} x2={GRID.extentM} y2={plotY(metres)} />
                </g>
              ),
            )}

            {/* Distance rings around the release point. */}
            {[2000, 4000, 6000, 8000, 10000, 12000].map((radius) => (
              <g key={radius}>
                <circle
                  cx={GRID.sourceX}
                  cy={plotY(GRID.sourceY)}
                  r={radius}
                  fill="none"
                  stroke="var(--border-hairline)"
                  strokeWidth={22}
                  opacity="0.8"
                />
                <text
                  className="impact-map__ring-label"
                  x={GRID.sourceX + radius}
                  y={plotY(GRID.sourceY - 120)}
                  textAnchor="middle"
                >
                  {radius / 1000} km
                </text>
              </g>
            ))}

            {/* Wind traces, drawn from upwind to downwind so the dash
                animation travels with the wind. */}
            <g stroke="var(--text-steel)" strokeWidth={45} opacity="0.4">
              {[-6000, -4500, -3000, -1500, 0, 1500, 3000, 4500, 6000].map((offset) => {
                const startEast = GRID.sourceX + perp.east * offset - unit.east * 2000;
                const startNorth = GRID.sourceY + perp.north * offset - unit.north * 2000;
                return (
                  <line
                    key={offset}
                    className="impact-wind-trace"
                    x1={startEast}
                    y1={plotY(startNorth)}
                    x2={startEast + unit.east * 18000}
                    y2={plotY(startNorth + unit.north * 18000)}
                    style={{ animationDuration: `${traceDurationS.toFixed(2)}s` }}
                  />
                );
              })}
            </g>

            {/* Release point. */}
            <g>
              <rect
                x={GRID.sourceX - 180}
                y={plotY(GRID.sourceY) - 180}
                width={360}
                height={360}
                fill="var(--text-offwhite)"
              />
              <text
                className="impact-map__source-label"
                x={GRID.sourceX}
                y={plotY(GRID.sourceY + 420)}
                textAnchor="middle"
              >
                RELEASE
              </text>
            </g>

            {/* North arrow. */}
            <g stroke="var(--text-offwhite)" strokeWidth={40} fill="none">
              <line x1={GRID.extentM - 700} y1={1400} x2={GRID.extentM - 700} y2={400} />
              <path d={`M${GRID.extentM - 900} 700 L${GRID.extentM - 700} 300 L${GRID.extentM - 500} 700`} />
            </g>
            <text
              className="impact-map__north-label"
              x={GRID.extentM - 700}
              y={1800}
              textAnchor="middle"
            >
              N
            </text>

            {/* Scale bar: five kilometres. */}
            <g stroke="var(--text-offwhite)" strokeWidth={40}>
              <line x1={600} y1={GRID.extentM - 600} x2={5600} y2={GRID.extentM - 600} />
              <line x1={600} y1={GRID.extentM - 900} x2={600} y2={GRID.extentM - 300} />
              <line x1={5600} y1={GRID.extentM - 900} x2={5600} y2={GRID.extentM - 300} />
            </g>
            <text
              className="impact-map__scale-label"
              x={600}
              y={GRID.extentM - 1100}
            >
              5 km
            </text>

            {selected && (
              <g>
                <circle
                  cx={selected.xM}
                  cy={plotY(selected.yM)}
                  r={420}
                  fill="none"
                  stroke="var(--accent-tactical)"
                  strokeWidth={45}
                />
                <circle
                  cx={selected.xM}
                  cy={plotY(selected.yM)}
                  r={90}
                  fill="var(--accent-tactical)"
                />
              </g>
            )}
          </svg>
        </div>
      </div>

      <aside className="impact-view__panel">
        <section className="impact-panel">
          <div className="impact-readout" style={{ marginBottom: 6 }}>
            <h2 className="impact-panel__title" style={{ margin: 0 }}>
              CORE STATUS (MODE 01)
            </h2>
            <span className={`impact-zone impact-zone--${snapshot.status}`}>
              {snapshot.status.toUpperCase()}
            </span>
          </div>
          <div className="impact-readout__row">
            <span>ARCHITECTURE</span>
            <span>{snapshot.presetId}</span>
          </div>
          <div className="impact-readout__row">
            <span>POWER / FUEL TEMP</span>
            <span>
              {(snapshot.telemetry.thermalPowerW / 1e6).toFixed(0)} MW ·{' '}
              {snapshot.telemetry.fuelTempC.toFixed(0)} °C
            </span>
          </div>
          <div className="impact-drill-actions">
            <button
              type="button"
              className="button button--compact"
              onClick={() =>
                appStore.updateScenario({ releaseRateBq: 1e15, releaseHeightM: 30 })
              }
            >
              Drill: Minor Leak (1e15 Bq)
            </button>
            <button
              type="button"
              className="button button--compact button--danger"
              onClick={() =>
                appStore.updateScenario({ releaseRateBq: 5e17, releaseHeightM: 30 })
              }
            >
              Drill: Core Breach (5e17 Bq)
            </button>
          </div>
          <p className="impact-panel__note" style={{ marginTop: 6, marginBottom: 0 }}>
            Drill buttons load illustrative release presets; release rate is never guessed from
            uncalibrated core inventory.
          </p>
        </section>

        <section className="impact-panel">
          <h2 className="impact-panel__title">RELEASE SCENARIO</h2>

          <div className="range-control">
            <div className="range-control__row">
              <label htmlFor="impact-release-rate">RELEASE RATE</label>
              <span className="range-control__value">
                {scenario.releaseRateBq.toExponential(1)} Bq
              </span>
            </div>
            <input
              id="impact-release-rate"
              type="range"
              min={14}
              max={18}
              step={0.1}
              value={releaseExponent}
              onChange={(event) =>
                appStore.updateScenario({
                  releaseRateBq: 10 ** Number(event.target.value),
                })
              }
            />
          </div>

          <div className="range-control">
            <div className="range-control__row">
              <label htmlFor="impact-release-height">RELEASE HEIGHT</label>
              <span className="range-control__value">{scenario.releaseHeightM} m</span>
            </div>
            <input
              id="impact-release-height"
              type="range"
              min={0}
              max={300}
              step={10}
              value={scenario.releaseHeightM}
              onChange={(event) =>
                appStore.updateScenario({ releaseHeightM: Number(event.target.value) })
              }
            />
          </div>

          <div className="range-control">
            <div className="range-control__row">
              <label htmlFor="impact-wind-speed">WIND SPEED</label>
              <span className="range-control__value">{scenario.windSpeedMs.toFixed(1)} m/s</span>
            </div>
            <input
              id="impact-wind-speed"
              type="range"
              min={0.5}
              max={20}
              step={0.5}
              value={scenario.windSpeedMs}
              onChange={(event) =>
                appStore.updateScenario({ windSpeedMs: Number(event.target.value) })
              }
            />
          </div>

          <div className="range-control">
            <div className="range-control__row">
              <label htmlFor="impact-wind-direction">WIND FROM</label>
              <span className="range-control__value">
                {scenario.windDirectionDeg} deg
              </span>
            </div>
            <input
              id="impact-wind-direction"
              type="range"
              min={0}
              max={359}
              step={1}
              value={scenario.windDirectionDeg}
              onChange={(event) =>
                appStore.updateScenario({ windDirectionDeg: Number(event.target.value) })
              }
            />
          </div>

          <div className="range-control">
            <div className="range-control__row">
              <label htmlFor="impact-stability">STABILITY CLASS</label>
            </div>
            <select
              id="impact-stability"
              className="preset-select"
              value={scenario.stabilityClass}
              onChange={(event) =>
                appStore.updateScenario({
                  stabilityClass: event.target.value as StabilityClass,
                })
              }
            >
              {STABILITY_CLASSES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="impact-panel">
          <h2 className="impact-panel__title">PEAK GROUND DOSE</h2>
          <div className="impact-readout">
            <span className="impact-readout__value">
              {formatDose(field.peak.doseRateMsVPerHour)} mSv/h
            </span>
            <span className={`impact-zone impact-zone--${field.peak.zone}`}>
              {ZONE_LABELS[field.peak.zone]}
            </span>
          </div>
          <div className="impact-readout__row">
            <span>DISTANCE</span>
            <span>{formatKm(field.peak.downwindDistanceM)}</span>
          </div>
          <div className="impact-readout__row">
            <span>SURVEY</span>
            <span>
              {(GRID.extentM / 1000).toFixed(1)} km x {(GRID.extentM / 1000).toFixed(1)} km
            </span>
          </div>
          <div className="impact-readout__row">
            <span>PEAK OVER A</span>
            <span>{GRID.cellSizeM} m GRID</span>
          </div>
          <p className="impact-panel__action">{ZONE_ACTIONS[field.peak.zone]}</p>
        </section>

        <section className="impact-panel">
          <h2 className="impact-panel__title">POINT DOSE INSPECTOR</h2>
          {inspected ? (
            <>
              <div className="impact-readout">
                <span className="impact-readout__value">
                  {formatDose(inspected.doseRateMsVPerHour)} mSv/h
                </span>
                <span className={`impact-zone impact-zone--${inspected.zone}`}>
                  {ZONE_LABELS[inspected.zone]}
                </span>
              </div>
              <div className="impact-readout__row">
                <span>CONCENTRATION</span>
                <span>{formatConcentration(inspected.concentrationBqPerM3)} Bq/m3</span>
              </div>
              <div className="impact-readout__row">
                <span>DOWNWIND</span>
                <span>{formatKm(inspected.downwindDistanceM)}</span>
              </div>
              <div className="impact-readout__row">
                <span>CROSSWIND</span>
                <span>{formatKm(Math.abs(inspected.crosswindOffsetM))}</span>
              </div>
              <div className="impact-readout__row">
                <span>FROM RELEASE</span>
                <span>{formatKm(inspected.distanceFromSourceM)}</span>
              </div>
            </>
          ) : (
            <p className="impact-panel__empty">CLICK THE MAP TO INSPECT A POINT</p>
          )}
        </section>

        <section className="impact-panel">
          <h2 className="impact-panel__title">IAEA ZONES</h2>
          {(['red', 'orange', 'yellow', 'outside'] as HazardZone[]).map((zone) => (
            <div className="impact-legend__row" key={zone}>
              <span className={`impact-legend__swatch impact-zone--${zone}`} />
              <span className="impact-legend__name">{ZONE_LABELS[zone]}</span>
              <span className="impact-legend__threshold">
                {ZONE_THRESHOLD_LABELS[zone]}
              </span>
            </div>
          ))}
        </section>

        <section className="impact-panel">
          <h2 className="impact-panel__title">DECARBONIZATION LEDGER (IPCC / OWID)</h2>
          <div className="impact-readout">
            <span className="impact-readout__value">
              {decarb.deliveredMWh.toFixed(3)} MWh
            </span>
            <span
              className={`impact-zone ${snapshot.topology.gridConnected ? 'impact-zone--nominal' : 'impact-zone--outside'}`}
            >
              {snapshot.topology.gridConnected ? 'GRID CONNECTED' : 'GRID OFFLINE'}
            </span>
          </div>
          <div className="impact-readout__row">
            <span>CO2 AVOIDED VS COAL</span>
            <span>{decarb.co2AvoidedVsCoalTonnes.toFixed(3)} t</span>
          </div>
          <div className="impact-readout__row">
            <span>CO2 AVOIDED VS GAS</span>
            <span>{decarb.co2AvoidedVsGasTonnes.toFixed(3)} t</span>
          </div>
          <table className="impact-ledger-table" aria-label="Energy source lifecycle comparison">
            <thead>
              <tr>
                <th>SOURCE</th>
                <th>gCO2/kWh</th>
                <th>DEATHS/TWh</th>
                <th>m2/MWh</th>
              </tr>
            </thead>
            <tbody>
              {ENERGY_COMPARISON_METRICS.map((row) => (
                <tr
                  key={row.id}
                  className={row.id === 'nuclear' ? 'impact-ledger-table__nuclear' : ''}
                >
                  <td>{row.label}</td>
                  <td>{row.co2GramsPerKwh}</td>
                  <td>{row.deathsPerTwh}</td>
                  <td>{row.landM2PerMwh}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="impact-panel__note" style={{ marginTop: 8 }}>
            LIFECYCLE MEDIANS: IPCC AR5/AR6 (EMISSIONS) &amp; OUR WORLD IN DATA (MORTALITY / LAND).
          </p>
        </section>

        <section className="impact-panel">
          <h2 className="impact-panel__title">MODEL</h2>
          <p className="impact-panel__note">
            EXTERNAL GAMMA CLOUD-SHINE ONLY. INHALATION AND DEPOSITION ARE NOT MODELLED.
          </p>
          <p className="impact-panel__note">
            SCHEMATIC SURVEY GRID, NOT A GEOGRAPHIC MAP. THE RELEASE RATE IS A USER INPUT.
          </p>
        </section>
      </aside>
    </section>
  );
}

const ImpactMapView = memo(
  ImpactMapViewComponent,
  (prev, next) =>
    next.snapshot.mode !== 'impact' &&
    prev.snapshot.mode !== 'impact',
);

export default ImpactMapView;
