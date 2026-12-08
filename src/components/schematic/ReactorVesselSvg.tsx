import { type JSX } from 'react';

export interface ReactorVesselSvgProps {
  temperature: number;
  rodInsertion: number;
}

export function ReactorVesselSvg({
  temperature,
  rodInsertion,
}: ReactorVesselSvgProps): JSX.Element {
  const clampedTemp = Math.max(0, Math.min(1, (temperature - 280) / 900));
  const isHighHeat = clampedTemp > 0.7;
  // Hot vessel reads as critical; otherwise the reactor-kind accent.
  const thermalColor = isHighHeat ? 'var(--status-critical)' : 'var(--kind-reactor-core)';
  const fillOpacity = 0.25 + clampedTemp * 0.65;
  const rodOffsetY = Math.max(0, Math.min(1, rodInsertion)) * 28;

  return (
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      {/* CRDM housings (control) */}
      {[44, 60, 76].map((cx) => (
        <rect
          key={cx}
          x={cx - 3}
          y={10}
          width={6}
          height={10}
          rx={1.5}
          fill="var(--kind-control-rods)"
          fillOpacity={0.12}
          stroke="var(--kind-control-rods)"
          strokeWidth={1.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}

      {/* Side nozzles (hot/cold legs) */}
      <path
        d="M14 42 H30 M14 78 H30 M90 42 H106 M90 78 H106"
        stroke={thermalColor}
        strokeWidth={1.75}
        strokeLinecap="round"
      />

      {/* Pressure vessel */}
      <rect
        x={30}
        y={18}
        width={60}
        height={84}
        rx={28}
        fill={thermalColor}
        fillOpacity={0.12}
        stroke={thermalColor}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Dashed internal core shroud */}
      <rect
        x={37}
        y={34}
        width={46}
        height={54}
        rx={4}
        fill="none"
        stroke={thermalColor}
        strokeWidth={1.25}
        strokeDasharray="4 3"
      />

      {/* 3 fuel assemblies */}
      <g>
        {[44, 60, 76].map((cx) => (
          <rect
            key={cx}
            x={cx - 4}
            y={50}
            width={8}
            height={34}
            rx={2}
            fill={thermalColor}
            fillOpacity={fillOpacity}
            stroke={thermalColor}
            strokeWidth={1.25}
          />
        ))}
      </g>

      {/* 3 integrated control rods */}
      <g style={{ transform: `translateY(${rodOffsetY}px)`, transition: 'transform 120ms linear' }}>
        {[44, 60, 76].map((cx) => (
          <line
            key={cx}
            x1={cx}
            y1={20}
            x2={cx}
            y2={48}
            stroke="var(--kind-control-rods)"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
        ))}
      </g>
    </svg>
  );
}
