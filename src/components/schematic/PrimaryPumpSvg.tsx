import { type JSX } from 'react';

export interface PrimaryPumpSvgProps {
  isActive: boolean;
  flowRate: number;
}

export function PrimaryPumpSvg({
  isActive,
  flowRate,
}: PrimaryPumpSvgProps): JSX.Element {
  const strokeColor = isActive ? 'var(--kind-coolant-pump)' : 'var(--kind-inactive)';
  const durationS = Math.max(0.4, 2.0 - Math.max(0, Math.min(1, flowRate)) * 1.4);

  return (
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      {/* Suction inlet (left) */}
      <line
        x1={14}
        y1={60}
        x2={26}
        y2={60}
        stroke={strokeColor}
        strokeWidth={1.75}
        strokeLinecap="round"
      />
      {/* Tangential discharge (top-right) */}
      <path
        d="M84 36 L104 26 M88 44 L106 34"
        stroke={strokeColor}
        strokeWidth={1.75}
        strokeLinecap="round"
      />

      {/* Volute casing */}
      <circle
        cx={60}
        cy={60}
        r={34}
        fill={strokeColor}
        fillOpacity={0.12}
        stroke={strokeColor}
        strokeWidth={1.75}
      />

      {/* 4-blade curved impeller */}
      <g
        className={isActive ? 'schematic-impeller-spin' : undefined}
        style={isActive ? { animationDuration: `${durationS.toFixed(2)}s` } : undefined}
      >
        <circle cx={60} cy={60} r={5} fill={strokeColor} fillOpacity={0.25} stroke={strokeColor} strokeWidth={1.25} />
        <path
          d="M60 55 Q72 44 82 52 M65 60 Q76 72 68 82 M60 65 Q48 76 38 68 M55 60 Q44 48 52 38"
          fill="none"
          stroke={strokeColor}
          strokeWidth={1.5}
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}
