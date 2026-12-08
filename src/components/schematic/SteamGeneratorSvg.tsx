import { type JSX } from 'react';

export interface SteamGeneratorSvgProps {
  heatTransfer: number;
  waterLevel: number;
}

export function SteamGeneratorSvg({
  heatTransfer,
  waterLevel,
}: SteamGeneratorSvgProps): JSX.Element {
  const heatNorm = Math.max(0, Math.min(1, heatTransfer));
  const levelNorm = Math.max(0.1, Math.min(0.9, waterLevel));
  const levelY = 66 - levelNorm * 22;

  return (
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      {/* Top steam outlet nozzle */}
      <line
        x1={60}
        y1={10}
        x2={60}
        y2={18}
        stroke="var(--kind-heat-sink)"
        strokeWidth={1.75}
        strokeLinecap="round"
      />

      {/* Bulbous vertical heat exchanger vessel */}
      <path
        d="M34 32 C34 18 86 18 86 32 L86 48 L78 58 L78 96 C78 104 42 104 42 96 L42 58 L34 48 Z"
        fill="var(--kind-heat-sink)"
        fillOpacity={0.12}
        stroke="var(--kind-heat-sink)"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Secondary water level */}
      <line
        x1={42}
        y1={levelY}
        x2={78}
        y2={levelY}
        stroke="var(--medium-coolant)"
        strokeWidth={1.25}
        strokeDasharray="3 2"
      />

      {/* Inverted U-tube bundle */}
      <path
        d="M50 100 V68 C50 56 70 56 70 68 V100"
        fill="none"
        stroke="var(--kind-heat-sink)"
        strokeWidth={1.75}
        strokeOpacity={0.4 + heatNorm * 0.6}
        strokeLinecap="round"
      />
      <path
        d="M55 100 V72 C55 64 65 64 65 72 V100"
        fill="none"
        stroke="var(--kind-heat-sink)"
        strokeWidth={1.25}
        strokeOpacity={0.35 + heatNorm * 0.65}
        strokeLinecap="round"
      />

      {/* Micro-bubbles when boiling is active */}
      {heatNorm > 0.15 && (
        <g className="schematic-heat-wave" fill="var(--kind-heat-sink)">
          <circle cx={52} cy={40} r={1.5} />
          <circle cx={62} cy={34} r={1.8} />
          <circle cx={68} cy={42} r={1.4} />
        </g>
      )}
    </svg>
  );
}
