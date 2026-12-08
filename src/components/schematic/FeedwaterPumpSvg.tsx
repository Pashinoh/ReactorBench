import { type JSX } from 'react';

export interface FeedwaterPumpSvgProps {
  isActive: boolean;
  flowRate: number;
}

export function FeedwaterPumpSvg({
  isActive,
  flowRate,
}: FeedwaterPumpSvgProps): JSX.Element {
  const strokeColor = isActive ? 'var(--kind-feedwater-pump)' : 'var(--kind-inactive)';
  const durationS = Math.max(0.4, 2.0 - Math.max(0, Math.min(1, flowRate)) * 1.4);

  return (
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      {/* Horizontal inline suction/discharge pipes */}
      <line x1={14} y1={60} x2={32} y2={60} stroke={strokeColor} strokeWidth={1.75} strokeLinecap="round" />
      <line x1={88} y1={60} x2={106} y2={60} stroke={strokeColor} strokeWidth={1.75} strokeLinecap="round" />

      {/* Compact centrifugal pump casing */}
      <circle
        cx={60}
        cy={60}
        r={28}
        fill={strokeColor}
        fillOpacity={0.12}
        stroke={strokeColor}
        strokeWidth={1.75}
      />

      {/* 4-blade impeller */}
      <g
        className={isActive ? 'schematic-impeller-spin' : undefined}
        style={isActive ? { animationDuration: `${durationS.toFixed(2)}s` } : undefined}
      >
        <circle cx={60} cy={60} r={4} fill={strokeColor} fillOpacity={0.25} stroke={strokeColor} strokeWidth={1.25} />
        <path
          d="M60 56 V38 M64 60 H82 M60 64 V82 M56 60 H38"
          stroke={strokeColor}
          strokeWidth={1.5}
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}
