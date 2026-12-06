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

const BLOCK_WIDTH = 140;
const BLOCK_HEIGHT = 100;
const PORT_RADIUS = 6;
const GRID_SIZE = 20;

/** Max characters per wrapped summary line. */
const SUMMARY_MAX_CHARS = 26;

/** Vertical gap between wrapped summary lines in px. */
const SUMMARY_LINE_GAP = 12;

/** Fuel strip inside the reactor core block. */
const CORE_STRIP_X = 12;
const CORE_STRIP_Y = 68;
const CORE_STRIP_HEIGHT = 28;
const CORE_STRIP_VALUE_WIDTH = 54;

/** Control rod bars drawn inside the core strip. */
const ROD_WIDTH = 6;
const ROD_HEIGHT = 10;
const ROD_OFFSETS = [8, 22, 36, 50];

/**
 * Split a summary into at most two lines, breaking on word boundaries so words
 * are never cut mid-word. If the summary fits in one line it stays on one line;
 * if it needs a third line it is dropped cleanly by the block's clip path.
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

export default function InfiniteCanvas({ snapshot }: InfiniteCanvasProps): JSX.Element {
  const { placed, connections, selectedBlockId, telemetry, userControls, topology } = snapshot;
  const svgRef = useRef<SVGSVGElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  const gridPatternRef = useRef<SVGPatternElement>(null);
  const blocksById = new Map(placed.map((block) => [block.id, block]));

  // The solver's own view of the controls drives the visuals, so a disconnected
  // rod drive or an open coolant loop shows what the solver actually does.
  const controls = solverControls(topology, userControls);
  const rodInsertion = userControls.scram ? 1 : controls.rodInsertion;
  const bubbles = bubbleCount(telemetry.voidFraction);
  const coreFill = thermalFill(telemetry.fuelTempC);
  const pipeColour = coolantPipeColour(telemetry.fuelTempC);
  const flowDurationS = Math.min(6, 0.6 / Math.max(controls.pumpFlowMultiplier, 0.05));

  // Viewport lives in a ref so pan/zoom (60 Hz) never touches React state.
  const viewportRef = useRef<Viewport>({ panX: 0, panY: 0, zoom: 1 });

  const isPanning = useRef(false);
  const panStart = useRef({ x: 0, y: 0 });
  const viewportStart = useRef<Viewport>({ panX: 0, panY: 0, zoom: 1 });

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
  }, []);

  useEffect(() => {
    applyViewport();
  }, [applyViewport, placed, connections]);

  /* ---------- Viewport navigation ---------- */

  const handleWheel = useCallback(
    (event: React.WheelEvent): void => {
      event.preventDefault();
      // svgRef.current is set once the canvas mounts; a wheel event cannot fire
      // before the element is attached to the document.
      const svg = svgRef.current!;
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      // getScreenCTM() returns null only for SVG elements not in the document;
      // this canvas is always mounted when the handler runs.
      const screen = point.matrixTransform(svg.getScreenCTM()!.inverse());

      const nextZoom = clampZoom(viewportRef.current.zoom * (event.deltaY > 0 ? 0.9 : 1 / 0.9));
      const world = screenToWorld(viewportRef.current, screen.x, screen.y);
      const updated: Viewport = {
        zoom: nextZoom,
        panX: screen.x - world.x * nextZoom,
        panY: screen.y - world.y * nextZoom,
      };
      viewportRef.current = updated;
      applyViewport();
    },
    [applyViewport]
  );

  // React attaches wheel listeners as passive by default, so preventDefault()
  // inside onWheel is ignored and the page scrolls instead of zooming. Register
  // the handler imperatively with passive: false so cursor-centred zoom works.
  useEffect(() => {
    const container = svgRef.current?.parentElement;
    if (!container) return;
    const handler = (event: WheelEvent): void => {
      handleWheel(event as unknown as React.WheelEvent);
    };
    container.addEventListener('wheel', handler, { passive: false });
    return () => container.removeEventListener('wheel', handler);
  }, [handleWheel]);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent): void => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement;
      if (target.closest('.port, .block-node')) return;
      wireMode.current = false;
      wireFrom.current = null;
      isPanning.current = true;
      panStart.current = { x: event.clientX, y: event.clientY };
      viewportStart.current = viewportRef.current;
      (event.target as Element).setPointerCapture(event.pointerId);
    },
    []
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent): void => {
      if (!isPanning.current) return;
      const updated: Viewport = {
        zoom: viewportStart.current.zoom,
        panX: viewportStart.current.panX + (event.clientX - panStart.current.x),
        panY: viewportStart.current.panY + (event.clientY - panStart.current.y),
      };
      viewportRef.current = updated;
      applyViewport();
    },
    [applyViewport]
  );

  const handlePointerUp = useCallback((): void => {
    isPanning.current = false;
  }, []);

  /* ---------- Block placement from dock drop ---------- */

  const handleDrop = useCallback(
    (event: DragEvent): void => {
      event.preventDefault();
      const kind = event.dataTransfer.getData('text/plain') as BlockKind;
      if (!kind || !BLOCK_SPECS.some((spec) => spec.kind === kind)) return;
      // svgRef.current is set once the canvas mounts; a drop cannot fire before
      // the element is attached to the document.
      const svg = svgRef.current!;
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      // getScreenCTM() returns null only for SVG elements not in the document;
      // this canvas is always mounted when the handler runs.
      const screen = point.matrixTransform(svg.getScreenCTM()!.inverse());
      const world = screenToWorld(viewportRef.current, screen.x, screen.y);
      appStore.placeBlock(kind, snapToGrid(world.x), snapToGrid(world.y));
    },
    []
  );

  const handleDragOver = useCallback((event: DragEvent): void => {
    event.preventDefault();
  }, []);

  /* ---------- Block drag (move) ---------- */

  const handleBlockPointerDown = useCallback(
    (event: React.PointerEvent, block: PlacedBlock): void => {
      event.stopPropagation();
      if (event.button !== 0) return;
      appStore.selectBlock(block.id);
      isPanning.current = false;
      const start = { x: block.x, y: block.y };
      const startPointer = { x: event.clientX, y: event.clientY };

      const move = (pointer: PointerEvent): void => {
        const dx = (pointer.clientX - startPointer.x) / viewportRef.current.zoom;
        const dy = (pointer.clientY - startPointer.y) / viewportRef.current.zoom;
        appStore.moveBlock(
          block.id,
          snapToGrid(start.x + dx),
          snapToGrid(start.y + dy)
        );
      };

      const up = (): void => {
        window.removeEventListener('pointermove', move as EventListener);
        window.removeEventListener('pointerup', up as EventListener);
      };

      window.addEventListener('pointermove', move as EventListener);
      window.addEventListener('pointerup', up as EventListener);
    },
    []
  );

  const handleBlockRemove = useCallback(
    (event: React.MouseEvent, blockId: string): void => {
      event.stopPropagation();
      appStore.removeBlock(blockId);
      appStore.selectBlock(null);
    },
    []
  );

  /* ---------- Port wiring ---------- */

  const portOffsets = useCallback(
    (spec: ReturnType<typeof blockSpec>): { portId: string; cx: number; cy: number }[] => {
      const outputs = spec.ports.filter((port) => port.direction === 'out');
      const inputs = spec.ports.filter((port) => port.direction === 'in');
      const positions: { portId: string; cx: number; cy: number }[] = [];

      outputs.forEach((port, index) => {
        positions.push({
          portId: port.id,
          cx: BLOCK_WIDTH * ((index + 1) / (outputs.length + 1)),
          cy: BLOCK_HEIGHT + PORT_RADIUS,
        });
      });
      inputs.forEach((port, index) => {
        positions.push({
          portId: port.id,
          cx: BLOCK_WIDTH * ((index + 1) / (inputs.length + 1)),
          cy: -PORT_RADIUS,
        });
      });
      return positions;
    },
    []
  );

  const portPosition = useCallback(
    (block: PlacedBlock, portId: string): { cx: number; cy: number } | null => {
      const spec = blockSpec(block.kind);
      const entry = portOffsets(spec).find((o) => o.portId === portId);
      if (!entry) return null;
      return { cx: block.x + entry.cx, cy: block.y + entry.cy };
    },
    [portOffsets]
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

      // wireMode.current is only true when wireFrom.current has just been set,
      // so the assertion is safe here.
      const from = wireFrom.current!;

      // Same port clicked twice -> remove an existing connection on that port.
      if (from.blockId === blockId && from.portId === portId) {
        const existing = connections.find(
          (c) =>
            (c.from.blockId === blockId && c.from.portId === portId) ||
            (c.to.blockId === blockId && c.to.portId === portId)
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

      // Orient out -> in when the user clicked an input port first and an output second.
      const problem =
        from.direction === 'in' && direction === 'out'
          ? appStore.connect({ blockId, portId }, { blockId: from.blockId, portId: from.portId })
          : appStore.connect({ blockId: from.blockId, portId: from.portId }, { blockId, portId });
      wireMode.current = false;
      wireFrom.current = null;
      setConnectionProblem(problem ? problem.message : null);
    },
    [connections]
  );

  /* ---------- Render ---------- */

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
        <div
          className="connection-notice"
          role="alert"
          aria-live="polite"
        >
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
            <circle cx="10" cy="10" r="1" fill="var(--border-hairline)" opacity="0.4" />
          </pattern>
        </defs>

        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="url(#swiss-dot-grid)"
        />

        <g ref={worldRef} className="world-layer">
          {/* Connections drawn first so they sit behind blocks. */}
          {connections.map((connection) => {
            const fromBlock = blocksById.get(connection.from.blockId);
            const toBlock = blocksById.get(connection.to.blockId);
            if (!fromBlock || !toBlock) return null;
            const fromPort = blockSpec(fromBlock.kind).ports.find(
              (p) => p.id === connection.from.portId
            );
            const toPort = blockSpec(toBlock.kind).ports.find(
              (p) => p.id === connection.to.portId
            );
            if (!fromPort || !toPort) return null;

            const fromPos = portPosition(fromBlock, connection.from.portId);
            const toPos = portPosition(toBlock, connection.to.portId);
            if (!fromPos || !toPos) return null;

            const colour =
              fromPort.medium === 'coolant' ? pipeColour : connectionColour(fromPort.medium);
            const flowing = fromPort.medium === 'coolant' && controls.pumpFlowMultiplier > 0;
            const midX = (fromPos.cx + toPos.cx) / 2;

            return (
              <path
                key={`${connection.from.blockId}-${connection.from.portId}-${connection.to.blockId}-${connection.to.portId}`}
                className={`connection-path ${flowing ? 'connection-path--flow' : ''}`}
                d={`M${fromPos.cx},${fromPos.cy} L${midX},${fromPos.cy} Q${midX},${toPos.cy} ${toPos.cx},${toPos.cy}`}
                stroke={colour}
                style={
                  flowing
                    ? { animationDuration: `${flowDurationS.toFixed(2)}s` }
                    : undefined
                }
              />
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
                {/* Clip the summary text to the block height so a summary that
                    needs a third line is cut cleanly at the block edge rather
                    than overflowing. The clip path shares the viewport
                    transform with the text it clips. */}
                <clipPath id={`clip-summary-${block.id}`}>
                  <rect
                    x={block.x}
                    y={block.y + 34}
                    width={BLOCK_WIDTH}
                    height={30}
                  />
                </clipPath>
                <text
                  className="block-node__label"
                  x={block.x + BLOCK_WIDTH / 2}
                  y={block.y + 22}
                  textAnchor="middle"
                >
                  {spec.label}
                </text>
                <text
                  className="block-node__summary"
                  x={block.x + BLOCK_WIDTH / 2}
                  y={block.y + 40}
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

                {(block.kind === 'reactor-core' || block.kind === 'heat-sink') &&
                  bubbles > 0 && (
                    <g className="bubbles">
                      {Array.from({ length: bubbles }, (_, index) => (
                        <circle
                          key={index}
                          className="bubble"
                          cx={block.x + 16 + ((index * 17) % (BLOCK_WIDTH - 32))}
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
                  // offsets is derived from spec.ports, so every offset.portId
                  // exists on the spec; the find always succeeds here.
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
                      {/* Transparent hit area larger than the visible port
                          circle so clicking a port is comfortable. */}
                      <circle
                        cx={block.x + offset.cx}
                        cy={block.y + offset.cy}
                        r={PORT_RADIUS + 4}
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
                        className="block-node__summary"
                        x={block.x + offset.cx + (isOutput ? 8 : -8)}
                        y={block.y + offset.cy + 4}
                        textAnchor={isOutput ? 'start' : 'end'}
                        fill="var(--text-steel)"
                        fontSize="9"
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
                    <circle
                      cx={0}
                      cy={0}
                      r={8}
                      fill="var(--status-critical)"
                    />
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
    </div>
  );
}
