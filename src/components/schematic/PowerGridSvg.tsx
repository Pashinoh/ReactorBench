import { type JSX } from 'react';

export interface PowerGridSvgProps {
  gridConnected: boolean;
  loadMw: number;
}

export function PowerGridSvg({
  gridConnected,
  loadMw,
}: PowerGridSvgProps): JSX.Element {
  const color = gridConnected ? 'var(--kind-power-grid)' : 'var(--kind-inactive)';
  const fillOpacity = gridConnected && loadMw > 0 ? 0.15 : 0.08;

  return (
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      {/* Tapered main legs */}
      <path
        d="M42 104 L54 22 L66 22 L78 104"
        fill={color}
        fillOpacity={fillOpacity}
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Internal X-bracing */}
      <path
        d="M48 64 L70 42 M72 64 L50 42 M44 92 L74 68 M76 92 L46 68"
        stroke={color}
        strokeWidth={1.25}
        strokeLinecap="round"
      />

      {/* Dual cross-arms + hanging ceramic insulators */}
      <path
        d="M32 36 H88 M24 54 H96"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
      />
      <path
        d="M34 36 V42 M86 36 V42 M26 54 V60 M94 54 V60"
        stroke={color}
        strokeWidth={1.25}
        strokeLinecap="round"
      />

      {/* Central lightning/busbar polygon */}
      <polygon
        points="62,68 54,82 60,82 57,94 67,79 61,79"
        fill={color}
        fillOpacity={gridConnected ? 0.85 : 0.25}
        stroke={color}
        strokeWidth={1.25}
        strokeLinejoin="round"
      />
    </svg>
  );
}
