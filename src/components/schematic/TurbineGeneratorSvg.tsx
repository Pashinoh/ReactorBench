import { type JSX } from 'react';

export interface TurbineGeneratorSvgProps {
  rpm: number;
  outputMw: number;
  isSpinning: boolean;
}

export function TurbineGeneratorSvg({
  rpm,
  outputMw,
  isSpinning,
}: TurbineGeneratorSvgProps): JSX.Element {
  const genColor = isSpinning && outputMw > 1 ? 'var(--kind-power-grid)' : 'var(--kind-inactive)';
  const steamColor = isSpinning ? 'var(--kind-turbine-generator)' : 'var(--kind-inactive)';
  const bladeOpacity = isSpinning ? 0.55 + Math.min(0.45, rpm / 3600) : 0.35;

  return (
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      {/* Expanding trapezoidal turbine casing */}
      <polygon
        points="16,44 64,28 64,92 16,76"
        fill={steamColor}
        fillOpacity={0.12}
        stroke={steamColor}
        strokeWidth={1.75}
        strokeLinejoin="round"
      />

      {/* Internal rotor blades */}
      <g stroke={steamColor} strokeWidth={1.25} strokeOpacity={bladeOpacity} strokeLinecap="round">
        <line x1={26} y1={44} x2={26} y2={76} />
        <line x1={38} y1={39} x2={38} y2={81} />
        <line x1={50} y1={34} x2={50} y2={86} />
      </g>

      {/* Coupling shaft */}
      <line
        x1={64}
        y1={60}
        x2={74}
        y2={60}
        stroke={genColor}
        strokeWidth={2}
        strokeLinecap="round"
      />

      {/* Generator housing */}
      <rect
        x={74}
        y={42}
        width={30}
        height={36}
        rx={6}
        fill={genColor}
        fillOpacity={0.12}
        stroke={genColor}
        strokeWidth={1.75}
        strokeLinejoin="round"
      />

      {/* AC sine wave (~) symbol */}
      <path
        d="M81 60 Q85 52 89 60 T97 60"
        fill="none"
        stroke={genColor}
        strokeWidth={1.75}
        strokeLinecap="round"
      />
    </svg>
  );
}
