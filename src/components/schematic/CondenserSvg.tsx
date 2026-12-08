import { type JSX } from 'react';

export interface CondenserSvgProps {
  heatLoad: number;
  coolingActive: boolean;
}

export function CondenserSvg({
  heatLoad,
  coolingActive,
}: CondenserSvgProps): JSX.Element {
  const highLoad = heatLoad > 0.7;
  const coilColor = !coolingActive
    ? 'var(--kind-inactive)'
    : highLoad
    ? 'var(--status-caution)'
    : 'var(--kind-condenser)';

  return (
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      {/* Vertical radiator cooling fins */}
      <g stroke="var(--kind-condenser)" strokeWidth={1.25} strokeOpacity={0.45} strokeLinecap="round">
        {[28, 40, 52, 64, 76, 88].map((x) => (
          <line key={x} x1={x} y1={34} x2={x} y2={98} />
        ))}
      </g>

      {/* Serpentine heat exchanger coil */}
      <path
        d="M16 44 H96 C102 44 102 58 96 58 H24 C18 58 18 72 24 72 H96 C102 72 102 86 96 86 H16"
        fill="none"
        stroke={coilColor}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Rising heat-dissipation waves */}
      {coolingActive && (
        <g
          className="schematic-heat-wave"
          stroke={highLoad ? 'var(--status-caution)' : 'var(--kind-condenser)'}
          strokeWidth={1.25}
          fill="none"
          strokeLinecap="round"
        >
          <path d="M40 28 Q37 22 40 16" />
          <path d="M60 28 Q57 22 60 16" />
          <path d="M80 28 Q77 22 80 16" />
        </g>
      )}
    </svg>
  );
}
