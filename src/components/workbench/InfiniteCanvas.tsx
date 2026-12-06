import React, {
  type DragEvent,
  type JSX,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import { clampZoom, screenToWorld, snapToGrid, type Viewport } from '../../store/viewport';
import {
  BLOCK_SPECS,
  blockSpec,
  solverControls,
  type BlockKind,
  type PlacedBlock,
  type PortRef,
} from '../../engine/topologyEvaluator';
import { bubbleCount, coolantPipeColour, thermalFill } from './thermalScale';

interface InfiniteCanvasProps {
  snapshot: AppSnapshot;
}

const BLOCK_WIDTH = 176;
const BLOCK_HEIGHT = 96;
const PORT_RADIUS = 6;
const GRID_SIZE = 20;
const DOCK_CLEARANCE_PX = 204;

const DEFAULT_VIEWPORT: Viewport = { panX: 190, panY: 20, zoom: 1 };

/** Max characters per wrapped summary line. */
const SUMMARY_MAX_CHARS = 28;

/** Vertical gap between wrapped summary lines in px. */
const SUMMARY_LINE_GAP = 12;

/** Fuel strip inside the reactor core block. */
const CORE_STRIP_X = 14;
const CORE_STRIP_Y = 60;
const CORE_STRIP_HEIGHT = 26;
const CORE_STRIP_VALUE_WIDTH = 58;

/** Control rod bars drawn inside the core strip. */
const ROD_WIDTH = 7;
const ROD_HEIGHT = 10;
const ROD_OFFSETS = [10, 28, 46, 64];

/**
 * Split a summary into at most two lines on word boundaries.
 */
function wrapSummary(summary: string): string[] {
  const words = summary.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= SUMMARY_MAX_CHARS) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === 2) break;
    }
  }
  if (current && lines.length < 2) lines.push(current);

  return lines;
}

/**
 * Build an orthogonal pipe/wire path that avoids cutting through intermediate
 * blocks for upward return loops (e.g. Coolant Pump -> Reactor Core).
 */
function buildWirePath(
  fromPos: { cx: number; cy: number },
  toPos: { cx: number; cy: number },
  allBlocks: PlacedBlock[],
): string {
  if (toPos.cy > fromPos.cy + 20) {
    const midY = (fromPos.cy + toPos.cy) / 2;
    return `M${fromPos.cx},${fromPos.cy} L${fromPos.cx},${midY} L${toPos.cx},${midY} L${toPos.cx},${toPos.cy}`;
  }
  const minX = allBlocks.reduce((acc, b) => Math.min(acc, b.x), fromPos.cx);
  const laneX = minX - 36;
  const dropY = fromPos.cy + 22;
  const entryY = toPos.cy - 22;
  return `M${fromPos.cx},${fromPos.cy} L${fromPos.cx},${dropY} L${laneX},${dropY} L${laneX},${entryY} L${toPos.cx},${entryY} L${toPos.cx},${toPos.cy}`;
}

export default function InfiniteCanvas({ snapshot }: InfiniteCanvasProps): JSX.Element {
  const { placed, connections, selectedBlockId, telemetry, userControls, topology } = snapshot;
  const svgRef = useRef<SVGSVGElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  const gridPatternRef = useRef<SVGPatternElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const blocksById = new Map(placed.map((block) => [block.id, block]));

  const controls = solverControls(topology, userControls);
  const rodInsertion = userControls.scram ? 1 : controls.rodInsertion;
  const bubbles = bubbleCount(telemetry.voidFraction);
  const coreFill = thermalFill(telemetry.fuelTempC);
  const pipeColour = coolantPipeColour(telemetry.fuelTempC);
  const flowDurationS = Math.min(6, 0.6 / Math.max(controls.pumpFlowMultiplier, 0.05));

  const viewportRef = useRef<Viewport>({ ...DEFAULT_VIEWPORT });
  const isPanning = useRef(false);
  const panStart = useRef({ x: 0, y: 0 });
  const viewportStart = useRef<Viewport>({ ...DEFAULT_VIEWPORT });

  const wireMode = useRef(false);
  const wireFrom = useRef<(PortRef & { direction: 'in' | 'out' }) | null>(null);
  const [connectionProblem, setConnectionProblem] = useState<string | null>(null);

  const applyViewport = useCallback((): void => {
    const viewport = viewportRef.current;
    const transform = `translate(${viewport.panX},${viewport.panY}) scale(${viewport.zoom})`;
    if (worldRef.current) {
      worldRef.current.setAttribute('transform', transform);
    }
    if (gridPatternRef.current) {
      gridPatternRef.current.setAttribute('patternTransform', transform);
    }
    if (zoomLabelRef.current) {
      zoomLabelRef.current.textContent = `${Math.round(viewport.zoom * 100)}%`;
    }
  }, []);

  useEffect(() => {
    applyViewport();
  }, [applyViewport, placed, connections]);

  const handleResetView = useCallback((): void => {
    viewportRef.current = { ...DEFAULT_VIEWPORT };
    applyViewport();
  }, [applyViewport]);

  const handleFitAll = useCallback((): void => {
    const svg = svgRef.current;
    if (!svg || placed.length === 0) {
      handleResetView();
      return;
    }
    const rect = svg.getBoundingClientRect();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const block of placed) {
      minX = Math.min(minX, block.x - 48);
      minY = Math.min(minY, block.y - 30);
      maxX = Math.max(maxX, block.x + BLOCK_WIDTH + 24);
      maxY = Math.max(maxY, block.y + BLOCK_HEIGHT + 36);
    }
    const availW = Math.max(200, rect.width - DOCK_CLEARANCE_PX - 24);
    const availH = Math.max(200, rect.height - 60);
    const zoom = clampZoom(Math.min(1.15, Math.min(availW / (maxX - minX), availH / (maxY - minY))));
    const worldCenterX = (minX + maxX) / 2;
    const worldCenterY = (minY + maxY) / 2;
    const screenCenterX = DOCK_CLEARANCE_PX + availW / 2;
    const screenCenterY = rect.height / 2;
    viewportRef.current = {
      zoom,
      panX: screenCenterX - worldCenterX * zoom,
      panY: screenCenterY - worldCenterY * zoom,
    };
    applyViewport();
  }, [applyViewport, handleResetView, placed]);

  /* ---------- Viewport navigation ---------- */

  const handleWheel = useCallback(
    (event: React.WheelEvent): void => {
      event.preventDefault();
      const svg = svgRef.current!;
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const screen = point.matrixTransform(svg.getScreenCTM()!.inverse());

      const nextZoom = clampZoom(viewportRef.current.zoom * (event.deltaY > 0 ? 0.9 : 1 / 0.9));
      const world = screenToWorld(viewportRef.current, screen.x, screen.y);
      viewportRef.current = {
        zoom: nextZoom,
        panX: screen.x - world.x * nextZoom,
        panY: screen.y - world.y * nextZoom,
      };
      applyViewport();
    },
    [applyViewport],
  );

  useEffect(() => {
    const container = svgRef.current?.parentElement;
    if (!container) return;
    const handler = (event: WheelEvent): void => {
      handleWheel(event as unknown as React.WheelEvent);
    };
    container.addEventListener('wheel', handler, { passive: false });
    return () => container.removeEventListener('wheel', handler);
  }, [handleWheel]);

  const handlePointerDown = useCallback((event: React.PointerEvent): void => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('.port, .block-node, .connection-hit, .viewport-hud')) return;
    wireMode.current = false;
    wireFrom.current = null;
    isPanning.current = true;
    panStart.current = { x: event.clientX, y: event.clientY };
    viewportStart.current = viewportRef.current;
    (event.target as Element).setPointerCapture(event.pointerId);
  }, []);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent): void => {
      if (!isPanning.current) return;
      viewportRef.current = {
        zoom: viewportStart.current.zoom,
        panX: viewportStart.current.panX + (event.clientX - panStart.current.x),
        panY: viewportStart.current.panY + (event.clientY - panStart.current.y),
      };
      applyViewport();
    },
    [applyViewport],
  );

  const handlePointerUp = useCallback((): void => {
    isPanning.current = false;
  }, []);

  /* ---------- Block placement from dock drop ---------- */

  const handleDrop = useCallback((event: DragEvent): void => {
    event.preventDefault();
    const kind = event.dataTransfer.getData('text/plain') as BlockKind;
    if (!kind || !BLOCK_SPECS.some((spec) => spec.kind === kind)) return;
    const svg = svgRef.current!;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const screen = point.matrixTransform(svg.getScreenCTM()!.inverse());
    const world = screenToWorld(viewportRef.current, screen.x, screen.y);
    appStore.placeBlock(kind, snapToGrid(world.x), snapToGrid(world.y));
  }, []);

  const handleDragOver = useCallback((event: DragEvent): void => {
    event.preventDefault();
  }, []);

  /* ---------- Block drag (move) ---------- */

  const handleBlockPointerDown = useCallback((event: React.PointerEvent, block: PlacedBlock): void => {
    event.stopPropagation();
    if (event.button !== 0) return;
    appStore.selectBlock(block.id);
    isPanning.current = false;
    const start = { x: block.x, y: block.y };
    const startPointer = { x: event.clientX, y: event.clientY };

    const move = (pointer: PointerEvent): void => {
      const dx = (pointer.clientX - startPointer.x) / viewportRef.current.zoom;
      const dy = (pointer.clientY - startPointer.y) / viewportRef.current.zoom;
      appStore.moveBlock(block.id, snapToGrid(start.x + dx), snapToGrid(start.y + dy));
    };

    const up = (): void => {
      window.removeEventListener('pointermove', move as EventListener);
      window.removeEventListener('pointerup', up as EventListener);
    };

    window.addEventListener('pointermove', move as EventListener);
    window.addEventListener('pointerup', up as EventListener);
  }, []);

  const handleBlockRemove = useCallback((event: React.MouseEvent, blockId: string): void => {
    event.stopPropagation();
    appStore.removeBlock(blockId);
    appStore.selectBlock(null);
  }, []);

  /* ---------- Port wiring ---------- */

  const portOffsets = useCallback(
    (
      spec: ReturnType<typeof blockSpec>,
    ): { portId: string; cx: number; cy: number; labelDx: number; labelDy: number; anchor: 'start' | 'end' }[] => {
      const outputs = spec.ports.filter((port) => port.direction === 'out');
      const inputs = spec.ports.filter((port) => port.direction === 'in');
      const positions: {
        portId: string;
        cx: number;
        cy: number;
        labelDx: number;
        labelDy: number;
        anchor: 'start' | 'end';
      }[] = [];

      outputs.forEach((port, index) => {
        const cx =
          outputs.length === 1
            ? BLOCK_WIDTH / 2
            : BLOCK_WIDTH * (index === 0 ? 0.28 : 0.72);
        const isLeft = outputs.length > 1 && index === 0;
        positions.push({
          portId: port.id,
          cx,
          cy: BLOCK_HEIGHT + PORT_RADIUS,
          labelDx: isLeft ? -10 : 10,
          labelDy: 4,
          anchor: isLeft ? 'end' : 'start',
        });
      });

      inputs.forEach((port, index) => {
        const cx =
          inputs.length === 1
            ? BLOCK_WIDTH / 2
            : BLOCK_WIDTH * (index === 0 ? 0.28 : 0.72);
        const isLeft = inputs.length > 1 && index === 0;
        positions.push({
          portId: port.id,
          cx,
          cy: -PORT_RADIUS,
          labelDx: isLeft ? -10 : 10,
          labelDy: 3,
          anchor: isLeft ? 'end' : 'start',
        });
      });

      return positions;
    },
    [],
  );

  const portPosition = useCallback(
    (block: PlacedBlock, portId: string): { cx: number; cy: number } | null => {
      const spec = blockSpec(block.kind);
      const entry = portOffsets(spec).find((o) => o.portId === portId);
      if (!entry) return null;
      return { cx: block.x + entry.cx, cy: block.y + entry.cy };
    },
    [portOffsets],
  );

  const handlePortClick = useCallback(
    (event: React.PointerEvent, blockId: string, portId: string, direction: 'in' | 'out'): void => {
      event.stopPropagation();

      if (!wireMode.current) {
        wireMode.current = true;
        wireFrom.current = { blockId, portId, direction };
        appStore.selectBlock(blockId);
        return;
      }

      const from = wireFrom.current!;

      if (from.blockId === blockId && from.portId === portId) {
        const existing = connections.find(
          (c) =>
            (c.from.blockId === blockId && c.from.portId === portId) ||
            (c.to.blockId === blockId && c.to.portId === portId),
        );
        if (existing) appStore.disconnect(existing.from, existing.to);
        wireMode.current = false;
        wireFrom.current = null;
        return;
      }

      if (from.direction === 'out' && direction === 'out') {
        wireFrom.current = { blockId, portId, direction };
        return;
      }

      const problem =
        from.direction === 'in' && direction === 'out'
          ? appStore.connect({ blockId, portId }, { blockId: from.blockId, portId: from.portId })
          : appStore.connect({ blockId: from.blockId, portId: from.portId }, { blockId, portId });
      wireMode.current = false;
      wireFrom.current = null;
      setConnectionProblem(problem ? problem.message : null);
    },
    [connections],
  );

  const connectionColour = (medium: string): string => {
    switch (medium) {
      case 'coolant':
        return 'var(--medium-coolant)';
      case 'steam':
        return 'var(--medium-steam)';
      case 'control':
        return 'var(--medium-control)';
      default:
        return 'var(--border-hairline)';
    }
  };

  return (
    <div
      className="canvas-viewport"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onPointerDown={handlePointerDown}
      style={{ touchAction: 'none' }}
    >
      {connectionProblem && (
        <div className="connection-notice" role="alert" aria-live="polite">
          Connection refused: {connectionProblem}
        </div>
      )}
      <svg
        ref={svgRef}
        className="canvas-svg"
        width="100%"
        height="100%"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        <defs>
          <pattern
            ref={gridPatternRef}
            id="swiss-dot-grid"
            x="0"
            y="0"
            width={GRID_SIZE}
            height={GRID_SIZE}
            patternUnits="userSpaceOnUse"
          >
            <circle cx="10" cy="10" r="1" fill="var(--border-hairline)" opacity="0.45" />
          </pattern>
        </defs>

        <rect x="0" y="0" width="100%" height="100%" fill="url(#swiss-dot-grid)" />

        <g ref={worldRef} className="world-layer">
          {connections.map((connection) => {
            const fromBlock = blocksById.get(connection.from.blockId);
            const toBlock = blocksById.get(connection.to.blockId);
            if (!fromBlock || !toBlock) return null;
            const fromPort = blockSpec(fromBlock.kind).ports.find(
              (p) => p.id === connection.from.portId,
            );
            const toPort = blockSpec(toBlock.kind).ports.find((p) => p.id === connection.to.portId);
            if (!fromPort || !toPort) return null;

            const fromPos = portPosition(fromBlock, connection.from.portId);
            const toPos = portPosition(toBlock, connection.to.portId);
            if (!fromPos || !toPos) return null;

            const colour =
              fromPort.medium === 'coolant' ? pipeColour : connectionColour(fromPort.medium);
            const flowing = fromPort.medium === 'coolant' && controls.pumpFlowMultiplier > 0;
            const d = buildWirePath(fromPos, toPos, placed);

            return (
              <g
                key={`${connection.from.blockId}-${connection.from.portId}-${connection.to.blockId}-${connection.to.portId}`}
              >
                <path
                  className="connection-hit"
                  d={d}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    appStore.disconnect(connection.from, connection.to);
                  }}
                />
                <path
                  className={`connection-path ${flowing ? 'connection-path--flow' : ''}`}
                  d={d}
                  stroke={colour}
                  style={flowing ? { animationDuration: `${flowDurationS.toFixed(2)}s` } : undefined}
                />
              </g>
            );
          })}

          {placed.map((block) => {
            const spec = blockSpec(block.kind);
            const isSelected = selectedBlockId === block.id;
            const offsets = portOffsets(spec);

            return (
              <g
                key={block.id}
                className={`block-node ${isSelected ? 'block-node--selected' : ''}`}
                onPointerDown={(event) => handleBlockPointerDown(event, block)}
              >
                <rect
                  className="block-node__rect"
                  x={block.x}
                  y={block.y}
                  width={BLOCK_WIDTH}
                  height={BLOCK_HEIGHT}
                  rx={4}
                />
                <clipPath id={`clip-summary-${block.id}`}>
                  <rect x={block.x + 8} y={block.y + 30} width={BLOCK_WIDTH - 16} height={28} />
                </clipPath>
                <text
                  className="block-node__label"
                  x={block.x + BLOCK_WIDTH / 2}
                  y={block.y + 20}
                  textAnchor="middle"
                >
                  {spec.label}
                </text>
                <text
                  className="block-node__summary"
                  x={block.x + BLOCK_WIDTH / 2}
                  y={block.y + 38}
                  textAnchor="middle"
                  clipPath={`url(#clip-summary-${block.id})`}
                >
                  {wrapSummary(spec.summary).map((line, index) => (
                    <tspan
                      key={index}
                      x={block.x + BLOCK_WIDTH / 2}
                      dy={index === 0 ? 0 : SUMMARY_LINE_GAP}
                    >
                      {line}
                    </tspan>
                  ))}
                </text>

                {(block.kind === 'reactor-core' || block.kind === 'heat-sink') && bubbles > 0 && (
                  <g className="bubbles">
                    {Array.from({ length: bubbles }, (_, index) => (
                      <circle
                        key={index}
                        className="bubble"
                        cx={block.x + 18 + ((index * 19) % (BLOCK_WIDTH - 36))}
                        cy={block.y - 6}
                        r={2.5}
                        style={{ animationDelay: `${(index * 0.35).toFixed(2)}s` }}
                      />
                    ))}
                  </g>
                )}

                {block.kind === 'reactor-core' && (
                  <g className="core-thermal">
                    <rect
                      className="core-thermal__strip"
                      x={block.x + CORE_STRIP_X}
                      y={block.y + CORE_STRIP_Y}
                      width={BLOCK_WIDTH - CORE_STRIP_X - CORE_STRIP_VALUE_WIDTH}
                      height={CORE_STRIP_HEIGHT}
                      fill={coreFill}
                      rx={2}
                    />
                    {ROD_OFFSETS.map((offset) => (
                      <rect
                        key={offset}
                        className="core-rod"
                        x={block.x + CORE_STRIP_X + offset}
                        y={
                          block.y +
                          CORE_STRIP_Y +
                          rodInsertion * (CORE_STRIP_HEIGHT - ROD_HEIGHT)
                        }
                        width={ROD_WIDTH}
                        height={ROD_HEIGHT}
                        rx={1}
                      />
                    ))}
                    <text
                      className="core-thermal__value"
                      x={block.x + BLOCK_WIDTH - 12}
                      y={block.y + CORE_STRIP_Y + CORE_STRIP_HEIGHT / 2 + 4}
                      textAnchor="end"
                    >
                      {Math.round(telemetry.fuelTempC)} °C
                    </text>
                  </g>
                )}

                {offsets.map((offset) => {
                  const port = spec.ports.find((p) => p.id === offset.portId)!;
                  const isOutput = port.direction === 'out';
                  return (
                    <g
                      key={port.id}
                      className={`port ${isOutput ? 'port--out' : 'port--in'}`}
                      onPointerDown={(event) =>
                        handlePortClick(event, block.id, port.id, port.direction)
                      }
                    >
                      <circle
                        cx={block.x + offset.cx}
                        cy={block.y + offset.cy}
                        r={PORT_RADIUS + 5}
                        fill="transparent"
                        pointerEvents="all"
                      />
                      <circle
                        className="port__circle"
                        cx={block.x + offset.cx}
                        cy={block.y + offset.cy}
                        r={PORT_RADIUS}
                      />
                      <text
                        className="port__label"
                        x={block.x + offset.cx + offset.labelDx}
                        y={block.y + offset.cy + offset.labelDy}
                        textAnchor={offset.anchor}
                      >
                        {port.label}
                      </text>
                    </g>
                  );
                })}

                {isSelected && (
                  <g
                    className="block-remove"
                    transform={`translate(${block.x + BLOCK_WIDTH - 10}, ${block.y - 10})`}
                    role="button"
                    tabIndex={0}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      handleBlockRemove(event, block.id);
                    }}
                    onKeyDown={(event: React.KeyboardEvent) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        handleBlockRemove(event as unknown as React.MouseEvent, block.id);
                      }
                    }}
                    aria-label={`Remove ${spec.label}`}
                  >
                    <circle cx={0} cy={0} r={8} fill="var(--status-critical)" />
                    <path
                      d="M-3 -3 l 6 6 M3 -3 l -6 6"
                      stroke="#ffffff"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      <div className="canvas-hint">
        Click a block to control · Click two ports to wire · Click a pipe to disconnect
      </div>

      <div className="viewport-hud" aria-label="Viewport navigation">
        <span ref={zoomLabelRef} className="viewport-hud__zoom">
          100%
        </span>
        <button type="button" className="button button--compact" onClick={handleFitAll}>
          FIT ALL
        </button>
        <button type="button" className="button button--compact" onClick={handleResetView}>
          RESET
        </button>
      </div>
    </div>
  );
}
