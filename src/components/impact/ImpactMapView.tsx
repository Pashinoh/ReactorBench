import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import {
  buildPlumeField,
  doseAtPoint,
  DEFAULT_SURVEY_GRID,
} from '../../engine/plumeField';
import {
  classifyDoseZone,
  doseRateFromConcentration,
  groundConcentration,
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
  showLeft?: boolean;
  showRight?: boolean;
}

interface SurveyPoint {
  xM: number;
  yM: number;
}

interface MapViewport {
  zoom: number;
  panXM: number;
  panYM: number;
}

const DEFAULT_MAP_VIEWPORT: MapViewport = { zoom: 1, panXM: 0, panYM: 0 };
const MIN_MAP_ZOOM = 0.5;
const MAX_MAP_ZOOM = 4;
const SCALE_CANDIDATES_KM = [0.5, 1, 2, 5, 10, 20] as const;

const GRID = DEFAULT_SURVEY_GRID;

const STABILITY_CLASSES: { id: string; label: string }[] = [
  { id: 'A', label: 'A · EXTREMELY UNSTABLE' },
  { id: 'B', label: 'B · UNSTABLE' },
  { id: 'C', label: 'C · SLIGHTLY UNSTABLE' },
  { id: 'D', label: 'D · NEUTRAL' },
  { id: 'E', label: 'E · SLIGHTLY STABLE' },
  { id: 'F', label: 'F · STABLE' },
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

const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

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

/** Wind from 270 degrees blows toward the east. */
function compassFrom(degreesFrom: number): string {
  const index = Math.round((((degreesFrom % 360) + 360) % 360) / 45) % 8;
  return COMPASS_POINTS[index];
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

interface RangeRowProps {
  id: string;
  label: string;
  value: string;
  min: number;
  max: number;
  step: number;
  current: number;
  onChange: (value: number) => void;
}

function RangeRow({
  id,
  label,
  value,
  min,
  max,
  step,
  current,
  onChange,
}: RangeRowProps): JSX.Element {
  return (
    <div className="mp-field">
      <div className="mp-field__head">
        <label className="mp-field__label" htmlFor={id}>
          {label}
        </label>
        <span className="mp-field__value">{value}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={current}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function clampMapZoom(zoom: number): number {
  return Math.max(MIN_MAP_ZOOM, Math.min(MAX_MAP_ZOOM, zoom));
}

function ImpactMapViewComponent({
  snapshot,
  showLeft = true,
  showRight = true,
}: ImpactMapViewProps): JSX.Element {
  const { scenario } = snapshot;
  const mapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<MapViewport>(DEFAULT_MAP_VIEWPORT);
  const [selected, setSelected] = useState<SurveyPoint | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startClientX: number;
    startClientY: number;
    startPanXM: number;
    startPanYM: number;
  }>({
    active: false,
    moved: false,
    startClientX: 0,
    startClientY: 0,
    startPanXM: 0,
    startPanYM: 0,
  });
  const suppressNextClickRef = useRef(false);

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

  useEffect(() => {
    const container = mapRef.current;
    if (!container) return;
    const updateSize = (): void => {
      const width = Math.floor(container.clientWidth);
      const height = Math.floor(container.clientHeight);
      if (width <= 0 || height <= 0) return;
      setStageSize((current) =>
        current.width === width && current.height === height ? current : { width, height },
      );
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const basePxPerM =
    stageSize.width > 0 && stageSize.height > 0
      ? (Math.min(stageSize.width, stageSize.height) / GRID.extentM) * 0.94
      : 0.025;
  const pxPerM = basePxPerM * viewport.zoom;
  const centerWX = GRID.sourceX + viewport.panXM;
  const centerWY = GRID.sourceY + viewport.panYM;
  const viewWidthM = stageSize.width > 0 ? stageSize.width / pxPerM : GRID.extentM;
  const viewHeightM = stageSize.height > 0 ? stageSize.height / pxPerM : GRID.extentM;
  const minWX = centerWX - viewWidthM / 2;
  const maxWX = centerWX + viewWidthM / 2;
  const minWY = centerWY - viewHeightM / 2;
  const maxWY = centerWY + viewHeightM / 2;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || stageSize.width < 2 || stageSize.height < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(stageSize.width * dpr);
    canvas.height = Math.round(stageSize.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, stageSize.width, stageSize.height);

    const styles = getComputedStyle(document.documentElement);
    const colours: Record<HazardZone, string> = {
      red: styles.getPropertyValue('--status-critical').trim(),
      orange: styles.getPropertyValue('--status-caution').trim(),
      yellow: styles.getPropertyValue('--medium-steam').trim(),
      outside: '',
    };

    const rgbForZone = (zone: HazardZone): [number, number, number] | null => {
      const colour = colours[zone];
      if (!colour.startsWith('#')) return null;
      return [
        Number.parseInt(colour.slice(1, 3), 16),
        Number.parseInt(colour.slice(3, 5), 16),
        Number.parseInt(colour.slice(5, 7), 16),
      ];
    };

    const maxCellsOnLongestEdge = 220;
    const cellStepM = Math.max(
      100,
      Math.ceil(Math.max(viewWidthM, viewHeightM) / maxCellsOnLongestEdge / 25) * 25,
    );
    const columns = Math.max(1, Math.ceil(viewWidthM / cellStepM));
    const rows = Math.max(1, Math.ceil(viewHeightM / cellStepM));

    const towardRad = ((scenario.windDirectionDeg + 180) * Math.PI) / 180;
    const unitTowardX = Math.sin(towardRad);
    const unitTowardY = Math.cos(towardRad);
    const unitPerpX = unitTowardY;
    const unitPerpY = -unitTowardX;

    const image = ctx.createImageData(columns, rows);
    for (let r = 0; r < rows; r += 1) {
      const worldY = maxWY - ((r + 0.5) / rows) * viewHeightM;
      const dy = worldY - GRID.sourceY;
      for (let c = 0; c < columns; c += 1) {
        const worldX = minWX + ((c + 0.5) / columns) * viewWidthM;
        const dx = worldX - GRID.sourceX;
        const downwindDist = dx * unitTowardX + dy * unitTowardY;
        if (downwindDist <= 0) continue;

        const crosswindDist = dx * unitPerpX + dy * unitPerpY;
        const concentration = groundConcentration({
          releaseRateBq: scenario.releaseRateBq,
          windSpeedMs: scenario.windSpeedMs,
          releaseHeightM: scenario.releaseHeightM,
          downwindDistanceM: downwindDist,
          crosswindOffsetM: crosswindDist,
          stabilityClass: scenario.stabilityClass,
        });
        const doseRate = doseRateFromConcentration(concentration);
        const rgb = rgbForZone(classifyDoseZone(doseRate));
        if (!rgb) continue;

        const offset = (r * columns + c) * 4;
        image.data[offset] = rgb[0];
        image.data[offset + 1] = rgb[1];
        image.data[offset + 2] = rgb[2];
        image.data[offset + 3] = 190;
      }
    }

    const scratch = document.createElement('canvas');
    scratch.width = columns;
    scratch.height = rows;
    const scratchCtx = scratch.getContext('2d');
    if (!scratchCtx) return;
    scratchCtx.putImageData(image, 0, 0);

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(scratch, 0, 0, stageSize.width, stageSize.height);
  }, [
    scenario.releaseRateBq,
    scenario.releaseHeightM,
    scenario.windSpeedMs,
    scenario.windDirectionDeg,
    scenario.stabilityClass,
    stageSize.width,
    stageSize.height,
    minWX,
    maxWY,
    viewWidthM,
    viewHeightM,
  ]);

  const handleWheel = useCallback(
    (clientX: number, clientY: number, deltaY: number): void => {
      const container = mapRef.current;
      if (!container || stageSize.width <= 0 || stageSize.height <= 0) return;
      const rect = container.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const worldX = centerWX + (sx - stageSize.width / 2) / pxPerM;
      const worldY = centerWY - (sy - stageSize.height / 2) / pxPerM;

      const factor = deltaY > 0 ? 0.88 : 1 / 0.88;
      setViewport((current) => {
        const nextZoom = clampMapZoom(current.zoom * factor);
        const nextPxPerM = basePxPerM * nextZoom;
        const nextCenterWX = worldX - (sx - stageSize.width / 2) / nextPxPerM;
        const nextCenterWY = worldY + (sy - stageSize.height / 2) / nextPxPerM;
        return {
          zoom: nextZoom,
          panXM: nextCenterWX - GRID.sourceX,
          panYM: nextCenterWY - GRID.sourceY,
        };
      });
    },
    [basePxPerM, centerWX, centerWY, pxPerM, stageSize.height, stageSize.width],
  );

  useEffect(() => {
    const container = mapRef.current;
    if (!container) return;
    const onWheel = (event: globalThis.WheelEvent): void => {
      event.preventDefault();
      handleWheel(event.clientX, event.clientY, event.deltaY);
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [handleWheel]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    dragStateRef.current = {
      active: true,
      moved: false,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPanXM: viewport.panXM,
      startPanYM: viewport.panYM,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    const dxPx = event.clientX - drag.startClientX;
    const dyPx = event.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dxPx, dyPx) > 5) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    setViewport((current) => ({
      ...current,
      panXM: drag.startPanXM - dxPx / pxPerM,
      panYM: drag.startPanYM + dyPx / pxPerM,
    }));
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    if (drag.moved) {
      suppressNextClickRef.current = true;
    }
    drag.active = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore if not captured
    }
  };

  const handleMapClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    const container = mapRef.current;
    if (!container || stageSize.width < 2 || stageSize.height < 2) return;
    const rect = container.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    const xM = centerWX + (sx - stageSize.width / 2) / pxPerM;
    const yM = centerWY - (sy - stageSize.height / 2) / pxPerM;
    setSelected({ xM, yM });
    appStore.markImpactPointInspected();
  };

  const handleFitView = (): void => {
    setViewport(DEFAULT_MAP_VIEWPORT);
  };

  const handleResetView = (): void => {
    setViewport(DEFAULT_MAP_VIEWPORT);
  };

  const unit = windUnit(scenario.windDirectionDeg);
  const perp = { east: unit.north, north: -unit.east };
  const traceDurationS = Math.min(8, Math.max(0.4, 2.5 / Math.max(scenario.windSpeedMs, 0.5)));
  const releaseExponent = Math.log10(scenario.releaseRateBq);
  const decarb = computeDecarbonization(snapshot.deliveredEnergyJ);
  const peakZone = field.peak.zone;

  const scaleKm =
    SCALE_CANDIDATES_KM.find((km) => km * 1000 * pxPerM >= 72) ??
    SCALE_CANDIDATES_KM[SCALE_CANDIDATES_KM.length - 1];
  const scaleBarPx = Math.round(scaleKm * 1000 * pxPerM);

  const gridStepM = 2000;
  const gridStartX = Math.floor(minWX / gridStepM) * gridStepM;
  const gridEndX = Math.ceil(maxWX / gridStepM) * gridStepM;
  const gridStartY = Math.floor(minWY / gridStepM) * gridStepM;
  const gridEndY = Math.ceil(maxWY / gridStepM) * gridStepM;
  const verticalGridLines: number[] = [];
  for (let x = gridStartX; x <= gridEndX; x += gridStepM) verticalGridLines.push(x);
  const horizontalGridLines: number[] = [];
  for (let y = gridStartY; y <= gridEndY; y += gridStepM) horizontalGridLines.push(y);

  const maxCornerDistM = Math.max(
    Math.hypot(minWX - GRID.sourceX, minWY - GRID.sourceY),
    Math.hypot(maxWX - GRID.sourceX, maxWY - GRID.sourceY),
    Math.hypot(minWX - GRID.sourceX, maxWY - GRID.sourceY),
    Math.hypot(maxWX - GRID.sourceX, minWY - GRID.sourceY),
  );
  const maxRingM = Math.min(48000, Math.max(12000, Math.ceil(maxCornerDistM / 2000) * 2000));
  const ringRadii: number[] = [];
  for (let r = 2000; r <= maxRingM; r += 2000) ringRadii.push(r);

  const screenPxInMetres = 1 / pxPerM;
  const traceSpanM = Math.max(viewWidthM, viewHeightM) + 8000;
  const traceHalfCount = Math.ceil(traceSpanM / 2 / 1800);
  const traceAnchorX = Math.round(centerWX / 2000) * 2000;
  const traceAnchorY = Math.round(centerWY / 2000) * 2000;
  const traceOffsets: number[] = [];
  for (let i = -traceHalfCount; i <= traceHalfCount; i += 1) {
    traceOffsets.push(i * 1800);
  }

  const viewClassName = [
    'impact-view',
    !showLeft && !showRight
      ? 'impact-view--full-map'
      : !showLeft
        ? 'impact-view--no-left'
        : !showRight
          ? 'impact-view--no-right'
          : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section className={viewClassName}>
      {showLeft && <aside className="impact-view__rail impact-view__rail--left">
        <header className="mp-group">
          <div className="mp-group__title-row">
            <h2 className="emp-title">CORE STATUS</h2>
            <span className={`mp-badge mp-badge--${snapshot.status}`}>
              {snapshot.status.toUpperCase()}
            </span>
          </div>
          <dl className="mp-kv mp-kv--tight">
            <div>
              <dt>ARCHITECTURE</dt>
              <dd>{snapshot.presetId.replace('_', ' ')}</dd>
            </div>
            <div>
              <dt>THERMAL POWER</dt>
              <dd>{(snapshot.telemetry.thermalPowerW / 1e6).toFixed(0)} MW</dd>
            </div>
            <div>
              <dt>FUEL TEMP</dt>
              <dd>{snapshot.telemetry.fuelTempC.toFixed(0)} °C</dd>
            </div>
          </dl>
          <p className="mp-note">Mode 01 core state carried into the release analysis.</p>
        </header>

        <section className="mp-group">
          <h3 className="emp-title">RELEASE SCENARIO</h3>
          <div className="mp-drill">
            <button
              type="button"
              className="button button--compact"
              onClick={() => appStore.updateScenario({ releaseRateBq: 1e15, releaseHeightM: 30 })}
            >
              MINOR LEAK
            </button>
            <button
              type="button"
              className="button button--compact button--danger"
              onClick={() => appStore.updateScenario({ releaseRateBq: 5e17, releaseHeightM: 30 })}
            >
              CORE BREACH
            </button>
          </div>

          <RangeRow
            id="impact-release-rate"
            label="RELEASE RATE"
            value={`${scenario.releaseRateBq.toExponential(1)} Bq`}
            min={14}
            max={18}
            step={0.1}
            current={releaseExponent}
            onChange={(value) => appStore.updateScenario({ releaseRateBq: 10 ** value })}
          />
          <RangeRow
            id="impact-release-height"
            label="RELEASE HEIGHT"
            value={`${scenario.releaseHeightM} m`}
            min={0}
            max={300}
            step={10}
            current={scenario.releaseHeightM}
            onChange={(value) => appStore.updateScenario({ releaseHeightM: value })}
          />
          <RangeRow
            id="impact-wind-speed"
            label="WIND SPEED"
            value={`${scenario.windSpeedMs.toFixed(1)} m/s`}
            min={0.5}
            max={20}
            step={0.5}
            current={scenario.windSpeedMs}
            onChange={(value) => appStore.updateScenario({ windSpeedMs: value })}
          />
          <RangeRow
            id="impact-wind-direction"
            label="WIND FROM"
            value={`${scenario.windDirectionDeg}° ${compassFrom(scenario.windDirectionDeg)}`}
            min={0}
            max={359}
            step={1}
            current={scenario.windDirectionDeg}
            onChange={(value) => appStore.updateScenario({ windDirectionDeg: value })}
          />

          <div className="mp-field">
            <div className="mp-field__head">
              <label className="mp-field__label" htmlFor="impact-stability">
                STABILITY CLASS
              </label>
              <span className="mp-field__value">PASQUILL-GIFFORD</span>
            </div>
            <select
              id="impact-stability"
              className="preset-select mp-select"
              value={scenario.stabilityClass}
              onChange={(event) =>
                appStore.updateScenario({ stabilityClass: event.target.value as StabilityClass })
              }
            >
              {STABILITY_CLASSES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <p className="mp-note">
            Release rate is a user input; it is never guessed from uncalibrated core inventory.
          </p>
        </section>

        <footer className="mp-group mp-group--last">
          <h3 className="emp-title">MODEL SCOPE</h3>
          <ul className="mp-limits">
            <li>External gamma cloud-shine only; inhalation and deposition excluded.</li>
            <li>Schematic survey grid, not a geographic map.</li>
            <li>Peak is the maximum over the 200 m cells.</li>
          </ul>
        </footer>
      </aside>}

      <div
        className="impact-view__map"
        ref={mapRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={handleMapClick}
      >
        <canvas className="impact-map__canvas" ref={canvasRef} />
        <svg
          className="impact-map__overlay"
          viewBox={`${minWX} ${GRID.extentM - maxWY} ${viewWidthM} ${viewHeightM}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {/* Full-bleed metric survey grid */}
          {verticalGridLines.map((metres) => (
            <line
              key={`vx-${metres}`}
              x1={metres}
              y1={plotY(maxWY)}
              x2={metres}
              y2={plotY(minWY)}
              stroke="var(--border-hairline)"
              strokeWidth={screenPxInMetres}
              opacity="0.55"
            />
          ))}
          {horizontalGridLines.map((metres) => (
            <line
              key={`hz-${metres}`}
              x1={minWX}
              y1={plotY(metres)}
              x2={maxWX}
              y2={plotY(metres)}
              stroke="var(--border-hairline)"
              strokeWidth={screenPxInMetres}
              opacity="0.55"
            />
          ))}

          {/* Concentric distance rings around the release point */}
          {ringRadii.map((radius) => (
            <g key={radius}>
              <circle
                cx={GRID.sourceX}
                cy={plotY(GRID.sourceY)}
                r={radius}
                fill="none"
                stroke="var(--border-hairline)"
                strokeWidth={screenPxInMetres}
                opacity="0.85"
              />
              {GRID.sourceX + radius > minWX + 20 * screenPxInMetres &&
                GRID.sourceX + radius < maxWX - 28 * screenPxInMetres && (
                  <text
                    className="impact-map__ring-label"
                    x={GRID.sourceX + radius}
                    y={plotY(GRID.sourceY - 6 * screenPxInMetres)}
                    textAnchor="middle"
                    fontSize={10 * screenPxInMetres}
                  >
                    {radius / 1000} km
                  </text>
                )}
            </g>
          ))}

          {/* Wind traces spanning the full viewport */}
          <g stroke="var(--text-steel)" strokeWidth={1.6 * screenPxInMetres} opacity="0.38">
            {traceOffsets.map((offset) => {
              const startEast = traceAnchorX + perp.east * offset - unit.east * (traceSpanM / 2);
              const startNorth = traceAnchorY + perp.north * offset - unit.north * (traceSpanM / 2);
              return (
                <line
                  key={offset}
                  className="impact-wind-trace"
                  x1={startEast}
                  y1={plotY(startNorth)}
                  x2={startEast + unit.east * traceSpanM}
                  y2={plotY(startNorth + unit.north * traceSpanM)}
                  style={{ animationDuration: `${traceDurationS.toFixed(2)}s` }}
                />
              );
            })}
          </g>

          {/* Release point */}
          <g>
            <rect
              x={GRID.sourceX - 4 * screenPxInMetres}
              y={plotY(GRID.sourceY) - 4 * screenPxInMetres}
              width={8 * screenPxInMetres}
              height={8 * screenPxInMetres}
              fill="var(--text-offwhite)"
            />
            <text
              className="impact-map__source-label"
              x={GRID.sourceX}
              y={plotY(GRID.sourceY + 11 * screenPxInMetres)}
              textAnchor="middle"
              fontSize={10 * screenPxInMetres}
            >
              RELEASE
            </text>
          </g>

          {selected && (
            <g>
              <circle
                cx={selected.xM}
                cy={plotY(selected.yM)}
                r={9 * screenPxInMetres}
                fill="none"
                stroke="var(--accent-tactical)"
                strokeWidth={1.6 * screenPxInMetres}
              />
              <circle
                cx={selected.xM}
                cy={plotY(selected.yM)}
                r={2.5 * screenPxInMetres}
                fill="var(--accent-tactical)"
              />
            </g>
          )}
        </svg>

        <div className="impact-map__badge">
          <span className={`mp-chip mp-chip--${peakZone}`}>
            <span className="mp-chip__dot" aria-hidden="true" />
            {ZONE_LABELS[peakZone]} ZONE
          </span>
          <span className="impact-map__badge-value">
            {formatDose(field.peak.doseRateMsVPerHour)} mSv/h PEAK
          </span>
        </div>

        <div className="impact-map__compass" aria-hidden="true">
          <svg width="14" height="18" viewBox="0 0 14 18" fill="none">
            <path d="M7 16V2M2.5 6.5L7 1.5L11.5 6.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>N</span>
        </div>

        <div className="impact-map__scale" aria-hidden="true">
          <span className="impact-map__scale-label">{scaleKm} km</span>
          <div className="impact-map__scale-bar" style={{ width: `${scaleBarPx}px` }} />
        </div>

        <div
          className="viewport-hud"
          aria-label="Impact map navigation"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <span className="viewport-hud__zoom">{Math.round(viewport.zoom * 100)}%</span>
          <button type="button" className="button button--compact" onClick={handleFitView}>
            FIT ALL
          </button>
          <button type="button" className="button button--compact" onClick={handleResetView}>
            RESET
          </button>
        </div>
      </div>

      {showRight && <aside className="impact-view__rail impact-view__rail--right">
        <section className={`emp-hero emp-hero--${peakZone}`} aria-label="Peak ground dose">
          <div className="emp-hero__head">
            <span className="emp-hero__label">PEAK GROUND DOSE</span>
            <span className={`mp-badge mp-badge--${peakZone}`}>{ZONE_LABELS[peakZone]}</span>
          </div>
          <div className="emp-hero__value">
            {formatDose(field.peak.doseRateMsVPerHour)}
            <span className="emp-hero__unit">mSv/h</span>
          </div>
          <div className="emp-hero__foot">
            <span>{formatKm(field.peak.downwindDistanceM)} downwind</span>
            <span>{GRID.cellSizeM} m peak cell</span>
          </div>
          <p className="emp-hero__action">{ZONE_ACTIONS[peakZone]}</p>
        </section>

        <section className="mp-group">
          <h3 className="emp-title">IAEA ZONES</h3>
          <div className="mp-zones">
            {(['red', 'orange', 'yellow', 'outside'] as HazardZone[]).map((zone) => (
              <div
                key={zone}
                className={`mp-zone-row ${zone === peakZone ? 'mp-zone-row--active' : ''}`}
              >
                <span className={`mp-zone-dot mp-zone-dot--${zone}`} aria-hidden="true" />
                <span className="mp-zone-row__name">{ZONE_LABELS[zone]}</span>
                <span className="mp-zone-row__threshold">{ZONE_THRESHOLD_LABELS[zone]}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="mp-group">
          <h3 className="emp-title">POINT DOSE INSPECTOR</h3>
          {inspected ? (
            <div className="mp-inspect">
              <div className="mp-inspect__head">
                <span className="mp-inspect__value">
                  {formatDose(inspected.doseRateMsVPerHour)} mSv/h
                </span>
                <span className={`mp-badge mp-badge--${inspected.zone}`}>
                  {ZONE_LABELS[inspected.zone]}
                </span>
              </div>
              <dl className="mp-kv">
                <div>
                  <dt>CONCENTRATION</dt>
                  <dd>{formatConcentration(inspected.concentrationBqPerM3)} Bq/m³</dd>
                </div>
                <div>
                  <dt>DOWNWIND</dt>
                  <dd>{formatKm(inspected.downwindDistanceM)}</dd>
                </div>
                <div>
                  <dt>CROSSWIND</dt>
                  <dd>{formatKm(Math.abs(inspected.crosswindOffsetM))}</dd>
                </div>
                <div>
                  <dt>FROM RELEASE</dt>
                  <dd>{formatKm(inspected.distanceFromSourceM)}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <p className="mp-empty">Click anywhere on the survey grid to sample a point dose.</p>
          )}
        </section>

        <section className="mp-group">
          <div className="mp-group__title-row">
            <h3 className="emp-title">DECARBONIZATION</h3>
            <span
              className={`mp-badge ${
                snapshot.topology.gridConnected ? 'mp-badge--nominal' : 'mp-badge--outside'
              }`}
            >
              {snapshot.topology.gridConnected ? 'GRID CONNECTED' : 'GRID OFFLINE'}
            </span>
          </div>
          <div className="emp-hero emp-hero--compact">
            <div className="emp-hero__value">
              {decarb.deliveredMWh.toFixed(3)}
              <span className="emp-hero__unit">MWh</span>
            </div>
            <div className="emp-hero__foot">
              <span>{decarb.co2AvoidedVsCoalTonnes.toFixed(3)} t CO₂ vs coal</span>
              <span>{decarb.co2AvoidedVsGasTonnes.toFixed(3)} t vs gas</span>
            </div>
          </div>
          <table className="mp-ledger" aria-label="Energy source lifecycle comparison">
            <thead>
              <tr>
                <th>SOURCE</th>
                <th>gCO₂/kWh</th>
                <th>DEATHS/TWh</th>
                <th>m²/MWh</th>
              </tr>
            </thead>
            <tbody>
              {ENERGY_COMPARISON_METRICS.map((row) => (
                <tr key={row.id} className={row.id === 'nuclear' ? 'mp-ledger--nuclear' : ''}>
                  <td>{row.label}</td>
                  <td>{row.co2GramsPerKwh}</td>
                  <td>{row.deathsPerTwh}</td>
                  <td>{row.landM2PerMwh}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mp-note">
            LIFECYCLE MEDIANS: IPCC AR5/AR6 (EMISSIONS), OUR WORLD IN DATA (MORTALITY / LAND).
          </p>
        </section>
      </aside>}
    </section>
  );
}

const ImpactMapView = memo(
  ImpactMapViewComponent,
  (prev, next) =>
    next.snapshot.mode !== 'impact' &&
    prev.snapshot.mode !== 'impact' &&
    prev.showLeft === next.showLeft &&
    prev.showRight === next.showRight,
);

export default ImpactMapView;
