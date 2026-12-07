import { type JSX, useCallback, useEffect, useRef, useState } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';

interface TelemetryBarProps {
  snapshot: AppSnapshot;
}

type TelemetryChannel = 'fuelTempC' | 'thermalPowerW' | 'coolantTempC' | 'reactivity';

const CHANNELS: {
  id: TelemetryChannel;
  label: string;
  unit: string;
  cssVar: string;
  fallbackColour: string;
}[] = [
  { id: 'fuelTempC', label: 'FUEL TEMP', unit: '°C', cssVar: '--status-critical', fallbackColour: '#EF4444' },
  { id: 'thermalPowerW', label: 'THERMAL POWER', unit: 'MW', cssVar: '--medium-steam', fallbackColour: '#FBBF24' },
  { id: 'coolantTempC', label: 'COOLANT TEMP', unit: '°C', cssVar: '--medium-coolant', fallbackColour: '#38BDF8' },
  { id: 'reactivity', label: 'REACTIVITY', unit: 'ρ', cssVar: '--accent-tactical', fallbackColour: '#F16D34' },
];

export default function TelemetryBar({ snapshot }: TelemetryBarProps): JSX.Element {
  const { telemetry, placed } = snapshot;
  const hasCore = placed.some((b) => b.kind === 'reactor-core');
  const [collapsed, setCollapsed] = useState(false);

  const scopeRef = useRef<HTMLCanvasElement>(null);
  const scopeSizeRef = useRef<{ width: number; height: number } | null>(null);
  const channelColoursRef = useRef<string[] | null>(null);
  const scopeTickRef = useRef(0);

  const drawScope = useCallback((): void => {
    if (appStore.getSnapshot().mode !== 'workbench') return;
    const canvas = scopeRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;

    const scaledWidth = width * dpr;
    const scaledHeight = height * dpr;

    // Only reassign the backing store when the computed pixel size changes;
    // reallocating every frame forces a costly texture re-upload at 60 Hz.
    if (
      scopeSizeRef.current?.width !== scaledWidth ||
      scopeSizeRef.current?.height !== scaledHeight
    ) {
      canvas.width = scaledWidth;
      canvas.height = scaledHeight;
      scopeSizeRef.current = { width: scaledWidth, height: scaledHeight };
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const buffer = appStore.getBuffer();
    const count = buffer.length;
    if (count === 0) return;

    if (!channelColoursRef.current) {
      const styles = getComputedStyle(document.documentElement);
      channelColoursRef.current = CHANNELS.map(
        (channel) => styles.getPropertyValue(channel.cssVar).trim() || channel.fallbackColour
      );
    }
    const resolvedColours = channelColoursRef.current;

    const padding = 8;
    const plotWidth = width - padding * 2;
    const plotHeight = height - padding * 2;

    CHANNELS.forEach((channel, index) => {
      const series = buffer.series(channel.id);
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < series.length; i += 1) {
        const value = series[i];
        if (value < min) min = value;
        if (value > max) max = value;
      }
      const span = Math.max(1e-6, max - min);

      ctx.strokeStyle = resolvedColours[index];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < series.length; i += 1) {
        const x = padding + (i / Math.max(1, series.length - 1)) * plotWidth;
        const y = padding + plotHeight - ((series[i] - min) / span) * plotHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
  }, []);

  useEffect(() => {
    if (collapsed) return;
    drawScope();
    const unsubscribe = appStore.subscribeFrame(() => {
      scopeTickRef.current += 1;
      if (scopeTickRef.current % 2 === 0) {
        drawScope();
      }
    });
    return () => unsubscribe();
  }, [drawScope, collapsed]);

  return (
    <section
      className={`telemetry-bar ${collapsed ? 'telemetry-bar--collapsed' : ''}`}
      aria-label="Telemetry and Oscilloscope"
    >
      <div className="telemetry-bar__header">
        <span className="telemetry-bar__title">TELEMETRY</span>
        <button
          type="button"
          className="button button--compact"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
        >
          {collapsed ? 'Expand' : 'Collapse'}
        </button>
      </div>

      {!collapsed && (
        <div className="telemetry-bar__body">
          <div className="telemetry-bar__cards">
            {CHANNELS.map((channel) => {
              const value = telemetry[channel.id];
              const normalised = value === 0 ? 0 : value;
              const displayValue = !hasCore
                ? '—'
                : channel.id === 'thermalPowerW'
                  ? (normalised / 1e6).toFixed(1)
                  : channel.id === 'reactivity'
                  ? normalised.toFixed(4)
                  : normalised.toFixed(1);
              const displayUnit = channel.id === 'thermalPowerW' ? 'MW' : channel.unit;
              return (
                <div key={channel.id} className="telemetry-cell telemetry-cell--compact">
                  <div className="telemetry-cell__name" style={{ color: `var(${channel.cssVar})` }}>
                    {channel.label}
                  </div>
                  <div className="telemetry-cell__value">
                    {displayValue} <span className="telemetry-cell__unit">{displayUnit}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="telemetry-bar__scope" aria-label="Oscilloscope — four telemetry channels">
            <canvas ref={scopeRef} className="scope-canvas" />
          </div>
        </div>
      )}
    </section>
  );
}
