import { type JSX } from 'react';

export interface PressurizerSvgProps {
  pressure: number;
  heaterActive: boolean;
}

export function PressurizerSvg({
  pressure,
  heaterActive,
}: PressurizerSvgProps): JSX.Element {
  const norm = Math.max(0, Math.min(1, (pressure - 80) / 100));
  const waterY = 74 - norm * 28;
  const heaterColor = heaterActive ? 'var(--accent-tactical)' : 'var(--kind-inactive)';

  return (
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      {/* Surge line */}
      <line
        x1={60}
        y1={102}
        x2={60}
        y2={112}
        stroke="var(--kind-control-rods)"
        strokeWidth={1.75}
        strokeLinecap="round"
      />

      {/* Cylindrical surge vessel */}
      <rect
        x={42}
        y={18}
        width={36}
        height={84}
        rx={18}
        fill="var(--kind-control-rods)"
        fillOpacity={0.12}
        stroke="var(--kind-control-rods)"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Wavy water-level meniscus */}
      <path
        d={`M43 ${waterY} Q51 ${waterY - 3} 60 ${waterY} T77 ${waterY}`}
        fill="none"
        stroke="var(--kind-control-rods)"
        strokeWidth={1.5}
        strokeLinecap="round"
      />

      {/* Immersion heater coils */}
      <path
        d="M50 92 L54 84 L58 92 L62 84 L66 92 L70 84"
        fill="none"
        stroke={heaterColor}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
